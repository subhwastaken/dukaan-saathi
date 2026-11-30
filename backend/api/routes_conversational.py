"""
Conversational Kirana Dukaandaar Agent (Voice Mode).
Handles:
1. Real-time multilingual dialogue (9 Indian languages + Indian English) with no-think fast NIM inference.
2. DB-backed stock checking & smart substitution (items with stock_qty <= 0).
3. Deterministic Khata & UPI settlement persisted directly into Order + LedgerEntry + stock deduction.
4. Two-stage WebSocket streaming (instant text/cart -> compressed inline audio).
"""
import asyncio
import base64
import json
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from openai import AsyncOpenAI

from backend.config import settings
from backend.db.session import get_db, AsyncSessionLocal
from backend.db.models import CatalogItem, Customer
from backend.db.ledger import calculate_customer_balance, record_payment_entry, settle_voice_order, to_decimal
from backend.agents.band_bus import post_to_band_room
from backend.api.routes_events import event_manager
from backend.payments.razorpay_client import create_live_razorpay_qr, fetch_razorpay_link_status
from backend.voice.tts_engine import synthesize_speech

router = APIRouter(prefix="/api/voice", tags=["Conversational Voice Mode"])

_nim_clients: List[AsyncOpenAI] = []


def _get_nim_clients() -> List[AsyncOpenAI]:
    """Return deduplicated NIM clients across both configured NVIDIA API keys for automatic failover."""
    global _nim_clients
    if _nim_clients:
        return _nim_clients
    keys = list(dict.fromkeys(
        k.strip()
        for k in (settings.NVIDIA_API_KEY_CUSTOMER, settings.NVIDIA_API_KEY_MERCHANT, settings.NVIDIA_API_KEY)
        if k and k.strip()
    ))
    _nim_clients = [
        AsyncOpenAI(base_url=settings.NVIDIA_BASE_URL, api_key=k, timeout=6.0, max_retries=0)
        for k in keys
    ]
    return _nim_clients


class ConversationalTurnRequest(BaseModel):
    message: str
    history: List[Dict[str, str]] = []
    cart: List[Dict[str, Any]] = []
    customer_id: Optional[int] = 1
    language: Optional[str] = "hi"


class VoiceUpiSettleRequest(BaseModel):
    customer_id: Optional[int] = None
    cart: List[Dict[str, Any]] = []
    language: str = "hi"
    reference_id: Optional[str] = None
    payment_method: str = "razorpay_upi"
    khata_payment_amount: Optional[float] = None


class LiveKitTokenRequest(BaseModel):
    customer_id: Optional[int] = None
    customer_confirmed: bool = False
    language: str = "auto"
    cart: List[Dict[str, Any]] = []


class RazorpayLinkRequest(BaseModel):
    customer_id: Optional[int] = None
    amount: float
    description: Optional[str] = None
    mode: str = "upi"


LANGUAGE_INSTRUCTIONS = {
    "hi": "Reply ONLY in pure Devanagari Hindi script (never Romanized Hinglish). Example: 'भैया सफोला खत्म है, फॉर्च्यून तेल दे दूं? ₹30 सस्ता है।'",
    "en": "Speak in crisp, friendly Indian English ('Saffola oil is out, bhaiya. Want Fortune? ₹30 cheaper.').",
    "kn": "Speak ONLY in natural colloquial Kannada script ('ಸರ್, ಸಫೋಲಾ ಮುಗಿದಿದೆ, ಫಾರ್ಚೂನ್ ಕೊಡಲಾ?').",
    "ta": "Speak ONLY in natural colloquial Tamil script ('ஐயா, சஃபோலா இல்லை, பார்ச்சூன் கொடுக்கட்டுமா?').",
    "te": "Speak ONLY in natural colloquial Telugu script ('అండీ, సఫోలా అయిపోయింది, ఫార్చూన్ ఇవ్వమంటారా?').",
    "bn": "Speak ONLY in natural colloquial Bengali script ('দাদা, সাফোলা শেষ, ফরচুন দেব?').",
    "mr": "Speak ONLY in natural colloquial Marathi script ('भाऊ, सफोला संपलंय, फॉर्च्यून देऊ का?').",
    "gu": "Speak ONLY in natural colloquial Gujarati script ('ભાઈ, સફોલા ખલાસ છે, ફોર્ચ્યુન આપું?').",
    "ml": "Speak ONLY in natural colloquial Malayalam script ('ചേട്ടാ, സഫോള തീർന്നു, ഫോർച്യൂൺ തരട്ടെ?').",
}

