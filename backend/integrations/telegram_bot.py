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
import json
import re
import time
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
from backend.api.routes_conversational import _get_nim_clients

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
            "history": [],  # recent user/assistant turns so follow-ups ("mustard oil", "make it 2") work naturally
            "pending_upi_link": None,
            "pending_khata_pay": None,
            "last_cb": ("", 0.0),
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


def _ogg_to_wav_bytes(audio_bytes: bytes) -> bytes:
    seg = AudioSegment.from_file(io.BytesIO(audio_bytes)).set_frame_rate(16000).set_channels(1)
    wav_fp = io.BytesIO()
    seg.export(wav_fp, format="wav")
    return wav_fp.getvalue()


def transcribe_audio_bytes(audio_bytes: bytes) -> str:
    """Converts Telegram voice note (OGG/OPUS) to WAV and transcribes via Google SR fallback."""
    try:
        wav_bytes = _ogg_to_wav_bytes(audio_bytes)
        r = sr.Recognizer()
        with sr.AudioFile(io.BytesIO(wav_bytes)) as source:
            audio_data = r.record(source)
        try:
            return r.recognize_google(audio_data, language="en-IN")
        except sr.UnknownValueError:
            return r.recognize_google(audio_data, language="hi-IN")
    except Exception as e:
        print(f"Transcription error: {e}")
        return ""


async def _transcribe_telegram_voice(audio_bytes: bytes) -> str:
    """Uses Sarvam Saaras v3 (codemix) when USE_SARVAM=true, falling back to Google SR."""
    api_key = (settings.SARVAM_API_KEY or "").strip()
    if settings.USE_SARVAM and api_key:
        try:
            from backend.voice.tts_engine import get_sarvam_client
            wav_bytes = await asyncio.to_thread(_ogg_to_wav_bytes, audio_bytes)
            client = get_sarvam_client()
            resp = await client.post(
                "https://api.sarvam.ai/speech-to-text",
                headers={"api-subscription-key": api_key},
                files={"file": ("voice.wav", wav_bytes, "audio/wav")},
                data={"model": "saaras:v3", "language_code": "unknown", "mode": "codemix"},
                timeout=10.0,
            )
            if resp.status_code == 200:
                tx = (resp.json().get("transcript") or "").strip()
                if tx:
                    return tx
        except Exception as e:
            print(f"Telegram Sarvam STT fallback: {e}", flush=True)
    return await asyncio.to_thread(transcribe_audio_bytes, audio_bytes)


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


