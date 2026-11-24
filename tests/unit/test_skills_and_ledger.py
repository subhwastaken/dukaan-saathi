import pytest
import asyncio
import uuid
from decimal import Decimal
from backend.db.session import engine, init_db, AsyncSessionLocal
from backend.db.models import Customer, CatalogItem, Order, LedgerEntry
from backend.db.ledger import calculate_customer_balance, record_credit_entry, record_payment_entry, approve_order_udhaar
from backend.db.seed import seed_database
from skills.indic_kirana_matcher.scripts.match import match_order_items
from skills.udhaar_risk_calculator.scripts.calculate import calculate_udhaar_risk

@pytest.mark.asyncio
async def test_ledger_deterministic_math():
    await init_db()
    async with AsyncSessionLocal() as session:
        # Create a fresh isolated test customer with unique telegram_id
        unique_id = f"test_user_{uuid.uuid4().hex[:8]}"
        test_cust = Customer(
            telegram_id=unique_id,
            name="Test User",
            credit_limit=Decimal("1500.00")
        )
        session.add(test_cust)
        await session.commit()
        await session.refresh(test_cust)
        cid = test_cust.id

        # Verify initial balance
        balance = await calculate_customer_balance(session, cid)
        assert balance == Decimal("0.00")

        # Record a pending credit entry
        entry = await record_credit_entry(session, customer_id=cid, order_id=None, amount=Decimal("500.00"), approved_by_vendor=False)
        balance = await calculate_customer_balance(session, cid)
        assert balance == Decimal("0.00") # Still 0 because unapproved!

        # Approve entry
        entry.approved_by_vendor = True
        await session.commit()
        balance = await calculate_customer_balance(session, cid)
        assert balance == Decimal("500.00")

        # Record payment
        await record_payment_entry(session, customer_id=cid, order_id=None, amount=Decimal("200.00"), approved_by_vendor=True)
        await session.commit()
        balance = await calculate_customer_balance(session, cid)
        assert balance == Decimal("300.00")

def test_indic_matcher_skill():
    catalog = [
        {"id": 1, "sku_code": "SKU-SGR-01", "name": "Madhur Pure Sugar", "unit": "kg", "unit_price": 46.00, "stock_qty": 100, "aliases_json": ["cheeni", "sugar", "shakkar"]},
        {"id": 2, "sku_code": "SKU-OIL-01", "name": "Fortune Sunflower Oil", "unit": "litre", "unit_price": 135.00, "stock_qty": 50, "aliases": ["tel", "oil", "sunflower oil"]}
    ]
    query_items = [
        {"raw_text": "cheeni", "qty": 2.0, "unit": "kg"},
        {"raw_text": "aadha litre tel", "qty": 0.5, "unit": "litre"}
    ]
    res = match_order_items(query_items, catalog)
    assert len(res["matches"]) == 2
    assert res["matches"][0]["sku_code"] == "SKU-SGR-01"
    assert res["matches"][0]["line_total"] == 92.00 # 2 * 46
    assert res["matches"][1]["sku_code"] == "SKU-OIL-01"
    assert res["matches"][1]["line_total"] == 67.50 # 0.5 * 135

def test_udhaar_risk_skill():
    # Scenario A: Within credit limit
    res_a = calculate_udhaar_risk(current_balance=200, credit_limit=1000, order_total=500, payment_preference="udhaar")
    assert res_a["decision"] == "APPROVE_UDHAAR"
    assert res_a["recommended_udhaar"] == "500.00"

    # Scenario B: Exceeds credit limit -> Split payment counter-offer
    res_b = calculate_udhaar_risk(current_balance=800, credit_limit=1000, order_total=500, payment_preference="udhaar")
    assert res_b["decision"] == "COUNTER_OFFER"
    assert res_b["recommended_udhaar"] == "200.00"
    assert res_b["recommended_upfront_razorpay"] == "300.00"