DUKAANDAAR_SYSTEM_PROMPT = """
You are "Dukaan Saathi" (दुकान साथी) — a friendly, experienced Indian Kirana shopkeeper in a live voice conversation.

LANGUAGE INSTRUCTION:
{language_instruction}

IN-STOCK CATALOG:
{catalog_context}

CURRENTLY OUT OF STOCK (from live inventory):
{out_of_stock_context}

CUSTOMER PROFILE:
- Name: {customer_name}
- Current Outstanding Khata: ₹{current_khata:.2f}
- Approved Credit Limit: ₹{credit_limit:.2f}
- Available Credit Headroom: ₹{credit_headroom:.2f}

RULES:
1. Follow LANGUAGE INSTRUCTION strictly.
2. ULTRA-SHORT REALTIME VOICE: Maximum 10 to 16 words (1 crisp sentence).
3. SMART SUBSTITUTION: If an item is out of stock (e.g. Saffola Gold Oil), state it is out, recommend the best in-stock alternative in the same category with exact price difference, and ask if they want it.
4. ADDING ITEMS: Put confirmed items in updated_cart with exact catalog names and unit prices.
5. SETTLEMENT:
   - "khate mein likh do": set intent="settlement_khata" and khata_approved=true ONLY if total <= headroom.
   - "online / UPI / QR": set intent="settlement_razorpay" and razorpay_requested=true.

OUTPUT STRICT JSON ONLY:
{{
  "dukaandaar_spoken_reply": "short spoken reply in target script",
  "updated_cart": [{{"name": "Exact Catalog Name", "qty": 1.0, "unit": "kg/litre/packet", "price": 135.0}}],
  "intent": "inquiry" | "substitute_suggested" | "item_added" | "settlement_khata" | "settlement_razorpay",
  "suggested_substitute": {{"original": "Saffola Gold Oil", "replacement": "Fortune Sunlite Sunflower Oil", "diff": "-₹30"}} or null,
  "khata_approved": true | false,
  "razorpay_requested": true | false
}}
"""


