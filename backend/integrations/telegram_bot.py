"""
Telegram Bot for Dukaan Saathi (@DukaanSaathi_Bot).
Interactive menu-driven Kirana ordering & Khata repayment bot:
1. New-user onboarding (Name + 10-digit Phone -> links existing Neon Khata or creates new one).
2. Persistent 2-option Menu: [Order Items] and [Pay Khata].
3. Order Items: send a full item list in one message OR multiple text/voice messages -> Finalize ->
   "Your order is ready to collect! How would you like to pay?" -> [Cash] [UPI] [Khata].
4. Pay Khata: check live balance and pay full/partial dues via Razorpay Test Mode UPI or Cash.
"""
import asyncio
import io
import re
from decimal import Decimal
from typing import Dict, Any, List, Optional
import httpx
import speech_recognition as sr
from pydub import AudioSegment
from gtts import gTTS
from sqlalchemy import select

from backend.config import settings
from backend.db.session import AsyncSessionLocal
from backend.db.models import Customer, CatalogItem
from backend.db.ledger import (
    calculate_customer_balance,
    record_payment_entry,
    settle_voice_order,
    to_decimal,
)
from backend.payments.razorpay_client import create_live_razorpay_qr
from backend.agents.band_bus import post_to_band_room
from backend.api.routes_events import event_manager
from skills.indic_kirana_matcher.scripts.match import match_order_items

TELEGRAM_API_BASE = f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}"

# Per-chat lightweight session state (onboarding step, active cart, pending UPI/Khata repayment)
_TG_SESSIONS: Dict[str, Dict[str, Any]] = {}


def _get_session(chat_id: str) -> Dict[str, Any]:
    return _TG_SESSIONS.setdefault(
        chat_id,
        {
            "mode": "idle",  # idle | ask_name | ask_phone | ordering | ask_khata_amount
            "pending_name": "",
            "cart": [],
            "pending_upi_link": None,
            "pending_khata_pay": None,
        },
    )


def _main_menu_keyboard() -> Dict[str, Any]:
    return {
        "inline_keyboard": [
            [
                {"text": "🛒 Order Items (सामान मंगाएं)", "callback_data": "menu_order"},
                {"text": "💳 Pay Khata (खाता चुकाएं)", "callback_data": "menu_khata"},
            ]
        ]
    }


def _cart_keyboard() -> Dict[str, Any]:
    return {
        "inline_keyboard": [
            [{"text": "✅ ऑर्डर तैयार करें (Ready & Pay)", "callback_data": "tg_finalize"}],
            [
                {"text": "🗑️ कार्ट खाली करें", "callback_data": "tg_clear_cart"},
                {"text": "🏠 मेनू", "callback_data": "menu_home"},
            ],
        ]
    }


def _payment_keyboard() -> Dict[str, Any]:
    return {
        "inline_keyboard": [
            [
                {"text": "💵 Cash (नकद)", "callback_data": "tg_pay_cash"},
                {"text": "📱 UPI (Razorpay)", "callback_data": "tg_pay_upi"},
                {"text": "📒 Khata (खाता)", "callback_data": "tg_pay_khata"},
            ],
            [{"text": "➕ और सामान जोड़ें", "callback_data": "menu_order"}],
        ]
    }


