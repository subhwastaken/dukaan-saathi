"""
Orders endpoints: creation, voice simulation, approval gate, and settlement.
"""
from typing import Optional, List, Dict, Any
from decimal import Decimal
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from pydantic import BaseModel

from backend.config import settings
from backend.db.session import get_db
from backend.db.models import Order, Customer, CatalogItem, LedgerEntry, BandMessage
from backend.db.ledger import approve_order_udhaar, to_decimal
from backend.agents.customer_agent import CustomerVoiceAgent
from backend.agents.merchant_agent import MerchantCopilotAgent
from backend.agents.band_bus import BandNegotiationBus
from backend.agents.settlement_agent import SettlementAgent
from backend.api.routes_events import event_manager

router = APIRouter(prefix="/api/orders", tags=["Orders"])


def require_merchant_auth(x_merchant_key: Optional[str] = Header(None)):
    """Enforces merchant API key on state-changing routes whenever MERCHANT_API_KEY is configured."""
    if settings.MERCHANT_API_KEY and x_merchant_key != settings.MERCHANT_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing merchant API key")

customer_agent = CustomerVoiceAgent()
merchant_agent = MerchantCopilotAgent()
band_bus = BandNegotiationBus()
settlement_agent = SettlementAgent()

class VoiceSimulateRequest(BaseModel):
    customer_id: Optional[int] = 1
    telegram_id: Optional[str] = "1001"
    transcript: str
    language: Optional[str] = "hi"
    payment_preference: Optional[str] = "udhaar"

class OrderEditRequest(BaseModel):
    items: Optional[List[Dict[str, Any]]] = None
    udhaar_amount: Optional[float] = None
    upfront_razorpay_amount: Optional[float] = None

@router.get("")
async def list_orders(
    status: Optional[str] = Query(None),
    limit: int = Query(20),
    session: AsyncSession = Depends(get_db)
):
    stmt = select(Order).order_by(Order.is_collected.asc(), desc(Order.created_at)).limit(limit)
    if status:
        stmt = stmt.where(Order.status == status)
    res = await session.execute(stmt)
    orders = res.scalars().all()

    # Batch-fetch customers and BAND negotiation history in 1 query each (zero N+1)
    customer_ids = list({o.customer_id for o in orders})
    customers_by_id = {}
    if customer_ids:
        cust_res = await session.execute(select(Customer).where(Customer.id.in_(customer_ids)))
        customers_by_id = {c.id: c for c in cust_res.scalars().all()}

    order_ids = [o.id for o in orders]
    band_by_order: Dict[int, List[Dict[str, Any]]] = {}
    if order_ids:
        band_res = await session.execute(
            select(BandMessage)
            .where(BandMessage.order_id.in_(order_ids))
            .order_by(BandMessage.created_at.asc())
        )
        for bm in band_res.scalars().all():
            band_by_order.setdefault(bm.order_id, []).append({
                "id": bm.id,
                "sender": bm.sender_agent,
                "recipient": bm.recipient_agent,
                "type": bm.message_type,
                "payload": bm.payload_json,
                "timestamp": bm.created_at.isoformat() if bm.created_at else None,
            })

    result = []
    for o in orders:
        cust = customers_by_id.get(o.customer_id)
        result.append({
            "id": o.id,
            "customer_id": o.customer_id,
            "customer_name": cust.name if cust else "Unknown",
            "customer_phone": cust.phone if cust else "",
            "raw_transcript": o.raw_transcript,
            "items": o.items_json,
            "total_amount": float(o.total_amount),
            "udhaar_amount": float(o.udhaar_amount),
            "upfront_razorpay_amount": float(o.upfront_razorpay_amount),
            "payment_method": o.payment_method,
            "status": o.status,
            "is_collected": bool(o.is_collected),
            "razorpay_payment_link_url": o.razorpay_payment_link_url,
            "band_negotiation_history": band_by_order.get(o.id, []),
            "created_at": o.created_at.isoformat() if o.created_at else None,
        })
    return result