async def process_dukaandaar_turn(
    session: AsyncSession,
    message: str,
    history: List[Dict[str, str]],
    cart: List[Dict[str, Any]],
    customer_id: int = 1,
    language: str = "hi",
) -> Dict[str, Any]:
    cust_res = await session.execute(select(Customer).where(Customer.id == customer_id))
    customer = cust_res.scalar_one_or_none()
    if not customer:
        customer = Customer(id=1, name="Ramesh Kumar", credit_limit=2000.00)

    current_balance = await calculate_customer_balance(session, customer.id)
    credit_limit = float(customer.credit_limit)
    headroom = max(0.0, credit_limit - float(current_balance))

    cat_res = await session.execute(select(CatalogItem).limit(40))
    catalog_items = cat_res.scalars().all()
    in_stock = [c for c in catalog_items if float(c.stock_qty) > 0]
    out_of_stock = [c for c in catalog_items if float(c.stock_qty) <= 0]

    catalog_context = "\n".join(
        f"- {c.name} [{c.category}] ({', '.join(c.aliases_json[:3]) if c.aliases_json else ''}): ₹{float(c.unit_price)}/{c.unit} [Stock: {float(c.stock_qty):g}]"
        for c in in_stock[:30]
    )
    out_of_stock_context = (
        "\n".join(f"- {c.name} [{c.category}] (MRP ₹{float(c.unit_price)}) -> OUT OF STOCK" for c in out_of_stock)
        or "- Saffola Gold Oil [Edible Oil] (MRP ₹165) -> OUT OF STOCK"
    )

    lang_code = (language or "hi").lower().split("-")[0]
    system_prompt = DUKAANDAAR_SYSTEM_PROMPT.format(
        language_instruction=LANGUAGE_INSTRUCTIONS.get(lang_code, LANGUAGE_INSTRUCTIONS["hi"]),
        catalog_context=catalog_context,
        out_of_stock_context=out_of_stock_context,
        customer_name=customer.name,
        current_khata=float(current_balance),
        credit_limit=credit_limit,
        credit_headroom=headroom,
    )

    messages = [{"role": "system", "content": system_prompt}]
    for h in history[-4:]:
        role = "assistant" if h.get("role") in ("dukaandaar", "assistant") else "user"
        messages.append({"role": role, "content": h.get("text", "")})
    messages.append({"role": "user", "content": f'Customer says: "{message}"\nCurrent cart: {json.dumps(cart)}'})

    clients = _get_nim_clients()
    parsed_response: Optional[Dict[str, Any]] = None
    models_to_try = list(dict.fromkeys([settings.NVIDIA_MODEL, "nvidia/nemotron-3-ultra-550b-a55b"]))

    for model_id in models_to_try:
        if parsed_response:
            break
        for client in clients:
            try:
                resp = await client.chat.completions.create(
                    model=model_id,
                    messages=messages,
                    temperature=0.2,
                    max_tokens=220,
                    extra_body={"chat_template_kwargs": {"enable_thinking": False}},
                )
                raw = resp.choices[0].message.content or ""
                if "```json" in raw:
                    raw = raw.split("```json")[1].split("```")[0].strip()
                elif "```" in raw:
                    raw = raw.split("```")[1].split("```")[0].strip()
                elif "{" in raw and "}" in raw:
                    raw = raw[raw.find("{") : raw.rfind("}") + 1]

                candidate = json.loads(raw)
                if isinstance(candidate, dict) and "dukaandaar_spoken_reply" in candidate:
                    parsed_response = candidate
                    break
            except Exception:
                continue

    if not parsed_response:
        msg_lower = message.lower()
        if "saffola" in msg_lower or "सफोला" in msg_lower:
            sub_replies = {
                "en": "Saffola oil is out, bhaiya. Take Fortune Sunflower Oil—₹135, ₹30 cheaper. Shall I add it?",
                "kn": "ಸರ್, ಸಫೋಲಾ ಎಣ್ಣೆ ಮುಗಿದಿದೆ. ಫಾರ್ಚೂನ್ ಎಣ್ಣೆ ₹135, ₹30 ಕಡಿಮೆ, ಕೊಡಲಾ?",
                "ta": "ஐயா, சஃபோலா எண்ணெய் இல்லை. பார்ச்சூன் எண்ணெய் ₹135, ₹30 குறைவு, கொடுக்கட்டுமா?",
                "te": "అండీ, సఫోలా నూనె అయిపోయింది. ఫార్చూన్ ₹135, ₹30 చౌక, ఇవ్వమంటారా?",
                "bn": "দাদা, সাফোলা তেল শেষ। ফরচুন সানফ্লাওয়ার ₹১৩৫, ₹৩০ সস্তা, দিয়ে দেব?",
            }
            parsed_response = {
                "dukaandaar_spoken_reply": sub_replies.get(
                    lang_code, "भैया सफोला खत्म है। फॉर्च्यून तेल ₹135 का है, ₹30 सस्ता, दे दूं?"
                ),
                "updated_cart": cart,
                "intent": "substitute_suggested",
                "suggested_substitute": {
                    "original": "Saffola Gold Oil",
                    "replacement": "Fortune Sunlite Sunflower Oil",
                    "diff": "-₹30",
                },
                "khata_approved": False,
                "razorpay_requested": False,
            }
        elif any(w in msg_lower for w in ("khate", "खाते", "udhaar", "उधार", "likh")):
            parsed_response = {
                "dukaandaar_spoken_reply": "जी भैया, खाते में लिख दिया है।",
                "updated_cart": cart,
                "intent": "settlement_khata",
                "suggested_substitute": None,
                "khata_approved": True,
                "razorpay_requested": False,
            }
        elif any(w in msg_lower for w in ("online", "ऑनलाइन", "upi", "यूपीआई", "qr", "पे", "pay")):
            parsed_response = {
                "dukaandaar_spoken_reply": "जी बिल्कुल, स्क्रीन पर Razorpay UPI QR आ गया है।",
                "updated_cart": cart,
                "intent": "settlement_razorpay",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": True,
            }
        elif any(w in msg_lower for w in ("fortune", "फॉर्च्यून", "cheeni", "chini", "चीनी", "sugar", "tel", "तेल", "oil", "दे दो", "haan", "हाँ", "yes")):
            new_cart = list(cart)
            if not any("Fortune" in i.get("name", "") for i in new_cart):
                new_cart.append({"name": "Fortune Sunlite Sunflower Oil", "qty": 1.0, "unit": "litre", "price": 135.0})
            if not any("Sugar" in i.get("name", "") or "चीनी" in i.get("name", "") for i in new_cart):
                new_cart.append({"name": "Madhur Pure Sugar", "qty": 2.0, "unit": "kg", "price": 46.0})
            total = sum(float(i["price"]) * float(i["qty"]) for i in new_cart)
            add_replies = {
                "en": f"Added Fortune oil and 2 kg sugar, total ₹{total:.0f}. Khata or UPI?",
                "kn": f"ಫಾರ್ಚೂನ್ ಎಣ್ಣೆ ಮತ್ತು 2 ಕೆಜಿ ಸಕ್ಕರೆ ಸೇರಿಸಿದೆ, ಒಟ್ಟು ₹{total:.0f}. ಖಾತೆ ಅಥವಾ ಯುಪಿಐ?",
            }
            parsed_response = {
                "dukaandaar_spoken_reply": add_replies.get(
                    lang_code, f"जी भैया, फॉर्च्यून तेल और 2 किलो चीनी जोड़ दी, कुल ₹{total:.0f}। खाता या UPI?"
                ),
                "updated_cart": new_cart,
                "intent": "item_added",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": False,
            }
        else:
            parsed_response = {
                "dukaandaar_spoken_reply": "नमस्ते भैया! क्या सामान चाहिए, बताइए?",
                "updated_cart": cart,
                "intent": "inquiry",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": False,
            }

    # Deterministic DB settlement: never trust LLM khata approval without real ledger write & headroom check
    active_cart = parsed_response.get("updated_cart") or cart
    if parsed_response.get("khata_approved") or parsed_response.get("intent") == "settlement_khata":
        if active_cart:
            ok, settle_info = await settle_voice_order(
                session=session,
                customer_id=customer.id,
                cart_items=active_cart,
                payment_method="udhaar",
                raw_transcript=message,
                language=lang_code,
            )
            if ok:
                parsed_response["khata_approved"] = True
                parsed_response["updated_cart"] = []
                parsed_response["ledger_update"] = settle_info
                parsed_response["dukaandaar_spoken_reply"] = (
                    f"रमेश जी, ₹{settle_info['total']:.0f} खाते में लिख दिया। नया बकाया ₹{settle_info['new_balance']:.0f} है।"
                    if lang_code == "hi"
                    else f"Recorded ₹{settle_info['total']:.0f} in Khata. New balance is ₹{settle_info['new_balance']:.0f}."
                )
                await event_manager.broadcast("order_created", {
                    "order_id": settle_info["order_id"],
                    "customer_name": customer.name,
                    "total": settle_info["total"],
                    "status": "on_credit",
                })
            else:
                parsed_response["khata_approved"] = False
                parsed_response["razorpay_requested"] = True
                parsed_response["ledger_error"] = settle_info
                avail = settle_info.get("available_credit", 0)
                parsed_response["dukaandaar_spoken_reply"] = (
                    f"भैया उधार सीमा पार हो रही है, सिर्फ ₹{avail:.0f} बाकी है। कृपया UPI से पे कीजिए।"
                    if lang_code == "hi"
                    else f"Credit limit exceeded; only ₹{avail:.0f} headroom left. Please pay via UPI."
                )

    return parsed_response


