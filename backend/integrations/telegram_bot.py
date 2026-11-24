"""
Telegram Bot helper for Dukaan Saathi.
Formats and sends interactive cards with inline keyboards for:
1. Vendor 1-Tap Approval Gate ([Approve] [Edit] [Reject])
2. Customer Split-Payment Counter-Offer Accept/Decline
3. Razorpay Test Checkout link
"""
import httpx
from typing import Dict, Any, Optional
from backend.config import settings

TELEGRAM_API_BASE = f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}"

async def send_telegram_message(
    chat_id: str,
    text: str,
    reply_markup: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Sends a formatted message to a Telegram user or vendor."""
    if not settings.TELEGRAM_BOT_TOKEN:
        # Mock mode when token is absent
        return {"ok": True, "mock": True, "chat_id": chat_id, "text": text}

    url = f"{TELEGRAM_API_BASE}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML"
    }
    if reply_markup:
        payload["reply_markup"] = reply_markup

    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(url, json=payload, timeout=10.0)
            return resp.json()
    except Exception as e:
        return {"ok": False, "error": str(e)}

async def send_vendor_approval_card(
    chat_id: str,
    order_id: int,
    customer_name: str,
    items_summary: str,
    total_amount: float,
    udhaar_amount: float,
    upfront_amount: float
) -> Dict[str, Any]:
    """Sends 1-tap approval card to shopkeeper."""
    text = (
        f"🛒 <b>नया ऑर्डर #{order_id} (Dukaan Saathi)</b>\n"
        f"👤 <b>ग्राहक:</b> {customer_name}\n\n"
        f"📦 <b>सामान:</b>\n{items_summary}\n\n"
        f"💰 <b>कुल राशि:</b> ₹{total_amount:.2f}\n"
        f"📝 <b>उधार (Udhaar):</b> ₹{udhaar_amount:.2f}\n"
        f"⚡ <b>अग्रिम (UPI):</b> ₹{upfront_amount:.2f}\n\n"
        f"<i>कृपया पुष्टि करें:</i>"
    )
    keyboard = {
        "inline_keyboard": [
            [
                {"text": "✅ Approve (स्वीकारें)", "callback_data": f"approve_{order_id}"},
                {"text": "❌ Reject (अस्वीकारें)", "callback_data": f"reject_{order_id}"}
            ]
        ]
    }
    return await send_telegram_message(chat_id, text, keyboard)
