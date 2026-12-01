"""
Telegram Bot for Dukaan Saathi (@DukaanSaathi_Bot).
Interactive menu-driven Kirana ordering & Khata repayment bot (universal English UI; understands English, Hindi & Hinglish orders):
1. New-user onboarding (Name + 10-digit Phone -> links existing Neon Khata or creates new one).
2. Persistent 2-option Menu: [Order Items] and [Pay Khata].
3. Order Items: send a full item list in one message OR multiple text/voice messages -> Finalize ->
   "Your order is ready! You can collect it from the store. How would you like to pay?" -> [Cash] [UPI] [Khata].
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
                {"text": "🛒 Order Items", "callback_data": "menu_order"},
                {"text": "💳 Pay Khata", "callback_data": "menu_khata"},
            ]
        ]
    }


def _cart_keyboard() -> Dict[str, Any]:
    return {
        "inline_keyboard": [
            [{"text": "✅ Ready & Choose Payment", "callback_data": "tg_finalize"}],
            [
                {"text": "🗑️ Clear Cart", "callback_data": "tg_clear_cart"},
                {"text": "🏠 Menu", "callback_data": "menu_home"},
            ],
        ]
    }


def _payment_keyboard() -> Dict[str, Any]:
    return {
        "inline_keyboard": [
            [
                {"text": "💵 Cash", "callback_data": "tg_pay_cash"},
                {"text": "📱 UPI (Razorpay)", "callback_data": "tg_pay_upi"},
                {"text": "📒 Khata", "callback_data": "tg_pay_khata"},
            ],
            [{"text": "➕ Add More Items", "callback_data": "menu_order"}],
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


async def _react_to_message(client: httpx.AsyncClient, chat_id: str, message_id: int, emoji: str) -> None:
    """Adds a native Telegram emoji reaction (👀, ❤️, 👍, 🤝, 🎉) to the user's message."""
    if not settings.TELEGRAM_BOT_TOKEN or not message_id:
        return
    try:
        await client.post(
            f"{TELEGRAM_API_BASE}/setMessageReaction",
            json={
                "chat_id": chat_id,
                "message_id": message_id,
                "reaction": [{"type": "emoji", "emoji": emoji}],
            },
            timeout=5.0,
        )
    except Exception:
        pass


def transcribe_audio_bytes(audio_bytes: bytes) -> str:
    """Converts Telegram voice note (OGG/OPUS) to WAV and transcribes in English/Hindi."""
    try:
        seg = AudioSegment.from_file(io.BytesIO(audio_bytes))
        wav_fp = io.BytesIO()
        seg.export(wav_fp, format="wav")
        wav_fp.seek(0)
        r = sr.Recognizer()
        with sr.AudioFile(wav_fp) as source:
            audio_data = r.record(source)
        try:
            return r.recognize_google(audio_data, language="en-IN")
        except sr.UnknownValueError:
            return r.recognize_google(audio_data, language="hi-IN")
    except Exception as e:
        print(f"Transcription error: {e}")
        return ""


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
        f"🛒 <b>New Order #{order_id} (Dukaan Saathi)</b>\n"
        f"👤 <b>Customer:</b> {customer_name}\n\n"
        f"📦 <b>Items:</b>\n{items_summary}\n\n"
        f"💰 <b>Total:</b> ₹{total_amount:.2f}\n"
        f"📒 <b>Khata:</b> ₹{udhaar_amount:.2f}\n"
        f"⚡ <b>Upfront (UPI):</b> ₹{upfront_amount:.2f}\n\n"
        f"<i>Please confirm:</i>"
    )
    keyboard = {
        "inline_keyboard": [
            [
                {"text": "✅ Approve", "callback_data": f"approve_{order_id}"},
                {"text": "❌ Reject", "callback_data": f"reject_{order_id}"},
            ]
        ]
    }
    return await send_telegram_message(chat_id, text, keyboard)


def _format_cart_lines(cart: List[Dict[str, Any]]) -> str:
    if not cart:
        return "<i>Your cart is empty.</i>"
    lines = [
        f"• <b>{i['name']}</b> — {float(i['qty']):g} {i['unit']} (₹{float(i['price']) * float(i['qty']):.0f})"
        for i in cart
    ]
    total = sum(float(i["price"]) * float(i["qty"]) for i in cart)
    return "\n".join(lines) + f"\n\n💰 <b>Total: ₹{total:.0f}</b>"