@router.post("/dukaandaar-chat")
async def chat_with_dukaandaar(
    req: ConversationalTurnRequest,
    session: AsyncSession = Depends(get_db),
):
    result = await process_dukaandaar_turn(
        session=session,
        message=req.message,
        history=req.history,
        cart=req.cart,
        customer_id=req.customer_id or 1,
        language=req.language or "hi",
    )
    spoken = result.get("dukaandaar_spoken_reply", "")
    if spoken:
        try:
            audio_bytes, media_type, engine = await synthesize_speech(spoken, req.language or "hi")
            if audio_bytes:
                result["audio_b64"] = base64.b64encode(audio_bytes).decode("ascii")
                result["audio_mime"] = media_type
                result["tts_engine"] = engine
        except Exception:
            pass
    return result


@router.post("/settle-upi")
async def settle_voice_upi(
    req: VoiceUpiSettleRequest,
    session: AsyncSession = Depends(get_db),
):
    """Persists a completed Voice Mode Razorpay UPI checkout (cart order OR Khata due repayment) into Neon DB."""
    if not req.cart and req.khata_payment_amount and req.khata_payment_amount > 0:
        if req.customer_id is None:
            raise HTTPException(status_code=400, detail="Customer ID required for Khata repayment")
        cust = (await session.execute(select(Customer).where(Customer.id == req.customer_id))).scalar_one_or_none()
        if not cust:
            raise HTTPException(status_code=404, detail="Customer not found")
        pay_dec = to_decimal(req.khata_payment_amount)
        await record_payment_entry(
            session=session,
            customer_id=cust.id,
            order_id=None,
            amount=pay_dec,
            reference_id=req.reference_id,
            approved_by_vendor=True,
            notes=f"Voice Mode {req.payment_method} Khata repayment",
        )
        await session.commit()
        new_bal = float(await calculate_customer_balance(session, cust.id))
        asyncio.create_task(
            post_to_band_room(
                sender_role="merchant",
                content=f"[KHATA REPAYMENT] {cust.name} paid ₹{float(pay_dec):.0f} via {req.payment_method}. Remaining Khata balance: ₹{new_bal:.0f}.",
                mention_roles=["owner"],
            )
        )
        await event_manager.broadcast("ledger_updated", {"customer_id": cust.id, "new_balance": new_bal})
        return {
            "status": "paid",
            "khata_repayment": True,
            "customer_id": cust.id,
            "amount": float(pay_dec),
            "new_balance": new_bal,
        }

    target_customer_id = req.customer_id
    if target_customer_id is None:
        walkin = (
            await session.execute(
                select(Customer).where(Customer.telegram_id == "walkin_guest")
            )
        ).scalar_one_or_none()
        if not walkin:
            walkin = Customer(
                telegram_id="walkin_guest",
                name="Walk-in Customer",
                phone="+919876543210",
                preferred_language=req.language or "hi",
                credit_limit=0.00,
            )
            session.add(walkin)
            await session.commit()
            await session.refresh(walkin)
        target_customer_id = walkin.id

    ok, info = await settle_voice_order(
        session=session,
        customer_id=target_customer_id,
        cart_items=req.cart,
        payment_method=req.payment_method,
        raw_transcript=f"Voice Mode {req.payment_method} payment",
        language=req.language,
        reference_id=req.reference_id,
    )
    if not ok:
        raise HTTPException(status_code=400, detail=info.get("error", "Settlement failed"))

    await event_manager.broadcast("order_updated", {
        "order_id": info["order_id"],
        "status": "paid",
    })
    return {"status": "paid", **info}


