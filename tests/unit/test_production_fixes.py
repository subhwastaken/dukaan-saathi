"""
Focused regression tests for production security, ledger idempotency,
deterministic voice DB persistence, stock deduction, and batch queries.
"""
from decimal import Decimal
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from backend.main import app
from backend.db.session import AsyncSessionLocal, init_db
from backend.db.seed import seed_database
from backend.db.models import CatalogItem, Customer, LedgerEntry
from backend.db.ledger import record_payment_entry, settle_voice_order, calculate_customer_balance


@pytest.mark.asyncio
async def test_duplicate_payment_idempotency_does_not_crash():
    """Regression for ledger.py cursor bug: duplicate reference_id must return existing entry."""
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)
        ref = "pay_idempotent_test_999"
        first = await record_payment_entry(
            session=session,
            customer_id=1,
            order_id=None,
            amount=Decimal("50.00"),
            reference_id=ref,
        )
        second = await record_payment_entry(
            session=session,
            customer_id=1,
            order_id=None,
            amount=Decimal("50.00"),
            reference_id=ref,
        )
        assert second.id == first.id
        await session.rollback()


@pytest.mark.asyncio
async def test_webhooks_reject_missing_signatures():
    """Missing webhook signatures must fail closed (400/403), never silently succeed."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_rzp = await client.post(
            "/webhooks/razorpay",
            json={"event": "payment.captured", "payload": {}},
        )
        assert r_rzp.status_code == 400

        r_tg = await client.post(
            "/webhooks/telegram",
            json={"callback_query": {"data": "approve_1"}},
        )
        assert r_tg.status_code == 403


@pytest.mark.asyncio
async def test_voice_khata_persists_ledger_and_enforces_credit_limit():
    """settle_voice_order must persist Order + LedgerEntry, deduct stock, and reject over-limit credit."""
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)

        # Ensure customer 1 exists and check stock before
        oil = (
            await session.execute(
                select(CatalogItem).where(CatalogItem.name == "Fortune Sunlite Sunflower Oil")
            )
        ).scalar_one()
        stock_before = Decimal(str(oil.stock_qty))

        # Exceed ₹2,000 credit limit deterministically
        ok_over, info_over = await settle_voice_order(
            session=session,
            customer_id=1,
            cart_items=[{"name": "Amul Pure Ghee", "qty": 10, "unit": "kg", "price": 620.0}],
            payment_method="udhaar",
        )
        assert ok_over is False
        assert info_over["error"] == "Credit limit exceeded"

        # Valid UPI settlement deducts real stock
        ok_upi, info_upi = await settle_voice_order(
            session=session,
            customer_id=1,
            cart_items=[{"name": "Fortune Sunlite Sunflower Oil", "qty": 1, "unit": "litre", "price": 135.0}],
            payment_method="razorpay_test",
            reference_id="test_voice_upi_stock_check",
        )
        assert ok_upi is True
        assert info_upi["order_id"] > 0

        await session.refresh(oil)
        assert Decimal(str(oil.stock_qty)) == stock_before - Decimal("1")


@pytest.mark.asyncio
async def test_batch_customers_and_orders_endpoints():
    """Verify N+1 refactored endpoints return valid structures."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_cust = await client.get("/api/customers")
        assert r_cust.status_code == 200
        customers = r_cust.json()
        assert len(customers) >= 1
        assert "current_balance" in customers[0]

        r_ord = await client.get("/api/orders")
        assert r_ord.status_code == 200
        assert isinstance(r_ord.json(), list)