def _extract_qty_and_query(chunk: str) -> tuple[float, str]:
    """Extracts numeric/Hindi/English quantity from a single item phrase (e.g. 'half litre milk' -> (0.5, 'milk'))."""
    s = chunk.strip()
    low = s.lower()
    qty = 1.0
    # Grams / ml -> convert to kg / litre
    m_small = re.search(r"(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams|ml|ग्राम|एमएल)\b", low)
    if m_small:
        qty = round(float(m_small.group(1)) / 1000.0, 3)
        s = re.sub(r"(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams|ml|ग्राम|एमएल)\b", " ", s, count=1, flags=re.I)
    elif re.search(r"\b(?:half|aadha|adha)\b|आधा", low):
        qty = 0.5
        s = re.sub(r"\b(?:half|aadha|adha)\b|आधा", " ", s, count=1, flags=re.I)
    elif re.search(r"\b(?:quarter|paav|pav)\b|पाव", low):
        qty = 0.25
        s = re.sub(r"\b(?:quarter|paav|pav)\b|पाव", " ", s, count=1, flags=re.I)
    elif re.search(r"\b(?:dedh)\b|डेढ़", low):
        qty = 1.5
        s = re.sub(r"\b(?:dedh)\b|डेढ़", " ", s, count=1, flags=re.I)
    else:
        m_num = re.search(r"\b(\d+(?:\.\d+)?)\b", low)
        if m_num:
            qty = float(m_num.group(1))
            s = re.sub(r"\b\d+(?:\.\d+)?\b", " ", s, count=1)
    # Strip unit & filler words so catalog matcher sees clean item names
    s = re.sub(
        r"\b(?:kg|kgs|kilo|kilogram|litre|litres|liter|liters|ltr|l|packet|packets|pkt|pack|piece|pieces|pcs|of|give|me|please|want|need|order|add|send|chahiye|dena|de\s+do|daal\s+do)\b"
        r"|किलो|लीटर|पैकेट|चाहिए|देना|दे\s+दो|डाल\s+दो|मुझे|भैया|एक|दो",
        " ",
        s,
        flags=re.I,
    )
    clean = " ".join(s.split()).strip(" -.,")
    return max(0.05, qty), clean


async def _parse_items_to_cart(session, text: str, cart: List[Dict[str, Any]]) -> List[str]:
    """Splits English/Hindi/Hinglish text or voice transcript into items and matches against live Neon catalog."""
    raw_items: List[Dict[str, Any]] = []
    for chunk in re.split(r"[\n,;]+|\s+and\s+|\s+aur\s+|\s+और\s+", text, flags=re.I):
        c = chunk.strip()
        if not c:
            continue
        qty, clean_name = _extract_qty_and_query(c)
        if clean_name:
            raw_items.append({"raw_text": clean_name, "qty": qty, "unit": "unit"})

    if not raw_items:
        return ["⚠️ Could not find any grocery items in that message. Try: <i>1 kg atta, 0.5 litre milk</i>"]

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
        name = m.get("name") or m.get("catalog_name")
        if not name or name not in in_stock_map:
            notes.append(f"⚠️ Could not find '{m.get('raw_text', '')}' in store inventory.")
            continue
        cat_obj = in_stock_map[name]
        req_qty = max(0.05, float(m.get("qty") or 1.0))
        if float(cat_obj.stock_qty) <= 0:
            notes.append(f"❌ <b>{cat_obj.name}</b> is currently out of stock.")
            continue
        existing = next((x for x in cart if x["name"] == cat_obj.name), None)
        if existing:
            existing["qty"] = round(float(existing["qty"]) + req_qty, 3)
        else:
            cart.append({
                "name": cat_obj.name,
                "qty": req_qty,
                "unit": cat_obj.unit,
                "price": float(cat_obj.unit_price),
            })
        notes.append(f"✅ Added {req_qty:g} {cat_obj.unit} <b>{cat_obj.name}</b>")
    return notes


async def _find_customer_by_chat(session, chat_id: str) -> Optional[Customer]:
    return (
        await session.execute(select(Customer).where(Customer.telegram_id == chat_id))
    ).scalar_one_or_none()