async def _llm_understand_telegram_order(
    session,
    user_text: str,
    st: Dict[str, Any],
    customer_name: str = "Customer",
    khata_balance: float = 0.0,
) -> tuple[str, bool, bool]:
    """
    Uses NVIDIA NIM (Nemotron) with live Neon inventory + prices + Khata balance + chat history
    to handle ANY natural Kirana conversation (orders, questions, prices, stock, small talk, off-topic).
    Returns (reply_text, ready_to_pay, cart_changed).
    """
    cat_rows = (await session.execute(select(CatalogItem))).scalars().all()
    in_stock = [c for c in cat_rows if float(c.stock_qty) > 0]
    out_stock = [c for c in cat_rows if float(c.stock_qty) <= 0]
    by_name_lower = {c.name.lower(): c for c in in_stock}

    inv_list = ", ".join(f"{c.name} (₹{float(c.unit_price):.0f}/{c.unit})" for c in in_stock)
    oos_list = ", ".join(c.name for c in out_stock) or "none"
    cart: List[Dict[str, Any]] = st["cart"]
    cart_str = (
        ", ".join(f"{i['name']} ({float(i['qty']):g} {i['unit']})" for i in cart)
        if cart
        else "empty"
    )

    system_prompt = (
        f"You are Raju, Dukaan Saathi's warm, smart neighborhood kirana shopkeeper on Telegram talking to {customer_name}. "
        f"Their current Khata due balance is ₹{khata_balance:.0f}.\n"
        "Customers may send natural voice transcripts or text in English, Hindi, or Hinglish — orders, price/stock questions, "
        "cooking/recipe help, Khata balance questions, small talk, or even off-topic jokes.\n"
        f"IN-STOCK INVENTORY (exact names, prices & units): {inv_list}\n"
        f"OUT OF STOCK: {oos_list}\n"
        f"CURRENT CART: {cart_str}\n\n"
        "Return STRICT JSON ONLY (no markdown, no extra text):\n"
        '{"reply": "1-2 short warm English sentences", "add": [{"name": "EXACT_IN_STOCK_NAME", "qty": 1.0}], '
        '"set_qty": [{"name": "EXACT_IN_STOCK_NAME", "qty": 2.0}], "remove": ["EXACT_IN_STOCK_NAME"], "ready_to_pay": false}\n'
        "Rules:\n"
        "1. Understand natural speech & Indian food names (doodh=Amul Taaza Toned Milk (1 Litre), aata=Aashirvaad Shudh Chakki Atta, "
        "chini=Madhur Pure Sugar, sarson tel/mustard oil=Fortune Kachi Ghani Mustard Oil, "
        "50g=0.05, 100g/sau gram=0.1, 200g=0.2, 250g/paav/dhaiso=0.25, 500g/500ml/aadha/half=0.5, "
        "750g/pauna/paune/पौना/पौने=0.75, sawa/सवा=1.25, dedh=1.5, dhai=2.5, sadhe N=N+0.5).\n"
        "2. If ONLY ONE in-stock item matches an order request, add it immediately in 'add'.\n"
        "3. If AMBIGUOUS (e.g. 'tel' when 3 oils exist, or missing quantity for loose items), do NOT guess — leave 'add' empty and ask ONE short clarifying question.\n"
        "4. If OUT OF STOCK, leave 'add' empty, say it's out of stock, and suggest ONE in-stock alternative.\n"
        "5. If the customer asks a question (price, stock, Khata balance, cooking ideas, small talk, or non-grocery joke like iPhone), answer warmly and accurately from the inventory/balance above with empty 'add'. Never invent prices or items.\n"
        "6. If the user says they are done / checkout / bill / pay now, set ready_to_pay=true.\n"
        "7. Always reply in clean, friendly, concise English."
    )

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for h in st.get("history", [])[-6:]:
        messages.append(h)
    messages.append({"role": "user", "content": user_text})

    parsed: Optional[Dict[str, Any]] = None
    clients = _get_nim_clients()
    for model_id in (settings.NVIDIA_MODEL, "nvidia/nemotron-3-ultra-550b-a55b"):
        for client in clients:
            try:
                resp = await client.chat.completions.create(
                    model=model_id,
                    messages=messages,
                    temperature=0.15,
                    max_tokens=400,
                    timeout=12.0,
                    response_format={"type": "json_object"},
                    extra_body={"chat_template_kwargs": {"enable_thinking": False}},
                )
                raw = (resp.choices[0].message.content or "").strip()
                m = re.search(r"\{[\s\S]*\}", raw)
                if m:
                    parsed = json.loads(m.group(0))
                    break
                print(f"Telegram NIM non-JSON ({model_id}): {raw[:120]}", flush=True)
            except Exception as e:
                print(f"Telegram NIM parse fallback ({model_id}): {e}", flush=True)
        if parsed:
            break

    if not parsed:
        return "Sorry, I didn't catch that clearly — could you say which item and quantity you'd like?", False, False

    before_snapshot = json.dumps(cart, sort_keys=True)

    def _resolve_item(raw_name: str) -> Optional[CatalogItem]:
        q = (raw_name or "").strip().lower()
        if not q:
            return None
        if q in by_name_lower:
            return by_name_lower[q]
        return next((c for c in in_stock if q in c.name.lower() or c.name.lower() in q), None)

    for entry in parsed.get("add") or []:
        cat_obj = _resolve_item(str(entry.get("name", "")))
        if not cat_obj:
            continue
        req_qty = max(0.05, float(entry.get("qty") or 1.0))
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

    for entry in parsed.get("set_qty") or []:
        cat_obj = _resolve_item(str(entry.get("name", "")))
        if not cat_obj:
            continue
        new_qty = float(entry.get("qty") or 0.0)
        existing = next((x for x in cart if x["name"] == cat_obj.name), None)
        if new_qty <= 0:
            if existing:
                cart.remove(existing)
        elif existing:
            existing["qty"] = round(new_qty, 3)
        else:
            cart.append({
                "name": cat_obj.name,
                "qty": round(new_qty, 3),
                "unit": cat_obj.unit,
                "price": float(cat_obj.unit_price),
            })

    for rem_name in parsed.get("remove") or []:
        cat_obj = _resolve_item(str(rem_name))
        target = cat_obj.name.lower() if cat_obj else str(rem_name).strip().lower()
        cart[:] = [x for x in cart if x["name"].lower() != target]

    reply = str(parsed.get("reply") or "").strip() or "Got it! Anything else you'd like to add?"
    st.setdefault("history", []).extend([
        {"role": "user", "content": user_text},
        {"role": "assistant", "content": reply},
    ])
    st["history"] = st["history"][-6:]
    cart_changed = json.dumps(cart, sort_keys=True) != before_snapshot
    return reply, bool(parsed.get("ready_to_pay")), cart_changed