async def send_telegram_message(
    chat_id: str,
    text: str,
    reply_markup: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Sends a formatted message to a Telegram user or vendor."""
    if not settings.TELEGRAM_BOT_TOKEN:
        return {"ok": True, "mock": True, "chat_id": chat_id, "text": text}

    url = f"{TELEGRAM_API_BASE}/sendMessage"
    payload: Dict[str, Any] = {"chat_id": chat_id, "text": text, "parse_mode": "HTML"}
    if reply_markup:
        payload["reply_markup"] = reply_markup

    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(url, json=payload, timeout=10.0)
            return resp.json()
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def _answer_callback(client: httpx.AsyncClient, callback_id: str) -> None:
    try:
        await client.post(
            f"{TELEGRAM_API_BASE}/answerCallbackQuery",
            json={"callback_query_id": callback_id},
            timeout=5.0,
        )
    except Exception:
        pass


async def send_telegram_voice(
    chat_id: str,
    voice_bytes: bytes,
    caption: Optional[str] = None,
) -> Dict[str, Any]:
    """Sends a voice audio note (.ogg) directly to a Telegram chat."""
    if not settings.TELEGRAM_BOT_TOKEN or not voice_bytes:
        return {"ok": True, "mock": True}

    url = f"{TELEGRAM_API_BASE}/sendVoice"
    files = {"voice": ("soundbox.ogg", voice_bytes, "audio/ogg")}
    data: Dict[str, Any] = {"chat_id": chat_id}
    if caption:
        data["caption"] = caption
        data["parse_mode"] = "HTML"

    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(url, data=data, files=files, timeout=15.0)
            return resp.json()
    except Exception as e:
        return {"ok": False, "error": str(e)}


def transcribe_audio_bytes(audio_bytes: bytes) -> str:
    """Converts Telegram voice note (OGG/OPUS) to WAV and transcribes in Hindi/English."""
    try:
        seg = AudioSegment.from_file(io.BytesIO(audio_bytes))
        wav_fp = io.BytesIO()
        seg.export(wav_fp, format="wav")
        wav_fp.seek(0)
        r = sr.Recognizer()
        with sr.AudioFile(wav_fp) as source:
            audio_data = r.record(source)
        try:
            return r.recognize_google(audio_data, language="hi-IN")
        except sr.UnknownValueError:
            return r.recognize_google(audio_data, language="en-IN")
    except Exception as e:
        print(f"Transcription error: {e}")
        return ""


def generate_soundbox_voice(text: str, lang: str = "hi") -> bytes:
    """Generates an OGG Opus audio file for Telegram voice note."""
    try:
        tts = gTTS(text=text, lang=lang)
        mp3_fp = io.BytesIO()
        tts.write_to_fp(mp3_fp)
        mp3_fp.seek(0)
        seg = AudioSegment.from_file(mp3_fp, format="mp3")
        ogg_fp = io.BytesIO()
        seg.export(ogg_fp, format="ogg", codec="libopus")
        return ogg_fp.getvalue()
    except Exception as e:
        print(f"TTS generation error: {e}")
        return b""


async def send_vendor_approval_card(
    chat_id: str,
    order_id: int,
    customer_name: str,
    items_summary: str,
    total_amount: float,
    udhaar_amount: float,
    upfront_amount: float,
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
                {"text": "❌ Reject (अस्वीकारें)", "callback_data": f"reject_{order_id}"},
            ]
        ]
    }
    return await send_telegram_message(chat_id, text, keyboard)


def _format_cart_lines(cart: List[Dict[str, Any]]) -> str:
    if not cart:
        return "<i>कार्ट खाली है।</i>"
    lines = [
        f"• <b>{i['name']}</b> — {float(i['qty']):g} {i['unit']} (₹{float(i['price']) * float(i['qty']):.0f})"
        for i in cart
    ]
    total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
    return "\n".join(lines) + f"\n\n💰 <b>कुल राशि: ₹{total:.0f}</b>"


async def _parse_items_to_cart(session, text: str, cart: List[Dict[str, Any]]) -> List[str]:
    """Extracts items from Hindi/English text or voice transcript using CustomerVoiceAgent + live Neon catalog."""
    from backend.agents.customer_agent import CustomerVoiceAgent

    agent = CustomerVoiceAgent()
    extracted = await agent.extract_order_intent(text, "hi")
    raw_items = extracted.get("items") or []

    # Fallback: split comma/newline list if LLM returned empty
    if not raw_items:
        for chunk in re.split(r"[\n,]+|\s+और\s+|\s+and\s+", text):
            c = chunk.strip()
            if c:
                raw_items.append({"raw_text": c, "qty": 1.0, "unit": "unit"})

    cat_rows = (await session.execute(select(CatalogItem))).scalars().all()
    catalog = [
        {
            "id": c.id,
            "sku_code": c.sku_code,
            "name": c.name,
            "unit": c.unit,
            "unit_price": float(c.unit_price),
            "stock_qty": float(c.stock_qty),
            "aliases_json": c.aliases_json,
        }
        for c in cat_rows
    ]

    matched = match_order_items(raw_items, catalog).get("matches", [])
    notes: List[str] = []
    in_stock_map = {c.name: c for c in cat_rows}
    for m in matched:
        name = m.get("catalog_name")
        if not name or name not in in_stock_map:
            notes.append(f"⚠️ '{m.get('raw_text', '')}' दुकान की लिस्ट में नहीं मिला।")
            continue
        cat_obj = in_stock_map[name]
        req_qty = max(0.1, float(m.get("qty") or 1.0))
        if float(cat_obj.stock_qty) <= 0:
            notes.append(f"❌ <b>{cat_obj.name}</b> अभी स्टॉक में खत्म है।")
            continue
        existing = next((x for x in cart if x["name"] == cat_obj.name), None)
        if existing:
            existing["qty"] = float(existing["qty"]) + req_qty
        else:
            cart.append({
                "name": cat_obj.name,
                "qty": req_qty,
                "unit": cat_obj.unit,
                "price": float(cat_obj.unit_price),
            })
        notes.append(f"✅ जोड़ा गया: {req_qty:g} {cat_obj.unit} <b>{cat_obj.name}</b>")
    return notes


async def _find_customer_by_chat(session, chat_id: str) -> Optional[Customer]:
    return (
        await session.execute(select(Customer).where(Customer.telegram_id == chat_id))
    ).scalar_one_or_none()


async def _send_main_menu(chat_id: str, cust: Customer, session) -> None:
    bal = float(await calculate_customer_balance(session, cust.id))
    text = (
        f"🪔 <b>नमस्ते {cust.name} जी! दुकान साथी में स्वागत है।</b>\n"
        f"📒 <b>खाता बकाया:</b> ₹{bal:.0f} / ₹{float(cust.credit_limit):.0f}\n\n"
        f"कृपया नीचे से चुनें:"
    )
    await send_telegram_message(chat_id, text, _main_menu_keyboard())


async def _handle_callback(client: httpx.AsyncClient, cb: Dict[str, Any]) -> None:
    cb_id = cb["id"]
    await _answer_callback(client, cb_id)
    chat_id = str(cb["message"]["chat"]["id"])
    data = cb.get("data", "")
    st = _get_session(chat_id)

    async with AsyncSessionLocal() as session:
        cust = await _find_customer_by_chat(session, chat_id)
        if not cust:
            st["mode"] = "ask_name"
            await send_telegram_message(chat_id, "👋 नमस्ते! शुरू करने से पहले कृपया अपना <b>नाम</b> बताइए:")
            return

        if data == "menu_home":
            st["mode"] = "idle"
            await _send_main_menu(chat_id, cust, session)
            return

        if data == "menu_order":
            st["mode"] = "ordering"
            cart_preview = f"\n\n{_format_cart_lines(st['cart'])}" if st["cart"] else ""
            await send_telegram_message(
                chat_id,
                "🛒 <b>सामान ऑर्डर करें:</b>\n"
                "आप अपना पूरा सामान <b>एक ही लिस्ट में लिखकर</b> भेज सकते हैं या 🎙️ <b>वॉइस मैसेज</b> रिकॉर्ड करके भेजें।\n"
                "<i>उदाहरण: '1 किलो आटा, आधा लीटर दूध, 1 लीटर सरसों का तेल'</i>"
                + cart_preview,
                _cart_keyboard() if st["cart"] else None,
            )
            return

        if data == "tg_clear_cart":
            st["cart"] = []
            st["mode"] = "ordering"
            await send_telegram_message(chat_id, "🗑️ कार्ट खाली कर दिया गया है। अब नया सामान लिखकर या बोलकर भेजें।")
            return

        if data == "tg_finalize":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ आपका कार्ट अभी खाली है। पहले सामान लिखकर या बोलकर भेजें।")
                return
            st["mode"] = "idle"
            await send_telegram_message(
                chat_id,
                f"✅ <b>आपका ऑर्डर तैयार है! आप दुकान से आकर सामान कलेक्ट कर सकते हैं।</b>\n\n"
                f"{_format_cart_lines(st['cart'])}\n\n"
                f"💳 <b>आप पेमेंट कैसे करना चाहेंगे?</b>",
                _payment_keyboard(),
            )
            return

        if data == "tg_pay_cash":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ कार्ट खाली है।", _main_menu_keyboard())
                return
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="cash",
                raw_transcript="",
                language="hi",
            )
            if not ok:
                await send_telegram_message(chat_id, f"❌ ऑर्डर सेव नहीं हो पाया: {info.get('error', 'error')}")
                return
            st["cart"] = []
            await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "paid"})
            await send_telegram_message(
                chat_id,
                f"💵 <b>ठीक है भैया, दुकान पे आके सामान कलेक्ट करने के टाइम ₹{info['total']:.0f} कैश दे दीजिएगा!</b> 🙏\n"
                f"🧾 ऑर्डर #{info['order_id']} कन्फर्म हो गया है।",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_pay_khata":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ कार्ट खाली है।", _main_menu_keyboard())
                return
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="udhaar",
                raw_transcript="",
                language="hi",
            )
            if not ok:
                avail = info.get("available_credit", 0)
                await send_telegram_message(
                    chat_id,
                    f"⚠️ भैया खाते की लिमिट पार हो रही है (सिर्फ ₹{avail:.0f} बाकी है)। कृपया <b>UPI</b> या <b>Cash</b> चुनें।",
                    _payment_keyboard(),
                )
                return
            st["cart"] = []
            await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "on_credit"})
            await send_telegram_message(
                chat_id,
                f"📒 <b>₹{info['total']:.0f} आपके खाते में लिख दिया गया है!</b>\n"
                f"🧾 ऑर्डर #{info['order_id']} | नया खाता बकाया: <b>₹{info['new_balance']:.0f}</b>\n"
                f"दुकान पे आके सामान ले लीजिएगा! 🙏",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_pay_upi":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ कार्ट खाली है।", _main_menu_keyboard())
                return
            total = sum(float(i["price"]) * float(i["qty"]) for i in st["cart"])
            rzp = await create_live_razorpay_qr(
                amount_inr=total,
                customer_name=cust.name,
                customer_phone=cust.phone or "+919876543210",
                description=f"Dukaan Saathi Telegram Order ({cust.name})",
            )
            st["pending_upi_link"] = rzp
            link_url = rzp.get("short_url") or "https://rzp.io/i/test"
            await send_telegram_message(
                chat_id,
                f"📱 <b>UPI / Razorpay पेमेंट (₹{total:.0f})</b>\n\n"
                f"🔗 <a href='{link_url}'>यहाँ क्लिक करके ₹{total:.0f} पे करें (Razorpay Test Mode)</a>\n\n"
                f"पेमेंट करने के बाद नीचे कन्फर्म बटन दबाएं:",
                {
                    "inline_keyboard": [
                        [{"text": "✅ पेमेंट हो गया (Confirm UPI)", "callback_data": "tg_confirm_upi"}],
                        [{"text": "💵 कैश में बदलें", "callback_data": "tg_pay_cash"}],
                    ]
                },
            )
            return

        if data == "tg_confirm_upi":
            if not st["cart"]:
                await send_telegram_message(chat_id, "✅ आपका ऑर्डर पहले ही कन्फर्म हो चुका है।", _main_menu_keyboard())
                return
            ref = (st.get("pending_upi_link") or {}).get("link_id")
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="razorpay_upi",
                raw_transcript="",
                language="hi",
                reference_id=ref,
            )
            st["cart"] = []
            st["pending_upi_link"] = None
            if ok:
                await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "paid"})
                await send_telegram_message(
                    chat_id,
                    f"✅ <b>₹{info['total']:.0f} UPI पेमेंट मिल गया!</b>\n"
                    f"🧾 ऑर्डर #{info['order_id']} कन्फर्म है — दुकान पे आके सामान ले लीजिएगा! 🙏",
                    _main_menu_keyboard(),
                )
            return

        if data == "menu_khata":
            st["mode"] = "idle"
            bal = float(await calculate_customer_balance(session, cust.id))
            if bal <= 0:
                await send_telegram_message(
                    chat_id,
                    f"🎉 <b>{cust.name} जी, आपका खाता बिल्कुल साफ है (₹0 बकाया)!</b>",
                    _main_menu_keyboard(),
                )
                return
            await send_telegram_message(
                chat_id,
                f"📒 <b>आपका वर्तमान खाता बकाया: ₹{bal:.0f}</b>\n\nआप कितना और कैसे चुकाना चाहेंगे?",
                {
                    "inline_keyboard": [
                        [{"text": f"⚡ पूरा ₹{bal:.0f} UPI से चुकाएं", "callback_data": "tg_khata_upi_full"}],
                        [{"text": "✏️ कम रकम (Partial) चुकाएं", "callback_data": "tg_khata_upi_custom"}],
                        [{"text": "💵 दुकान पर कैश दूंगा", "callback_data": "tg_khata_cash"}],
                        [{"text": "🏠 मेनू", "callback_data": "menu_home"}],
                    ]
                },
            )
            return

        if data == "tg_khata_cash":
            bal = float(await calculate_customer_balance(session, cust.id))
            await send_telegram_message(
                chat_id,
                f"💵 ठीक है भैया, दुकान पे आके काउंटर पर ₹{bal:.0f} कैश जमा करा दीजिएगा! 🙏",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_khata_upi_custom":
            st["mode"] = "ask_khata_amount"
            await send_telegram_message(chat_id, "✏️ कृपया रकम लिखकर भेजें जितनी आप अभी चुकाना चाहते हैं (जैसे: <code>200</code>):")
            return

        if data == "tg_khata_upi_full":
            bal = float(await calculate_customer_balance(session, cust.id))
            if bal <= 0:
                await send_telegram_message(chat_id, "🎉 आपका खाता पहले से ₹0 है!", _main_menu_keyboard())
                return
            await _send_khata_upi_link(chat_id, cust, bal, st)
            return

        if data == "tg_confirm_khata_upi":
            pending = st.get("pending_khata_pay")
            if not pending:
                await send_telegram_message(chat_id, "✅ पेमेंट पहले ही दर्ज हो चुका है।", _main_menu_keyboard())
                return
            pay_amt = float(pending["amount"])
            ref = pending.get("link_id")
            await record_payment_entry(
                session=session,
                customer_id=cust.id,
                order_id=None,
                amount=to_decimal(pay_amt),
                reference_id=ref,
                approved_by_vendor=True,
                notes=f"Telegram UPI Khata repayment ({cust.name})",
            )
            await session.commit()
            new_bal = float(await calculate_customer_balance(session, cust.id))
            st["pending_khata_pay"] = None
            asyncio.create_task(
                post_to_band_room(
                    sender_role="merchant",
                    content=f"[TELEGRAM KHATA REPAYMENT] {cust.name} paid ₹{pay_amt:.0f} via UPI. Remaining Khata balance: ₹{new_bal:.0f}.",
                    mention_roles=["owner"],
                )
            )
            await event_manager.broadcast("ledger_updated", {"customer_id": cust.id, "new_balance": new_bal})
            await send_telegram_message(
                chat_id,
                f"✅ <b>धन्यवाद {cust.name} जी! ₹{pay_amt:.0f} खाते में जमा हो गए।</b>\n"
                f"📒 नया बकाया: <b>₹{new_bal:.0f}</b> 🙏",
                _main_menu_keyboard(),
            )
            return


async def _send_khata_upi_link(chat_id: str, cust: Customer, amount: float, st: Dict[str, Any]) -> None:
    rzp = await create_live_razorpay_qr(
        amount_inr=amount,
        customer_name=cust.name,
        customer_phone=cust.phone or "+919876543210",
        description=f"Dukaan Saathi Khata Repayment ({cust.name})",
    )
    st["pending_khata_pay"] = {"amount": amount, "link_id": rzp.get("link_id")}
    link_url = rzp.get("short_url") or "https://rzp.io/i/test"
    await send_telegram_message(
        chat_id,
        f"💳 <b>खाता पेमेंट — ₹{amount:.0f} (Razorpay Test Mode)</b>\n\n"
        f"🔗 <a href='{link_url}'>यहाँ क्लिक करके ₹{amount:.0f} पे करें</a>\n\n"
        f"पेमेंट करने के बाद नीचे कन्फर्म दबाएं:",
        {
            "inline_keyboard": [
                [{"text": "✅ पेमेंट हो गया (Confirm)", "callback_data": "tg_confirm_khata_upi"}],
                [{"text": "🏠 मेनू", "callback_data": "menu_home"}],
            ]
        },
    )


async def run_telegram_polling():
    """Long-polling runner for @DukaanSaathi_Bot."""
    if not settings.TELEGRAM_BOT_TOKEN:
        print("Telegram Bot token not set. Polling disabled.")
        return

    offset = 0
    print("🤖 Telegram Bot @DukaanSaathi_Bot live polling started...")

    async with httpx.AsyncClient(timeout=30.0) as client:
        while True:
            try:
                url = f"{TELEGRAM_API_BASE}/getUpdates?offset={offset}&timeout=20"
                resp = await client.get(url)
                if resp.status_code != 200:
                    await asyncio.sleep(2)
                    continue

                for update in resp.json().get("result", []):
                    offset = update["update_id"] + 1

                    # 1. Handle inline button clicks
                    if "callback_query" in update:
                        await _handle_callback(client, update["callback_query"])
                        continue

                    msg = update.get("message")
                    if not msg:
                        continue

                    chat_id = str(msg["chat"]["id"])
                    text_input = (msg.get("text") or "").strip()
                    contact = msg.get("contact")
                    voice = msg.get("voice") or msg.get("audio")
                    st = _get_session(chat_id)

                    async with AsyncSessionLocal() as session:
                        cust = await _find_customer_by_chat(session, chat_id)

                        # /start or /menu
                        if text_input.startswith(("/start", "/menu")):
                            if cust:
                                st["mode"] = "idle"
                                await _send_main_menu(chat_id, cust, session)
                            else:
                                st["mode"] = "ask_name"
                                await send_telegram_message(
                                    chat_id,
                                    "🪔 <b>दुकान साथी (Dukaan Saathi) में आपका स्वागत है!</b>\n\n"
                                    "पहली बार जुड़ने के लिए कृपया अपना <b>नाम</b> लिखकर भेजें:",
                                )
                            continue

                        # New-user onboarding: Step 1 (Name)
                        if not cust and st["mode"] in ("idle", "ask_name"):
                            if st["mode"] == "idle":
                                st["mode"] = "ask_name"
                                await send_telegram_message(
                                    chat_id,
                                    "🪔 <b>दुकान साथी में स्वागत है!</b> पहले कृपया अपना <b>नाम</b> बताइए:",
                                )
                                continue
                            clean_name = " ".join(text_input.split())
                            if len(clean_name) < 2 or clean_name.isdigit():
                                await send_telegram_message(chat_id, "⚠️ कृपया सही नाम लिखकर भेजें:")
                                continue
                            st["pending_name"] = clean_name.title()
                            st["mode"] = "ask_phone"
                            await send_telegram_message(
                                chat_id,
                                f"शुक्रिया <b>{st['pending_name']}</b> जी! अब अपना <b>10 अंकों का फोन नंबर</b> लिखकर भेजें (या नीचे बटन से शेयर करें):",
                                {
                                    "keyboard": [[{"text": "📱 Share Phone Number", "request_contact": True}]],
                                    "resize_keyboard": True,
                                    "one_time_keyboard": True,
                                },
                            )
                            continue

                        # New-user onboarding: Step 2 (Phone -> link existing or create new Customer)
                        if not cust and st["mode"] == "ask_phone":
                            raw_phone = (contact.get("phone_number") if contact else text_input) or ""
                            digits = "".join(ch for ch in raw_phone if ch.isdigit())
                            if len(digits) < 10:
                                await send_telegram_message(chat_id, "⚠️ कृपया सही 10 अंकों का फोन नंबर भेजें (जैसे: <code>9876541234</code>):")
                                continue
                            last10 = digits[-10:]
                            norm_phone = f"+91{last10}"
                            # Link to existing Neon customer if phone matches (avoids duplicates!)
                            all_custs = (await session.execute(select(Customer))).scalars().all()
                            existing = next(
                                (
                                    c for c in all_custs
                                    if c.telegram_id != "walkin_guest"
                                    and "".join(ch for ch in (c.phone or "") if ch.isdigit()).endswith(last10)
                                ),
                                None,
                            )
                            if existing:
                                existing.telegram_id = chat_id
                                await session.commit()
                                cust = existing
                            else:
                                cust = Customer(
                                    telegram_id=chat_id,
                                    name=st["pending_name"] or "Customer",
                                    phone=norm_phone,
                                    preferred_language="hi",
                                    credit_limit=Decimal("2000.00"),
                                )
                                session.add(cust)
                                await session.commit()
                                await session.refresh(cust)
                            st["mode"] = "idle"
                            await send_telegram_message(
                                chat_id,
                                f"✅ <b>{cust.name} जी, आपका अकाउंट जुड़ गया है!</b>",
                                {"remove_keyboard": True},
                            )
                            await _send_main_menu(chat_id, cust, session)
                            continue

                        # Custom partial Khata repayment amount
                        if cust and st["mode"] == "ask_khata_amount" and text_input:
                            nums = re.findall(r"\d+(?:\.\d+)?", text_input)
                            bal = float(await calculate_customer_balance(session, cust.id))
                            if not nums:
                                await send_telegram_message(chat_id, "⚠️ कृपया सही रकम नंबर में लिखें (जैसे: <code>200</code>):")
                                continue
                            amt = float(nums[0])
                            if amt <= 0 or amt > bal:
                                await send_telegram_message(
                                    chat_id,
                                    f"⚠️ कृपया ₹1 से ₹{bal:.0f} के बीच की रकम लिखें:",
                                )
                                continue
                            st["mode"] = "idle"
                            await _send_khata_upi_link(chat_id, cust, amt, st)
                            continue

                        # Ordering via text list OR voice note (works in ordering mode OR anytime user sends items directly)
                        transcript = ""
                        if voice:
                            file_id = voice["file_id"]
                            f_resp = await client.get(f"{TELEGRAM_API_BASE}/getFile?file_id={file_id}")
                            if f_resp.status_code == 200:
                                file_path = f_resp.json().get("result", {}).get("file_path")
                                if file_path:
                                    a_resp = await client.get(
                                        f"https://api.telegram.org/file/bot{settings.TELEGRAM_BOT_TOKEN}/{file_path}"
                                    )
                                    if a_resp.status_code == 200:
                                        transcript = transcribe_audio_bytes(a_resp.content)
                            if not transcript:
                                await send_telegram_message(
                                    chat_id,
                                    "⚠️ आवाज़ साफ नहीं सुनाई दी। कृपया दोबारा बोलें या लिखकर भेजें।",
                                )
                                continue
                            await send_telegram_message(chat_id, f"🎙️ <i>\"{transcript}\"</i>")
                        elif text_input:
                            transcript = text_input
                        else:
                            continue

                        st["mode"] = "ordering"
                        notes = await _parse_items_to_cart(session, transcript, st["cart"])
                        summary = "\n".join(notes)
                        await send_telegram_message(
                            chat_id,
                            f"{summary}\n\n📦 <b>आपका कार्ट:</b>\n{_format_cart_lines(st['cart'])}\n\n"
                            f"और सामान जोड़ना हो तो लिखें या बोलें, वरना नीचे <b>ऑर्डर तैयार करें</b> दबाएं:",
                            _cart_keyboard(),
                        )

            except Exception:
                await asyncio.sleep(2)
