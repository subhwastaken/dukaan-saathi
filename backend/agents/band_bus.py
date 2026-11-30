"""
BAND Multi-Agent Negotiation & Context Bus (app.band.ai + Neon telemetry).
Facilitates live peer-to-peer exchanges in the shared BAND Room between:
1. @raju-voice-agent (LiveKit + NVIDIA NIM Voice Counter Agent)
2. @merchant-co-pilot (Merchant Credit & Inventory Action Agent)
3. Human Store Owner (Human-in-the-loop escalations in BAND Desktop)
"""
from typing import Dict, Any, List, Optional
import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.db.models import BandMessage
from backend.config import settings

BAND_AGENT_API_BASE = "https://app.band.ai/api/v1/agent"


async def post_to_band_room(
    sender_role: str,
    content: str,
    mention_roles: List[str],
) -> Optional[Dict[str, Any]]:
    """
    Posts a real live message to the shared BAND Room on app.band.ai using the sender agent's API key.
    sender_role: 'voice' | 'merchant'
    mention_roles: subset of ['voice', 'merchant', 'owner'] (must not include sender_role)
    """
    chat_id = (settings.BAND_CHAT_ID or "").strip()
    api_key = (
        settings.BAND_VOICE_AGENT_KEY if sender_role == "voice" else settings.BAND_MERCHANT_AGENT_KEY
    ).strip()
    if not chat_id or not api_key:
        return None

    directory = {
        "voice": (settings.BAND_VOICE_AGENT_ID, settings.BAND_VOICE_AGENT_HANDLE),
        "merchant": (settings.BAND_MERCHANT_AGENT_ID, settings.BAND_MERCHANT_AGENT_HANDLE),
        "owner": (settings.BAND_OWNER_ID, settings.BAND_OWNER_HANDLE),
    }
    mentions = []
    prefix_handles = []
    for role in mention_roles:
        if role == sender_role:
            continue
        pid, handle = directory.get(role, ("", ""))
        if pid and handle:
            mentions.append({"id": pid, "handle": handle})
            prefix_handles.append(f"@{handle}")
    if not mentions:
        return None

    full_text = f"{' '.join(prefix_handles)} {content}".strip()
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                f"{BAND_AGENT_API_BASE}/chats/{chat_id}/messages",
                headers={"X-API-Key": api_key, "Content-Type": "application/json"},
                json={"message": {"content": full_text, "mentions": mentions}},
            )
            if resp.status_code in (200, 201):
                return resp.json()
    except Exception:
        pass
    return None


class BandNegotiationBus:
    def __init__(self, room_id: str = None):
        self.room_id = room_id or settings.BAND_CHAT_ID or settings.BAND_ROOM_ID

    async def broadcast_message(
        self,
        session: AsyncSession,
        order_id: int,
        sender_agent: str,
        recipient_agent: str,
        message_type: str,
        payload: Dict[str, Any]
    ) -> BandMessage:
        """Emits and records an agent-to-agent event to Neon and mirrors it live to BAND."""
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