async def _send_main_menu(chat_id: str, cust: Customer, session) -> None:
    bal = float(await calculate_customer_balance(session, cust.id))
    text = (
        f"🏪 <b>Welcome back, {cust.name}! (Dukaan Saathi)</b>\n"
        f"📒 <b>Khata Balance:</b> ₹{bal:.0f} / ₹{float(cust.credit_limit):.0f}\n\n"
        f"What would you like to do today?"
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
            await send_telegram_message(chat_id, "👋 Welcome to <b>Dukaan Saathi</b>! Before we start, please enter your <b>full name</b>:")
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
                "🛒 <b>Order Kirana Items:</b>\n"
                "Send all your items in <b>one text list</b>, message by message, or record a 🎙️ <b>voice note</b>.\n"
                "<i>Example: '1 kg atta, 0.5 litre milk, 1 litre fortune mustard oil'</i>"
                + cart_preview,
                _cart_keyboard() if st["cart"] else None,
            )
            return

        if data == "tg_clear_cart":
            st["cart"] = []
            st["mode"] = "ordering"
            await send_telegram_message(chat_id, "🗑️ Cart cleared! Send your new item list or voice note whenever ready.")
            return

        if data == "tg_finalize":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ Your cart is empty. Send items first to place an order.")
                return
            st["mode"] = "idle"
            await send_telegram_message(
                chat_id,
                f"✅ <b>Your order is ready! You can collect it from the store.</b>\n\n"
                f"{_format_cart_lines(st['cart'])}\n\n"
                f"💳 <b>How would you like to pay?</b>",
                _payment_keyboard(),
            )
            return

        if data == "tg_pay_cash":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ Your cart is empty.", _main_menu_keyboard())
                return
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="cash",
                raw_transcript="",
                language="en",
            )
            if not ok:
                await send_telegram_message(chat_id, f"❌ Could not place order: {info.get('error', 'error')}")
                return
            st["cart"] = []
            await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "paid"})
            await send_telegram_message(
                chat_id,
                f"💵 <b>Okay bhaiya, please pay ₹{info['total']:.0f} cash at the counter when you come to collect your items!</b> 🙏\n"
                f"🧾 Order #{info['order_id']} is confirmed.",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_pay_khata":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ Your cart is empty.", _main_menu_keyboard())
                return
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="udhaar",
                raw_transcript="",
                language="en",
            )
            if not ok:
                avail = info.get("available_credit", 0)
                await send_telegram_message(
                    chat_id,
                    f"⚠️ Khata credit limit exceeded (only ₹{avail:.0f} available). Please choose <b>UPI</b> or <b>Cash</b>.",
                    _payment_keyboard(),
                )
                return
            st["cart"] = []
            await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "on_credit"})
            await send_telegram_message(
                chat_id,
                f"📒 <b>₹{info['total']:.0f} has been added to your Khata!</b>\n"
                f"🧾 Order #{info['order_id']} | New Khata Balance: <b>₹{info['new_balance']:.0f}</b>\n"
                f"Your order is ready — drop by the store to collect it! 🙏",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_pay_upi":
            if not st["cart"]:
                await send_telegram_message(chat_id, "⚠️ Your cart is empty.", _main_menu_keyboard())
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
                f"📱 <b>UPI / Razorpay Payment (₹{total:.0f})</b>\n\n"
                f"🔗 <a href='{link_url}'>Click here to pay ₹{total:.0f} (Razorpay Test Mode)</a>\n\n"
                f"Once paid, tap the confirm button below:",
                {
                    "inline_keyboard": [
                        [{"text": "✅ Payment Done (Confirm UPI)", "callback_data": "tg_confirm_upi"}],
                        [{"text": "💵 Switch to Cash", "callback_data": "tg_pay_cash"}],
                    ]
                },
            )
            return

        if data == "tg_confirm_upi":
            if not st["cart"]:
                await send_telegram_message(chat_id, "✅ Your order is already confirmed.", _main_menu_keyboard())
                return
            ref = (st.get("pending_upi_link") or {}).get("link_id")
            ok, info = await settle_voice_order(
                session=session,
                customer_id=cust.id,
                cart_items=st["cart"],
                payment_method="razorpay_upi",
                raw_transcript="",
                language="en",
                reference_id=ref,
            )
            st["cart"] = []
            st["pending_upi_link"] = None
            if ok:
                await event_manager.broadcast("order_created", {"order_id": info["order_id"], "status": "paid"})
                await send_telegram_message(
                    chat_id,
                    f"✅ <b>₹{info['total']:.0f} UPI payment received!</b>\n"
                    f"🧾 Order #{info['order_id']} is confirmed — drop by the store to collect your items! 🙏",
                    _main_menu_keyboard(),
                )
            return

        if data == "menu_khata":
            st["mode"] = "idle"
            bal = float(await calculate_customer_balance(session, cust.id))
            if bal <= 0:
                await send_telegram_message(
                    chat_id,
                    f"🎉 <b>{cust.name}, your Khata is completely clear (₹0 due)!</b>",
                    _main_menu_keyboard(),
                )
                return
            await send_telegram_message(
                chat_id,
                f"📒 <b>Current Khata Balance: ₹{bal:.0f}</b>\n\nHow much and how would you like to pay?",
                {
                    "inline_keyboard": [
                        [{"text": f"⚡ Pay Full ₹{bal:.0f} via UPI", "callback_data": "tg_khata_upi_full"}],
                        [{"text": "✏️ Pay Custom Partial Amount", "callback_data": "tg_khata_upi_custom"}],
                        [{"text": "💵 Pay Cash at Store Counter", "callback_data": "tg_khata_cash"}],
                        [{"text": "🏠 Menu", "callback_data": "menu_home"}],
                    ]
                },
            )
            return

        if data == "tg_khata_cash":
            bal = float(await calculate_customer_balance(session, cust.id))
            await send_telegram_message(
                chat_id,
                f"💵 Okay bhaiya, please pay ₹{bal:.0f} cash at the store counter whenever you visit! 🙏",
                _main_menu_keyboard(),
            )
            return

        if data == "tg_khata_upi_custom":
            st["mode"] = "ask_khata_amount"
            await send_telegram_message(chat_id, "✏️ Please type the amount you'd like to pay now (e.g. <code>200</code>):")
            return

        if data == "tg_khata_upi_full":
            bal = float(await calculate_customer_balance(session, cust.id))
            if bal <= 0:
                await send_telegram_message(chat_id, "🎉 Your Khata is already ₹0!", _main_menu_keyboard())
                return
            await _send_khata_upi_link(chat_id, cust, bal, st)
            return

        if data == "tg_confirm_khata_upi":
            pending = st.get("pending_khata_pay")
            if not pending:
                await send_telegram_message(chat_id, "✅ Payment already recorded.", _main_menu_keyboard())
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
                f"✅ <b>Thank you, {cust.name}! ₹{pay_amt:.0f} credited to your Khata.</b>\n"
                f"📒 Remaining Balance: <b>₹{new_bal:.0f}</b> 🙏",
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
        f"💳 <b>Khata Repayment — ₹{amount:.0f} (Razorpay Test Mode)</b>\n\n"
        f"🔗 <a href='{link_url}'>Click here to pay ₹{amount:.0f}</a>\n\n"
        f"Once paid, tap Confirm below:",
        {
            "inline_keyboard": [
                [{"text": "✅ Payment Done (Confirm)", "callback_data": "tg_confirm_khata_upi"}],
                [{"text": "🏠 Menu", "callback_data": "menu_home"}],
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
                    msg_id = int(msg.get("message_id", 0))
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
                                    "🏪 <b>Welcome to Dukaan Saathi!</b>\n\n"
                                    "To get started, please type your <b>full name</b>:",
                                )
                            continue

                        # New-user onboarding: Step 1 (Name)
                        if not cust and st["mode"] in ("idle", "ask_name"):
                            if st["mode"] == "idle":
                                st["mode"] = "ask_name"
                                await send_telegram_message(
                                    chat_id,
                                    "🏪 <b>Welcome to Dukaan Saathi!</b> Please enter your <b>full name</b> first:",
                                )
                                continue
                            clean_name = " ".join(text_input.split())
                            if len(clean_name) < 2 or clean_name.isdigit():
                                await send_telegram_message(chat_id, "⚠️ Please enter a valid name:")
                                continue
                            st["pending_name"] = clean_name.title()
                            st["mode"] = "ask_phone"
                            await send_telegram_message(
                                chat_id,
                                f"Thanks <b>{st['pending_name']}</b>! Now please send your <b>10-digit phone number</b> (or tap the button below):",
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
                                await send_telegram_message(chat_id, "⚠️ Please enter a valid 10-digit phone number (e.g. <code>9876541234</code>):")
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
                                    preferred_language="en",
                                    credit_limit=Decimal("2000.00"),
                                )
                                session.add(cust)
                                await session.commit()
                                await session.refresh(cust)
                            st["mode"] = "idle"
                            await send_telegram_message(
                                chat_id,
                                f"✅ <b>Account linked for {cust.name}!</b>",
                                {"remove_keyboard": True},
                            )
                            await _send_main_menu(chat_id, cust, session)
                            continue

                        # Custom partial Khata repayment amount
                        if cust and st["mode"] == "ask_khata_amount" and text_input:
                            nums = re.findall(r"\d+(?:\.\d+)?", text_input)
                            bal = float(await calculate_customer_balance(session, cust.id))
                            if not nums:
                                await send_telegram_message(chat_id, "⚠️ Please enter a valid number (e.g. <code>200</code>):")
                                continue
                            amt = float(nums[0])
                            if amt <= 0 or amt > bal:
                                await send_telegram_message(
                                    chat_id,
                                    f"⚠️ Please enter an amount between ₹1 and ₹{bal:.0f}:",
                                )
                                continue
                            st["mode"] = "idle"
                            await _send_khata_upi_link(chat_id, cust, amt, st)
                            continue

                        # Friendly conversational messages (thanks / greetings) -> emoji reaction + warm reply
                        lower_txt = re.sub(r"[^\w\s]", "", text_input.lower()).strip()
                        if cust and lower_txt and not voice:
                            if any(w in lower_txt for w in ("thank", "thanks", "thx", "shukriya", "dhanyavaad", "dhanyawad", "ty")):
                                await _react_to_message(client, chat_id, msg_id, "❤️")
                                await send_telegram_message(
                                    chat_id,
                                    f"You're welcome, <b>{cust.name}</b>! Let me know anytime you need groceries or Khata updates. 🙏",
                                    _main_menu_keyboard(),
                                )
                                continue
                            if lower_txt in ("hi", "hello", "hey", "hii", "hiii", "namaste", "namaskar", "good morning", "good evening"):
                                await _react_to_message(client, chat_id, msg_id, "🤝")
                                await _send_main_menu(chat_id, cust, session)
                                continue

                        # Ordering via text list OR voice note (works in ordering mode OR anytime user sends items directly)
                        transcript = ""
                        if voice:
                            await _react_to_message(client, chat_id, msg_id, "👀")
                            file_id = voice["file_id"]
                            f_resp = await client.get(f"{TELEGRAM_API_BASE}/getFile?file_id={file_id}")
                            if f_resp.status_code == 200:
                                file_path = f_resp.json().get("result", {}).get("file_path")
                                if file_path:
                                    a_resp = await client.get(
                                        f"https://api.telegram.org/file/bot{settings.TELEGRAM_BOT_TOKEN}/{file_path}"
                                    )
                                    if a_resp.status_code == 200:
                                        transcript = await asyncio.to_thread(transcribe_audio_bytes, a_resp.content)
                            if not transcript:
                                await send_telegram_message(
                                    chat_id,
                                    "⚠️ Couldn't hear that clearly. Please try recording again or type your items.",
                                )
                                continue
                        elif text_input:
                            await _react_to_message(client, chat_id, msg_id, "👍")
                            transcript = text_input
                        else:
                            continue

                        st["mode"] = "ordering"
                        notes = await _parse_items_to_cart(session, transcript, st["cart"])
                        summary = "\n".join(notes)
                        await send_telegram_message(
                            chat_id,
                            f"{summary}\n\n📦 <b>Your Cart:</b>\n{_format_cart_lines(st['cart'])}\n\n"
                            f"Send more items or tap <b>Ready & Choose Payment</b> below:",
                            _cart_keyboard(),
                        )

            except Exception as e:
                print(f"Telegram polling error: {e}", flush=True)
                await asyncio.sleep(2)
