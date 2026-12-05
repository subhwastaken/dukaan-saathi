"""
Focused regression tests for production security, ledger idempotency,
deterministic voice DB persistence, stock deduction, catalog CRUD, and batch queries.
All synthetic DB rows are cleaned up in finally blocks so Neon stays spotless.
"""
from decimal import Decimal
import uuid
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select, delete

from backend.main import app
from backend.db.session import AsyncSessionLocal, init_db
from backend.db.seed import seed_database
from backend.db.models import BandMessage, CatalogItem, Customer, LedgerEntry, Order
from backend.db.ledger import record_payment_entry, settle_voice_order, calculate_customer_balance


@pytest.mark.asyncio
async def test_duplicate_payment_idempotency_does_not_crash():
    """Regression for ledger.py cursor bug: duplicate reference_id must return existing entry."""
    await init_db()
    async with AsyncSessionLocal() as session:
        await seed_database(session)
        try:
            cust = Customer(
                telegram_id=f"test_idem_{uuid.uuid4().hex[:8]}",
                name="Idempotency Test",
                credit_limit=Decimal("1000.00"),
            )
            session.add(cust)
            await session.flush()

            ref = f"pay_idempotent_test_{uuid.uuid4().hex[:8]}"
            first = await record_payment_entry(
                session=session,
                customer_id=cust.id,
                order_id=None,
                amount=Decimal("50.00"),
                reference_id=ref,
            )
            second = await record_payment_entry(
                session=session,
                customer_id=cust.id,
                order_id=None,
                amount=Decimal("50.00"),
                reference_id=ref,
            )
            assert second.id == first.id
        finally:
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
    """settle_voice_order must enforce credit limit, deduct stock, and avoid negative Khata distortion on cash/UPI."""
    await init_db()
    cust_id = None
    oil_id = None
    stock_before = None
    async with AsyncSessionLocal() as session:
        await seed_database(session)
        try:
            cust = Customer(
                telegram_id=f"test_voice_{uuid.uuid4().hex[:8]}",
                name="Voice Test Customer",
                credit_limit=Decimal("2000.00"),
            )
            session.add(cust)
            await session.commit()
            await session.refresh(cust)
            cust_id = cust.id

            oil = (
                await session.execute(
                    select(CatalogItem).where(CatalogItem.name == "Fortune Sunlite Sunflower Oil")
                )
            ).scalar_one()
            oil_id = oil.id
            stock_before = Decimal(str(oil.stock_qty))

            # Exceed ₹2,000 credit limit deterministically
            ok_over, info_over = await settle_voice_order(
                session=session,
                customer_id=cust_id,
                cart_items=[{"name": "Amul Pure Ghee", "qty": 10, "unit": "kg", "price": 620.0}],
                payment_method="udhaar",
            )
            assert ok_over is False
            assert info_over["error"] == "Credit limit exceeded"

            # Valid UPI settlement deducts real stock and leaves Khata balance at 0.0 (no negative distortion)
            ok_upi, info_upi = await settle_voice_order(
                session=session,
                customer_id=cust_id,
                cart_items=[{"name": "Fortune Sunlite Sunflower Oil", "qty": 1, "unit": "litre", "price": 135.0}],
                payment_method="razorpay_upi",
                reference_id=f"test_voice_upi_{uuid.uuid4().hex[:8]}",
            )
            assert ok_upi is True
            assert info_upi["order_id"] > 0
            assert info_upi["new_balance"] == 0.0

            # Valid cash settlement deducts real stock and leaves Khata balance at 0.0
            ok_cash, info_cash = await settle_voice_order(
                session=session,
                customer_id=cust_id,
                cart_items=[{"name": "Fortune Sunlite Sunflower Oil", "qty": 1, "unit": "litre", "price": 135.0}],
                payment_method="cash",
            )
            assert ok_cash is True
            assert info_cash["new_balance"] == 0.0

            cash_order = (
                await session.execute(select(Order).where(Order.id == info_cash["order_id"]))
            ).scalar_one()
            assert cash_order.payment_method == "cash"
            assert cash_order.upfront_razorpay_amount == Decimal("0.00")
            assert cash_order.udhaar_amount == Decimal("0.00")

            # Valid udhaar settlement increases Khata balance and deducts stock
            ok_udhaar, info_udhaar = await settle_voice_order(
                session=session,
                customer_id=cust_id,
                cart_items=[{"name": "Fortune Sunlite Sunflower Oil", "qty": 1, "unit": "litre", "price": 135.0}],
                payment_method="udhaar",
            )
            assert ok_udhaar is True
            assert info_udhaar["new_balance"] == 135.0

            await session.refresh(oil)
            assert Decimal(str(oil.stock_qty)) == stock_before - Decimal("3")
            assert await calculate_customer_balance(session, cust_id) == Decimal("135.00")
        finally:
            if cust_id is not None:
                await session.execute(
                    delete(BandMessage).where(
                        BandMessage.order_id.in_(select(Order.id).where(Order.customer_id == cust_id))
                    )
                )
                await session.execute(delete(LedgerEntry).where(LedgerEntry.customer_id == cust_id))
                await session.execute(delete(Order).where(Order.customer_id == cust_id))
                await session.execute(delete(Customer).where(Customer.id == cust_id))
            if oil_id is not None and stock_before is not None:
                oil_row = (
                    await session.execute(select(CatalogItem).where(CatalogItem.id == oil_id))
                ).scalar_one_or_none()
                if oil_row is not None:
                    oil_row.stock_qty = stock_before
            await session.commit()


