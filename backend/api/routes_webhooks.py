"""
External Webhook Handlers:
1. /webhooks/telegram: receives Telegram voice notes and callback queries
2. /webhooks/razorpay: verifies X-Razorpay-Signature HMAC and settles orders
"""
from fastapi import APIRouter, Request, Header, HTTPException, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.db.session import get_db
from backend.db.models import Order, Customer
from backend.config import settings
from backend.payments.razorpay_client import RazorpayTestClient
from backend.agents.settlement_agent import SettlementAgent
from backend.api.routes_events import event_manager

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])
settlement_agent = SettlementAgent()

@router.post("/telegram")
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str = Header(None),
    session: AsyncSession = Depends(get_db)
):
    """Processes incoming Telegram updates."""
    # Enforce secret token whenever configured (reject missing or mismatched header)
    if settings.TELEGRAM_SECRET_TOKEN:
        if not x_telegram_bot_api_secret_token or x_telegram_bot_api_secret_token != settings.TELEGRAM_SECRET_TOKEN:
            raise HTTPException(status_code=403, detail="Invalid or missing Telegram secret token")

    body = await request.json()

    # Handle inline keyboard callback queries (Approve / Reject)
    if "callback_query" in body:
        cb = body["callback_query"]
        cb_data = cb.get("data", "")
        if cb_data.startswith("approve_"):
            order_id = int(cb_data.split("_")[1])
            # Approve order
            from backend.db.ledger import approve_order_udhaar
            await approve_order_udhaar(session, order_id)
            res = await session.execute(select(Order).where(Order.id == order_id))
            order = res.scalar_one_or_none()
            if order:
                order.status = "on_credit" if order.udhaar_amount > 0 else "paid"
                await session.commit()
                await event_manager.broadcast("order_updated", {"order_id": order.id, "status": order.status})
            return {"status": "approved", "order_id": order_id}

    return {"ok": True}

@router.post("/razorpay")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str = Header(None),
    session: AsyncSession = Depends(get_db)
):
    """Verifies Razorpay HMAC signature and confirms test payments."""
    raw_body = await request.body()

    # Enforce HMAC signature whenever webhook secret is configured
    if settings.RAZORPAY_WEBHOOK_SECRET:
        if not x_razorpay_signature or not RazorpayTestClient.verify_webhook_signature(raw_body, x_razorpay_signature):
            raise HTTPException(status_code=400, detail="Invalid or missing Razorpay webhook signature")

    payload = await request.json()
    event_type = payload.get("event")

    if event_type in ["payment.captured", "payment_link.paid"]:
        payment_entity = payload.get("payload", {}).get("payment", {}).get("entity", {})
        payment_id = payment_entity.get("id", "pay_mock")
        amount = float(payment_entity.get("amount", 0)) / 100.0

        notes = payment_entity.get("notes", {})
        order_id = notes.get("order_id")

        if order_id:
            res = await session.execute(select(Order).where(Order.id == int(order_id)))
            order = res.scalar_one_or_none()
            if order:
                await settlement_agent.settle_razorpay_payment(
                    session=session,
                    order=order,
                    payment_id=payment_id,
                    amount_paid=amount
                )
                await session.commit()
                await event_manager.broadcast("soundbox_announce", {
                    "message": f"Razorpay par ₹{amount:.2f} prapt hue.",
                    "lang": "hi-IN"
                })

    return {"status": "processed"}
