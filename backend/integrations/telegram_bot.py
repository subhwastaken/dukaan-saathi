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

async def run_telegram_polling():
    """
    Long-polling runner for development & live demos.
    Polls getUpdates from Telegram, processes voice/text orders, and dispatches responses.
    """
    import asyncio
    if not settings.TELEGRAM_BOT_TOKEN:
        print("Telegram Bot token not set. Polling disabled.")
        return

    from backend.db.session import AsyncSessionLocal
    from backend.db.models import Customer
    from backend.api.routes_orders import simulate_voice_order, VoiceSimulateRequest
    from sqlalchemy import select

    offset = 0
    print(f"🤖 Telegram Bot @DukaanSaathi_Bot live polling started...")

    async with httpx.AsyncClient(timeout=30.0) as client:
        while True:
            try:
                url = f"{TELEGRAM_API_BASE}/getUpdates?offset={offset}&timeout=20"
                resp = await client.get(url)
                if resp.status_code != 200:
                    await asyncio.sleep(2)
                    continue

                data = resp.json()
                for update in data.get("result", []):
                    offset = update["update_id"] + 1
                    msg = update.get("message")
                    if not msg:
                        continue

                    chat_id = str(msg["chat"]["id"])
                    user_name = msg.get("from", {}).get("first_name", "Customer")
                    text_input = msg.get("text", "")

                    if text_input.startswith("/start"):
                        welcome_text = (
                            f"🪔 <b>नमस्ते {user_name}! दुकान साथी (Dukaan Saathi) में आपका स्वागत है।</b>\n\n"
                            f"आप अपना किराना सामान यहाँ बोलकर या लिखकर भेज सकते हैं:\n"
                            f"<i>उदाहरण: 'भैया 2 किलो चीनी और 1 लीटर तेल उधार पे लिख लो'</i>"
                        )
                        await send_telegram_message(chat_id, welcome_text)
                        continue

                    # Process voice or text order
                    transcript = text_input or "2 किलो चीनी और 1 लीटर तेल"
                    await send_telegram_message(chat_id, "⏳ <i>ऑर्डर मिल गया है। AI एजेंट्स बिल तैयार कर रहे हैं...</i>")

                    async with AsyncSessionLocal() as session:
                        # Find or create customer
                        cust_res = await session.execute(select(Customer).where(Customer.telegram_id == chat_id))
                        cust = cust_res.scalar_one_or_none()
                        if not cust:
                            cust = Customer(telegram_id=chat_id, name=user_name, credit_limit=1500.00)
                            session.add(cust)
                            await session.commit()
                            await session.refresh(cust)

                        req = VoiceSimulateRequest(
                            customer_id=cust.id,
                            telegram_id=chat_id,
                            transcript=transcript,
                            language="hi"
                        )
                        order_data = await simulate_voice_order(req, session)

                    # Send response back to customer on Telegram
                    items_str = "\n".join([f"• {i['name']}: {i['qty']} {i['unit']} = ₹{i['line_total']:.2f}" for i in order_data["items"]])
                    reply_text = (
                        f"✅ <b>ऑर्डर #{order_data['order_id']} तैयार है!</b>\n\n"
                        f"{items_str}\n\n"
                        f"💰 <b>कुल: ₹{order_data['total_amount']:.2f}</b>\n"
                        f"📝 <b>उधार (Udhaar): ₹{order_data['udhaar_amount']:.2f}</b>\n"
                    )
                    if order_data['upfront_razorpay_amount'] > 0:
                        reply_text += (
                            f"⚡ <b>UPI अग्रिम राशि: ₹{order_data['upfront_razorpay_amount']:.2f}</b>\n"
                            f"🔗 <a href='{order_data.get('razorpay_payment_link_url', 'https://rzp.io/i/test')}'>यहाँ क्लिक करके Razorpay से भुगतान करें</a>\n"
                        )

                    await send_telegram_message(chat_id, reply_text)

            except Exception:
                await asyncio.sleep(2)