@router.get("/{order_id}")
async def get_order_detail(order_id: int, session: AsyncSession = Depends(get_db)):
    res = await session.execute(select(Order).where(Order.id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    cust_res = await session.execute(select(Customer).where(Customer.id == order.customer_id))
    cust = cust_res.scalar_one_or_none()
    band_history = await band_bus.get_room_history(session, order_id)

    return {
        "id": order.id,
        "customer": {
            "id": cust.id if cust else None,
            "name": cust.name if cust else "Unknown",
            "phone": cust.phone if cust else "",
            "telegram_id": cust.telegram_id if cust else ""
        },
        "raw_transcript": order.raw_transcript,
        "detected_language": order.detected_language,
        "items": order.items_json,
        "total_amount": float(order.total_amount),
        "udhaar_amount": float(order.udhaar_amount),
        "upfront_razorpay_amount": float(order.upfront_razorpay_amount),
        "payment_method": order.payment_method,
        "status": order.status,
        "is_collected": bool(order.is_collected),
        "razorpay_payment_link_url": order.razorpay_payment_link_url,
        "band_negotiation_history": band_history,
        "created_at": order.created_at.isoformat() if order.created_at else None
    }

@router.post("/simulate-voice", dependencies=[Depends(require_merchant_auth)])
async def simulate_voice_order(
    req: VoiceSimulateRequest,
    session: AsyncSession = Depends(get_db)
):
    if settings.ENV.lower() == "production":
        raise HTTPException(status_code=403, detail="Simulation endpoints are disabled in production")
    """
    Simulates end-to-end multi-agent voice ordering.
    1. Customer Voice Agent extracts items & intent.
    2. Broadcasts ORDER_PROPOSAL to BAND.
    3. Lyzr Merchant Agent evaluates with Finch Skills (catalog matching + credit risk).
    4. Broadcasts COUNTER_OFFER or ORDER_AGREED to BAND.
    5. Settlement Agent configures Razorpay / Udhaar terms.
    6. Emits real-time event to Next.js dashboard.
    """
    # Find or use customer
    cust_res = await session.execute(select(Customer).where(Customer.id == req.customer_id))
    customer = cust_res.scalar_one_or_none()
    if not customer:
        tid = req.telegram_id or "1001"
        customer = (
            await session.execute(select(Customer).where(Customer.telegram_id == tid))
        ).scalar_one_or_none()
        if not customer:
            customer = Customer(telegram_id=tid, name="Demo Customer")
            session.add(customer)
            await session.commit()
            await session.refresh(customer)

    # 1. Customer Agent extracts
    extracted = await customer_agent.extract_order_from_transcript(req.transcript, req.language or "hi")
    payment_pref = req.payment_preference or extracted.get("payment_preference", "udhaar")

    # Initial order shell in DB
    order = Order(
        customer_id=customer.id,
        raw_transcript=req.transcript,
        detected_language=extracted.get("detected_language", "hi"),
        items_json=extracted.get("items", []),
        status="pending_negotiation",
        payment_method=payment_pref
    )
    session.add(order)
    await session.commit()
    await session.refresh(order)

    # 2. Emit ORDER_PROPOSAL on BAND
    await band_bus.broadcast_message(
        session=session,
        order_id=order.id,
        sender_agent="Voice Intake Engine",
        recipient_agent="Merchant Co-Pilot Agent (Lyzr)",
        message_type="ORDER_PROPOSAL",
        payload={
            "transcript": req.transcript,
            "extracted_items": extracted.get("items", []),
            "requested_payment": payment_pref
        }
    )

    # 3. Merchant Agent evaluates via Finch skills
    evaluation = await merchant_agent.evaluate_order_proposal(
        session=session,
        customer_id=customer.id,
        raw_items=extracted.get("items", []),
        payment_preference=payment_pref
    )

    order.items_json = evaluation["matched_items"]
    order.total_amount = to_decimal(evaluation["total_amount"])
    order.upfront_razorpay_amount = to_decimal(evaluation["upfront_razorpay_amount"])
    order.udhaar_amount = to_decimal(evaluation["udhaar_amount"])
    order.status = "awaiting_approval" if evaluation["status"] == "ORDER_AGREED" else "counter_offered"

    # 4. Emit BAND response
    await band_bus.broadcast_message(
        session=session,
        order_id=order.id,
        sender_agent="Merchant Co-Pilot Agent (Lyzr)",
        recipient_agent="Voice Intake Engine",
        message_type=evaluation["message_type"],
        payload={
            "matched_items": evaluation["matched_items"],
            "total_amount": evaluation["total_amount"],
            "rationale": evaluation["rationale"],
            "counter_offer": {
                "upfront_razorpay": evaluation["upfront_razorpay_amount"],
                "udhaar": evaluation["udhaar_amount"]
            }
        }
    )

    # 5. Settlement Agent sets up links
    settlement = await settlement_agent.prepare_order_settlement(session, order)

    # 6. Finalized Order message on BAND
    await band_bus.broadcast_message(
        session=session,
        order_id=order.id,
        sender_agent="Ledger Settlement Agent",
        recipient_agent="Vendor Human",
        message_type="FINALIZED_ORDER",
        payload={
            "total": settlement["total_amount"],
            "udhaar": settlement["udhaar_amount"],
            "upfront_razorpay": settlement["upfront_razorpay_amount"],
            "payment_link": settlement["payment_link_url"]
        }
    )
    await session.commit()
    await session.refresh(order)

    # Emit SSE to dashboard
    await event_manager.broadcast("order_created", {
        "order_id": order.id,
        "customer_name": customer.name,
        "total": float(order.total_amount),
        "status": order.status
    })

    band_history = await band_bus.get_room_history(session, order.id)

    return {
        "order_id": order.id,
        "status": order.status,
        "customer": {"name": customer.name, "telegram_id": customer.telegram_id},
        "items": order.items_json,
        "total_amount": float(order.total_amount),
        "udhaar_amount": float(order.udhaar_amount),
        "upfront_razorpay_amount": float(order.upfront_razorpay_amount),
        "razorpay_payment_link_url": order.razorpay_payment_link_url,
        "band_negotiation_history": band_history
    }

@router.post("/{order_id}/approve", dependencies=[Depends(require_merchant_auth)])
async def approve_order(order_id: int, session: AsyncSession = Depends(get_db)):
    """Vendor 1-tap approval gate."""
    res = await session.execute(select(Order).where(Order.id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Approve credit entry if udhaar exists
    if to_decimal(order.udhaar_amount) > Decimal("0.00"):
        await approve_order_udhaar(session, order_id)
        if to_decimal(order.upfront_razorpay_amount) > Decimal("0.00"):
            order.status = "awaiting_payment"
        else:
            order.status = "on_credit"
    else:
        order.status = "awaiting_payment"

    await session.commit()
    await session.refresh(order)

    # Emit soundbox event
    await event_manager.broadcast("soundbox_announce", {
        "message": f"Order {order.id} approved. ₹{float(order.udhaar_amount):.2f} added to Udhaar.",
        "lang": "hi-IN"
    })
    await event_manager.broadcast("order_updated", {"order_id": order.id, "status": order.status})

    return {"status": "success", "order_status": order.status, "order_id": order.id}

@router.post("/{order_id}/reject", dependencies=[Depends(require_merchant_auth)])
async def reject_order(order_id: int, reason: Optional[str] = None, session: AsyncSession = Depends(get_db)):
    res = await session.execute(select(Order).where(Order.id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    order.status = "rejected"
    await session.commit()
    await event_manager.broadcast("order_updated", {"order_id": order.id, "status": "rejected"})
    return {"status": "success", "order_id": order.id, "reason": reason or "Vendor rejected"}

@router.post("/{order_id}/collect", dependencies=[Depends(require_merchant_auth)])
async def toggle_order_collected(order_id: int, collected: bool = True, session: AsyncSession = Depends(get_db)):
    """Mark an order as handed over (done) or uncollected."""
    res = await session.execute(select(Order).where(Order.id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    order.is_collected = collected
    await session.commit()
    await event_manager.broadcast("order_updated", {"order_id": order.id, "is_collected": order.is_collected})
    return {"status": "success", "order_id": order.id, "is_collected": order.is_collected}

@router.post("/{order_id}/simulate-razorpay-paid", dependencies=[Depends(require_merchant_auth)])
async def simulate_razorpay_paid(order_id: int, session: AsyncSession = Depends(get_db)):
    """Simulates instant Razorpay payment capture callback (disabled in production)."""
    if settings.ENV.lower() == "production":
        raise HTTPException(status_code=403, detail="Payment simulation is disabled in production")
    res = await session.execute(select(Order).where(Order.id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    amount = order.upfront_razorpay_amount if order.upfront_razorpay_amount > 0 else order.total_amount
    settle_res = await settlement_agent.settle_razorpay_payment(
        session=session,
        order=order,
        payment_id=f"pay_sim_{order_id}",
        amount_paid=amount
    )
    await session.commit()

    # Emit soundbox
    await event_manager.broadcast("soundbox_announce", {
        "message": f"Razorpay par ₹{float(amount):.2f} prapt hue.",
        "lang": "hi-IN"
    })
    await event_manager.broadcast("order_updated", {"order_id": order.id, "status": order.status})

    return settle_res