async def _find_customer_by_chat(session, chat_id: str) -> Optional[Customer]:
    return (
        await session.execute(select(Customer).where(Customer.telegram_id == chat_id))
    ).scalar_one_or_none()


async def _send_main_menu(chat_id: str, cust: Customer, session, auto_send_qr: bool = False) -> None:
    bal = float(await calculate_customer_balance(session, cust.id))
    text = (
        f"🏪 <b>Welcome back, {cust.name}! (Dukaan Saathi)</b>\n"
        f"📒 <b>Khata Balance:</b> ₹{bal:.0f} / ₹{float(cust.credit_limit):.0f}\n\n"
        f"What would you like to do today?"
    )
    await send_telegram_message(chat_id, text, _main_menu_keyboard())
    if auto_send_qr and bal > 0:
        await send_khata_payment_reminder(session, cust)


async def _handle_callback(client: httpx.AsyncClient, cb: Dict[str, Any]) -> None:
    cb_id = cb["id"]
    await _answer_callback(client, cb_id)
    chat_id = str(cb["message"]["chat"]["id"])
    data = cb.get("data", "")
    st = _get_session(chat_id)

    # Debounce accidental rapid double-taps on the same button (1.5s)
    last_data, last_ts = st.get("last_cb", ("", 0.0))
    now = time.monotonic()
    if data == last_data and (now - last_ts) < 1.5:
        return
    st["last_cb"] = (data, now)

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
                f"🧾 <b>Order #{info['order_id']}</b> — show this ID at the counter to collect your order.",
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
                f"🧾 <b>Order #{info['order_id']}</b> | New Khata Balance: <b>₹{info['new_balance']:.0f}</b>\n"
                f"Show this Order ID at the store to collect your items! 🙏",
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
                    f"🧾 <b>Order #{info['order_id']}</b> — show this ID at the store to collect your items! 🙏",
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