@pytest.mark.asyncio
async def test_batch_customers_and_orders_endpoints():
    """Verify N+1 refactored endpoints filter walkin_guest and return valid structures."""
    await init_db()
    created_ids = []
    async with AsyncSessionLocal() as session:
        try:
            named = Customer(
                telegram_id=f"test_named_{uuid.uuid4().hex[:8]}",
                name="Test Khata Buyer",
                credit_limit=Decimal("1500.00"),
            )
            session.add(named)
            existing_walkin = (
                await session.execute(select(Customer).where(Customer.telegram_id == "walkin_guest"))
            ).scalar_one_or_none()
            if existing_walkin is None:
                walkin = Customer(
                    telegram_id="walkin_guest",
                    name="Walk-in Customer",
                    credit_limit=Decimal("0.00"),
                )
                session.add(walkin)
                await session.flush()
                created_ids.append(walkin.id)
            await session.flush()
            created_ids.append(named.id)
            await session.commit()

            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as client:
                r_cust = await client.get("/api/customers")
                assert r_cust.status_code == 200
                customers = r_cust.json()
                assert any(c["id"] == named.id and "current_balance" in c for c in customers)
                assert all(c["telegram_id"] != "walkin_guest" for c in customers)

                r_ord = await client.get("/api/orders")
                assert r_ord.status_code == 200
                assert isinstance(r_ord.json(), list)
        finally:
            if created_ids:
                await session.execute(delete(Customer).where(Customer.id.in_(created_ids)))
                await session.commit()


@pytest.mark.asyncio
async def test_catalog_crud_endpoints():
    """Verify POST, PATCH, and DELETE /api/catalog persist to DB and clean up."""
    await init_db()
    created_id = None
    transport = ASGITransport(app=app)
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r_post = await client.post(
                "/api/catalog",
                json={"name": "Parle-G Gold Biscuits", "unit_price": 25.0},
            )
            assert r_post.status_code == 200
            created = r_post.json()
            created_id = created["id"]
            assert created["sku_code"].startswith("SKU-")
            assert "parle-g" in created["aliases"]
            assert created["category"] == "General"
            assert created["unit"] == "packet"
            assert created["stock_qty"] == 10.0

            r_patch = await client.patch(
                f"/api/catalog/{created_id}",
                json={"unit_price": 30.0, "stock_qty": 45.0, "category": "Snacks"},
            )
            assert r_patch.status_code == 200
            updated = r_patch.json()
            assert updated["unit_price"] == 30.0
            assert updated["stock_qty"] == 45.0
            assert updated["category"] == "Snacks"

            r_del = await client.delete(f"/api/catalog/{created_id}")
            assert r_del.status_code == 200
            assert r_del.json() == {"deleted": created_id}
            created_id = None
    finally:
        if created_id is not None:
            async with AsyncSessionLocal() as session:
                await session.execute(delete(CatalogItem).where(CatalogItem.id == created_id))
                await session.commit()
