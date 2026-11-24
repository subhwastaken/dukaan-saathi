"""
BAND Multi-Agent Negotiation & Context Bus.
Facilitates bi-directional peer-to-peer exchanges between:
1. Customer Voice Agent (Buyer)
2. Merchant Co-Pilot Agent (Lyzr)
3. Ledger Settlement Agent (Audit & Razorpay)

Every message is persisted to the Neon `band_messages` table for live telemetry.
"""
from typing import Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.db.models import BandMessage, Order
from backend.config import settings

class BandNegotiationBus:
    def __init__(self, room_id: str = None):
        self.room_id = room_id or settings.BAND_ROOM_ID

    async def broadcast_message(
        self,
        session: AsyncSession,
        order_id: int,
        sender_agent: str,
        recipient_agent: str,
        message_type: str,
        payload: Dict[str, Any]
    ) -> BandMessage:
        """
        Emits and records an agent-to-agent event.
        Message types:
        - ORDER_PROPOSAL (Customer Voice Agent -> Merchant Co-Pilot)
        - COUNTER_OFFER (Merchant Co-Pilot -> Customer Voice Agent)
        - ORDER_AGREED (Merchant Co-Pilot -> Ledger Settlement Agent)
        - FINALIZED_ORDER (Ledger Settlement Agent -> Vendor / Customer)
        """
        msg = BandMessage(
            order_id=order_id,
            room_id=self.room_id,
            sender_agent=sender_agent,
            recipient_agent=recipient_agent,
            message_type=message_type,
            payload_json=payload
        )
        session.add(msg)
        await session.flush()
        return msg

    async def get_room_history(self, session: AsyncSession, order_id: int) -> List[Dict[str, Any]]:
        """Returns the chronological BAND message transcript for an order."""
        stmt = select(BandMessage).where(BandMessage.order_id == order_id).order_by(BandMessage.created_at.asc())
        res = await session.execute(stmt)
        messages = res.scalars().all()
        return [
            {
                "id": m.id,
                "sender": m.sender_agent,
                "recipient": m.recipient_agent,
                "type": m.message_type,
                "payload": m.payload_json,
                "timestamp": m.created_at.isoformat() if m.created_at else None
            }
            for m in messages
        ]