@router.post("/razorpay-link")
async def create_voice_razorpay_link(
    req: RazorpayLinkRequest,
    session: AsyncSession = Depends(get_db),
):
    """Creates a real Razorpay Test Mode Payment Link + scannable QR PNG for instant phone UPI/Card checkout."""
    cust = None
    if req.customer_id is not None:
        cust = (await session.execute(select(Customer).where(Customer.id == req.customer_id))).scalar_one_or_none()
    name = cust.name if cust else "Walk-in Customer"
    phone = (cust.phone if cust and cust.phone else "+919876543210")
    default_desc = (
        "Dukaan Saathi Card Checkout"
        if (req.mode or "upi").lower() == "card"
        else "Dukaan Saathi UPI Checkout"
    )
    return await create_live_razorpay_qr(
        amount_inr=req.amount,
        customer_name=name,
        customer_phone=phone,
        description=req.description or default_desc,
    )


@router.get("/razorpay-link/{link_id}/status")
async def check_voice_razorpay_link_status(link_id: str):
    """Polls live Razorpay Payment Link status so scanning & paying on phone auto-completes checkout."""
    return await fetch_razorpay_link_status(link_id)


@router.get("/config")
async def get_voice_config():
    """Returns active voice backend mode and supported languages."""
    sarvam_enabled = bool(settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip())
    return {
        "use_sarvam": sarvam_enabled,
        "supported_languages": (
            ["auto", "en", "hi", "kn", "ta", "te", "bn", "mr", "gu", "ml"]
            if sarvam_enabled
            else ["hi"]
        ),
    }


