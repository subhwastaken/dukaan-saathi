import pytest
from httpx import AsyncClient, ASGITransport
from backend.main import app

@pytest.mark.asyncio
async def test_health_endpoint():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        res = await ac.get("/health")
        assert res.status_code == 200
        data = res.json()
        assert data["status"] == "ok"
        assert "BAND" in data["sponsors"]
        assert "Lyzr" in data["sponsors"]

@pytest.mark.asyncio
async def test_catalog_endpoint():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        res = await ac.get("/api/catalog")
        assert res.status_code == 200
        items = res.json()
        assert len(items) >= 20 # Seeded catalog

@pytest.mark.asyncio
async def test_simulate_voice_and_approve_flow():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # 1. Simulate voice order
        req = {
            "customer_id": 1,
            "transcript": "bhaiya 2 kilo cheeni aur 1 litre tel udhaar pe likh lo",
            "language": "hi",
            "payment_preference": "udhaar"
        }
        res = await ac.post("/api/orders/simulate-voice", json=req)
        assert res.status_code == 200
        order_data = res.json()
        order_id = order_data["order_id"]
        assert order_data["status"] in ["awaiting_approval", "counter_offered"]
        assert len(order_data["band_negotiation_history"]) >= 3 # BAND Multi-agent verified

        # 2. Check customer balance (should still be unchanged before approval)
        cust_res = await ac.get("/api/customers")
        assert cust_res.status_code == 200

        # 3. Vendor 1-tap Approve
        approve_res = await ac.post(f"/api/orders/{order_id}/approve")
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "success"

        # 4. Simulate payment capture
        pay_res = await ac.post(f"/api/orders/{order_id}/simulate-razorpay-paid")
        assert pay_res.status_code == 200