async def send_khata_payment_reminder(
    customer: Customer,
    balance: float,
    custom_note: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Sends a live Telegram Khata payment reminder with a Razorpay Test Mode UPI link + Confirm/Partial buttons.
    Returns {sent, payment_url, balance, reason}.
    """
    bal = round(float(balance), 2)
    if bal <= 0:
        return {"sent": False, "balance": 0.0, "payment_url": None, "reason": "No balance due"}

    rzp = await create_live_razorpay_qr(
        amount_inr=bal,
        customer_name=customer.name,
        customer_phone=customer.phone or "+919876543210",
        description=f"Dukaan Saathi Monthly Khata Due ({customer.name})",
    )
    link_url = rzp.get("short_url") or "https://rzp.io/i/test"
    tid = (customer.telegram_id or "").strip()
    is_real_tg = tid.lstrip("-").isdigit()
    if not is_real_tg:
        return {
            "sent": False,
            "balance": bal,
            "payment_url": link_url,
            "reason": "Customer has not started @DukaanSaathi_Bot on Telegram yet",
        }

    st = _get_session(tid)
    st["pending_khata_pay"] = {"amount": bal, "link_id": rzp.get("link_id")}
    header = custom_note or (
        f"Hello <b>{customer.name}</b>, this is a friendly reminder from <b>Dukaan Saathi</b> "
        f"to clear your pending Khata balance."
    )
    msg_text = (
        f"🔔 <b>Khata Payment Reminder — ₹{bal:.0f}</b>\n\n"
        f"{header}\n\n"
        f"💳 <b>Amount Due:</b> ₹{bal:.0f}\n"
        f"🔗 <a href='{link_url}'>Click here to pay ₹{bal:.0f} via UPI / Razorpay</a>\n\n"
        f"Once paid, tap <b>Payment Done</b> below (or pay a partial amount):"
    )
    res = await send_telegram_message(
        tid,
        msg_text,
        {
            "inline_keyboard": [
                [{"text": f"✅ Payment Done — ₹{bal:.0f} (Confirm)", "callback_data": "tg_confirm_khata_upi"}],
                [{"text": "✏️ Pay Partial Amount", "callback_data": "tg_khata_upi_custom"}],
                [{"text": "💵 Will Pay Cash at Store", "callback_data": "tg_khata_cash"}],
            ]
        },
    )
    return {
        "sent": bool(res.get("ok")),
        "balance": bal,
        "payment_url": link_url,
        "reason": None if res.get("ok") else str(res.get("error") or "Telegram send failed"),
    }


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
                    offset = max(offset, int(update["update_id"]) + 1)
                    try:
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
                                    await _send_main_menu(chat_id, cust, session, auto_send_qr=text_input.startswith("/start"))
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
                                await _send_main_menu(chat_id, cust, session, auto_send_qr=bool(existing))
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
                                    await _send_main_menu(chat_id, cust, session, auto_send_qr=True)
                                    continue

                            # Ordering via natural text OR voice note -> NVIDIA NIM understands intent & asks clarifying questions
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
                                            transcript = await _transcribe_telegram_voice(a_resp.content)
                                if not transcript:
                                    await send_telegram_message(
                                        chat_id,
                                        "⚠️ Couldn't hear that clearly. Please try recording again or type your items.",
                                    )
                                    continue
                            elif text_input:
                                transcript = text_input
                            else:
                                continue

                            st["mode"] = "ordering"
                            bal_now = float(await calculate_customer_balance(session, cust.id))
                            reply, ready_to_pay, cart_changed = await _llm_understand_telegram_order(
                                session,
                                transcript,
                                st,
                                customer_name=cust.name,
                                khata_balance=bal_now,
                            )
                            # Only react with 👍 when items were actually added/updated in the cart (never on random chat/questions)
                            if cart_changed and not voice:
                                await _react_to_message(client, chat_id, msg_id, "👍")

                            if ready_to_pay and st["cart"]:
                                st["mode"] = "idle"
                                await send_telegram_message(
                                    chat_id,
                                    f"✅ <b>Your order is ready! You can collect it from the store.</b>\n\n"
                                    f"{_format_cart_lines(st['cart'])}\n\n"
                                    f"💳 <b>How would you like to pay?</b>",
                                    _payment_keyboard(),
                                )
                            elif st["cart"]:
                                await send_telegram_message(
                                    chat_id,
                                    f"{reply}\n\n📦 <b>Your Cart:</b>\n{_format_cart_lines(st['cart'])}",
                                    _cart_keyboard(),
                                )
                            else:
                                await send_telegram_message(chat_id, reply)
                    except Exception as inner_err:
                        print(f"Telegram update #{update.get('update_id')} error: {inner_err}", flush=True)

            except Exception as e:
                print(f"Telegram polling error: {e}", flush=True)
                await asyncio.sleep(2)