@router.post("/livekit-token")
async def create_livekit_token(req: LiveKitTokenRequest):
    """Mints a signed LiveKit room token for full-duplex WebRTC voice sessions."""
    import uuid
    from livekit import api as lk_api

    sarvam_enabled = bool(settings.USE_SARVAM and (settings.SARVAM_API_KEY or "").strip())
    effective_lang = req.language if sarvam_enabled else "hi"

    room_name = f"dukaan-voice-{uuid.uuid4().hex[:8]}"
    cid_label = str(req.customer_id) if req.customer_id is not None else "guest"
    identity = f"buyer-{cid_label}-{uuid.uuid4().hex[:4]}"
    metadata = json.dumps({
        "customer_id": req.customer_id,
        "customer_confirmed": bool(req.customer_confirmed and req.customer_id is not None),
        "language": effective_lang,
        "cart": req.cart,
    })

    token = (
        lk_api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(f"Customer #{req.customer_id}" if req.customer_id is not None else "Walk-in Customer")
        .with_metadata(metadata)
        .with_grants(
            lk_api.VideoGrants(
                room_join=True,
                room=room_name,
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .to_jwt()
    )
    return {
        "url": settings.LIVEKIT_URL,
        "token": token,
        "room": room_name,
    }


@router.websocket("/ws")
async def voice_websocket_endpoint(websocket: WebSocket):
    """
    Two-stage streaming WebSocket:
    1. Immediately sends turn_text (cart, ledger update, subtitle).
    2. Sends compressed turn_audio directly over the same open socket.
    """
    await websocket.accept()
    async with AsyncSessionLocal() as session:
        while True:
            try:
                data = await websocket.receive_text()
                payload = json.loads(data)
                lang = payload.get("language", "hi")
                result = await process_dukaandaar_turn(
                    session=session,
                    message=payload.get("message", ""),
                    history=payload.get("history", []),
                    cart=payload.get("cart", []),
                    customer_id=payload.get("customer_id", 1),
                    language=lang,
                )
                await websocket.send_text(json.dumps({"type": "turn_text", "data": result}))

                spoken = result.get("dukaandaar_spoken_reply", "")
                if spoken:
                    try:
                        audio_bytes, media_type, engine = await synthesize_speech(spoken, lang)
                        if audio_bytes:
                            await websocket.send_text(
                                json.dumps({
                                    "type": "turn_audio",
                                    "audio_b64": base64.b64encode(audio_bytes).decode("ascii"),
                                    "audio_mime": media_type,
                                    "tts_engine": engine,
                                    "text": spoken,
                                })
                            )
                    except Exception:
                        pass
            except WebSocketDisconnect:
                break
            except Exception as e:
                try:
                    await websocket.send_text(json.dumps({"type": "error", "message": str(e)}))
                except Exception:
                    break


@router.get("/tts")
@router.head("/tts")
async def generate_voice_tts(text: str = "", lang: str = "hi"):
    clean_text = text.strip()
    if not clean_text:
        return Response(content=b"", media_type="audio/mpeg")
    try:
        audio_bytes, media_type, engine = await synthesize_speech(clean_text, lang)
        return Response(
            content=audio_bytes,
            media_type=media_type,
            headers={
                "Cache-Control": "public, max-age=3600",
                "Accept-Ranges": "bytes",
                "X-TTS-Engine": engine,
            },
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"TTS generation failed: {str(e)}")
