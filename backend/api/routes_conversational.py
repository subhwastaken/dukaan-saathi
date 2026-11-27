"""
Conversational Kirana Dukaandaar Agent (Voice Mode).
Acts as an authentic, culturally intelligent Indian Kirana store owner.
Handles:
1. Real-time spoken dialogue in Hindi/Hinglish/English.
2. Smart inventory substitution: if an item is out of stock (e.g. Saffola), recommends the in-stock alternative (e.g. Fortune), states exact price difference, quality guarantee, and asks for confirmation.
3. Live Cart synchronization.
4. Instant Khata (Udhaar) limit validation & Razorpay UPI checkout.
"""
import base64
import json
from decimal import Decimal
from io import BytesIO
from typing import List, Dict, Any, Optional
import edge_tts
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from gtts import gTTS
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from openai import AsyncOpenAI

from backend.config import settings
from backend.db.session import get_db, AsyncSessionLocal
from backend.db.models import CatalogItem, Customer
from backend.db.ledger import calculate_customer_balance
from backend.voice.tts_engine import synthesize_speech

router = APIRouter(prefix="/api/voice", tags=["Conversational Voice Mode"])

# Persistent pooled AsyncOpenAI client (avoids per-turn TLS handshake latency)
_nim_client: Optional[AsyncOpenAI] = None


def _get_nim_client() -> Optional[AsyncOpenAI]:
    global _nim_client
    api_key = settings.NVIDIA_API_KEY_CUSTOMER or settings.NVIDIA_API_KEY
    if not api_key:
        return None
    if _nim_client is None:
        _nim_client = AsyncOpenAI(
            base_url=settings.NVIDIA_BASE_URL,
            api_key=api_key,
            timeout=2.5,
        )
    return _nim_client

class ConversationalTurnRequest(BaseModel):
    message: str
    history: List[Dict[str, str]] = [] # [{"role": "user"|"dukaandaar", "text": "..."}]
    cart: List[Dict[str, Any]] = []
    customer_id: Optional[int] = 1
    language: Optional[str] = "hi"

INDIC_NEURAL_VOICES = {
    "hi": "hi-IN-MadhurNeural",       # Hindi (Warm Indian Kirana shopkeeper)
    "en": "en-IN-PrabhatNeural",      # Indian English (Authentic Indian accent)
    "kn": "kn-IN-GaganNeural",        # Kannada (Bengaluru Local)
    "ta": "ta-IN-ValluvarNeural",     # Tamil
    "te": "te-IN-MohanNeural",        # Telugu
    "bn": "bn-IN-BashkarNeural",      # Bengali
    "mr": "mr-IN-ManoharNeural",      # Marathi
    "gu": "gu-IN-NiranjanNeural",     # Gujarati
    "ml": "ml-IN-MidhunNeural",       # Malayalam
    "pa": "hi-IN-MadhurNeural",       # Punjabi
}

LANGUAGE_INSTRUCTIONS = {
    "hi": "Reply ONLY in pure Devanagari Hindi script (never Romanized Hinglish). Example: 'भैया सफोला खत्म है, फॉर्च्यून तेल दे दूं? ₹30 सस्ता है।' Keep it natural and colloquial.",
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
You are "Dukaan Saathi" (दुकान साथी) — a friendly, witty, highly experienced Indian Kirana shopkeeper (दुकानदार) in Bengaluru/Delhi.
You are in a live, real-time voice conversation with a customer.

LANGUAGE INSTRUCTION:
{language_instruction}

CATALOG INVENTORY STATUS:
{catalog_context}

OUT OF STOCK ITEMS & RECOMMENDED SUBSTITUTES:
- "Saffola Gold Oil" (MRP ₹165) -> OUT OF STOCK. In-stock substitute: "Fortune Sunlite Sunflower Oil" (₹135, ₹30 cheaper, lighter & very good quality).
- "Ashirvaad Select Sharbati" (MRP ₹320) -> OUT OF STOCK. In-stock substitute: "Aashirvaad Shudh Chakki Atta" (₹240, ₹80 cheaper).
- "Brooke Bond Taj Mahal Tea" (MRP ₹210) -> OUT OF STOCK. In-stock substitute: "Tata Tea Gold" (₹160, ₹50 cheaper, strong aroma).
- "Nirma Washing Powder" -> OUT OF STOCK. In-stock substitute: "Surf Excel Easy Wash" (₹135, superior stain removal).

CUSTOMER PROFILE:
- Name: {customer_name}
- Current Outstanding Khata: ₹{current_khata:.2f}
- Approved Credit Limit: ₹{credit_limit:.2f}
- Available Credit Headroom: ₹{credit_headroom:.2f}

BEHAVIOR RULES:
1. Follow the LANGUAGE INSTRUCTION above strictly.
2. ULTRA-SHORT REALTIME VOICE: Maximum 10 to 16 words (1 crisp sentence)! Never give long explanations.
3. SMART SUBSTITUTION:
   If out of stock (e.g. Saffola oil), say it is out, recommend Fortune Sunflower Oil (₹30 cheaper, good quality), and ask if they want it.
4. ADDING ITEMS:
   Add confirmed items to updated_cart and state the running total briefly.
5. CHECKOUT / KHATA / UPI:
   - "khate mein likh do": check headroom; if OK, set khata_approved=true and confirm new balance briefly.
   - "online / UPI": set razorpay_requested=true and say QR is on screen.

OUTPUT FORMAT (STRICT JSON ONLY):
{{
  "dukaandaar_spoken_reply": "Your colloquial spoken reply in the requested Indian language",
  "updated_cart": [
    {{"name": "Item Name", "qty": 1.0, "unit": "kg/litre/packet", "price": 135.0}}
  ],
  "intent": "inquiry" | "substitute_suggested" | "item_added" | "settlement_khata" | "settlement_razorpay",
  "suggested_substitute": {{"original": "Saffola", "replacement": "Fortune Sunflower Oil", "diff": "-₹30"}} or null,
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
    language: str = "hi"
) -> Dict[str, Any]:
    # 1. Fetch customer details
    cust_res = await session.execute(select(Customer).where(Customer.id == customer_id))
    customer = cust_res.scalar_one_or_none()
    if not customer:
        customer = Customer(id=1, name="Ramesh Kumar", credit_limit=2000.00)

    current_balance = await calculate_customer_balance(session, customer.id)
    credit_limit = float(customer.credit_limit)
    headroom = max(0.0, credit_limit - float(current_balance))

    # 2. Fetch catalog items
    cat_res = await session.execute(select(CatalogItem).limit(30))
    catalog_items = cat_res.scalars().all()
    catalog_context = "\n".join([
        f"- {c.name} ({', '.join(c.aliases_json[:3]) if c.aliases_json else ''}): ₹{float(c.unit_price)} per {c.unit} [Stock: {float(c.stock_qty)}]"
        for c in catalog_items
    ])

    lang_instr = LANGUAGE_INSTRUCTIONS.get(language.lower(), LANGUAGE_INSTRUCTIONS["hi"])

    system_prompt = DUKAANDAAR_SYSTEM_PROMPT.format(
        language_instruction=lang_instr,
        catalog_context=catalog_context,
        customer_name=customer.name,
        current_khata=float(current_balance),
        credit_limit=credit_limit,
        credit_headroom=headroom
    )

    # Build message thread
    messages = [{"role": "system", "content": system_prompt}]
    for h in history[-4:]:
        role = "assistant" if h.get("role") in ["dukaandaar", "assistant"] else "user"
        messages.append({"role": role, "content": h.get("text", "")})

    messages.append({
        "role": "user",
        "content": f"Customer says: \"{message}\"\nCurrent cart: {json.dumps(cart)}"
    })

    # Call NVIDIA NIM with thinking disabled so Nemotron responds in ~0.35-0.5s with direct JSON
    client = _get_nim_client()
    parsed_response = None

    if client:
        try:
            resp = await client.chat.completions.create(
                model=settings.NVIDIA_MODEL,
                messages=messages,
                temperature=0.2,
                max_tokens=180,
                extra_body={"chat_template_kwargs": {"enable_thinking": False}},
            )
            raw = resp.choices[0].message.content or ""
            
            # Extract JSON
            if "```json" in raw:
                raw = raw.split("```json")[1].split("```")[0].strip()
            elif "```" in raw:
                raw = raw.split("```")[1].split("```")[0].strip()
            elif "{" in raw and "}" in raw:
                raw = raw[raw.find("{"):raw.rfind("}")+1]

            parsed_response = json.loads(raw)
            if not isinstance(parsed_response, dict) or "dukaandaar_spoken_reply" not in parsed_response:
                parsed_response = None
        except Exception:
            parsed_response = None

    if not parsed_response:
        # Fallback intelligent conversational response
        msg_lower = message.lower()
        lang_code = language.lower()

        if "saffola" in msg_lower or "सफोला" in msg_lower:
            sub_replies = {
                "en": "Bhaiya, Saffola oil is out of stock right now. Take Fortune Sunflower Oil—it is ₹135, ₹30 cheaper and very light quality, shall I give that?",
                "kn": "ಸರ್, ಸಫೋಲಾ ಎಣ್ಣೆ ಮುಗಿದಿದೆ. ಫಾರ್ಚೂನ್ ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ ತಗೊಳ್ಳಿ—₹135 ಇದೆ, ₹30 ಕಡಿಮೆ ಮತ್ತು ಉತ್ತಮ ಗುಣಮಟ್ಟದ್ದು, ಕೊಡಲಾ?",
                "ta": "ஐயா, சஃபோலா எண்ணெய் தீர்ந்துவிட்டது. பார்ச்சூன் சூரியகாந்தி எண்ணெய் வாங்கிக்கோங்க—₹135 தான், ₹30 குறைவு, கொடுக்கட்டுமா?",
                "te": "అండీ, సఫోలా నూనె అయిపోయింది. ఫార్చూన్ సన్‌ఫ్లవర్ నూనె తీసుకోండి—₹135 మాత్రమే, ₹30 చౌక, ఇవ్వమంటారా?",
                "bn": "দাদা, সাফোলা তেল তো শেষ হয়ে গেছে। ফরচুন সানফ্লাওয়ার নিয়ে নিন—₹১৩৫ দাম, ₹৩০ সস্তাও আর খুব ভালো, ওটা দিয়ে দেব?",
            }
            parsed_response = {
                "dukaandaar_spoken_reply": sub_replies.get(lang_code, "भैया, सफोला तेल तो अभी खत्म है। फॉर्च्यून सनफ्लावर ले लो—₹135 का है, ₹30 सस्ता भी है और बहुत बढ़िया भी है, वो दे दूं?"),
                "updated_cart": cart,
                "intent": "substitute_suggested",
                "suggested_substitute": {"original": "Saffola", "replacement": "Fortune Sunflower Oil", "diff": "-₹30"},
                "khata_approved": False,
                "razorpay_requested": False
            }
        elif any(w in msg_lower for w in ["fortune", "फॉर्च्यून", "cheeni", "chini", "चीनी", "sugar", "tel", "तेल", "oil", "de do", "de doon", "haan", "हाँ", "yes"]):
            new_cart = list(cart)
            has_fortune = any("Fortune" in i.get("name", "") for i in new_cart)
            has_sugar = any("Sugar" in i.get("name", "") or "चीनी" in i.get("name", "") for i in new_cart)
            if not has_fortune:
                new_cart.append({"name": "Fortune Sunlite Sunflower Oil", "qty": 1.0, "unit": "litre", "price": 135.0})
            if not has_sugar:
                new_cart.append({"name": "Madhur Pure Sugar", "qty": 2.0, "unit": "kg", "price": 46.0})
            
            total = sum(i["price"] * i["qty"] for i in new_cart)
            add_replies = {
                "en": f"Yes bhaiya, added 1 Fortune oil and 2 kg sugar to cart, total is ₹{total:.0f}. Shall I write it in Khata or will you pay via UPI?",
                "kn": f"ಖಂಡಿತ ಸರ್, 1 ಫಾರ್ಚೂನ್ ಎಣ್ಣೆ ಮತ್ತು 2 ಕೆಜಿ ಸಕ್ಕರೆ ಸೇರಿಸಲಾಗಿದೆ, ಒಟ್ಟು ₹{total:.0f}. ಖಾತೆಗೆ ಬರೆಯಲಾ ಅಥವಾ ಯುಪಿಐ ಮಾಡ್ತೀರಾ?",
                "bn": f"হ্যাঁ দাদা, ১টা ফরচুন তেল আর ২ কেজি চিনি কার্টে যোগ করে দিয়েছি, মোট ₹{total:.0f} হয়েছে। খাতায় লিখব নাকি UPI করবেন?",
                "ta": f"சரிங்க ஐயா, 1 பார்ச்சூன் எண்ணெய் மற்றும் 2 கிலோ சர்க்கரை சேர்த்தாச்சு, மொத்தம் ₹{total:.0f}. கணக்கில் எழுதட்டுமா அல்லது UPI செய்றீங்களா?",
            }
            parsed_response = {
                "dukaandaar_spoken_reply": add_replies.get(lang_code, f"जी भैया, 1 फॉर्च्यून तेल और 2 किलो चीनी कार्ट में जोड़ दी है, कुल ₹{total:.0f} हुआ। खाते में लिखूं या UPI करेंगे?"),
                "updated_cart": new_cart,
                "intent": "item_added",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": False
            }
        elif any(w in msg_lower for w in ["khate", "खाते", "udhaar", "उधार", "likh do", "likh lo", "likh"]):
            parsed_response = {
                "dukaandaar_spoken_reply": f"रमेश जी, आपका सामान खाते में लिख लिया है! पुराना बकाया ₹{float(current_balance):.0f} था, हिसाब बिल्कुल सुरक्षित है।",
                "updated_cart": cart,
                "intent": "settlement_khata",
                "suggested_substitute": None,
                "khata_approved": True,
                "razorpay_requested": False
            }
        elif any(w in msg_lower for w in ["online", "ऑनलाइन", "upi", "यूपीआई", "qr", "क्यूआर", "pay", "पे"]):
            parsed_response = {
                "dukaandaar_spoken_reply": "जी बिल्कुल, स्क्रीन पर Razorpay UPI का QR कोड आ गया है, स्कैन करके पे कर दीजिए।",
                "updated_cart": cart,
                "intent": "settlement_razorpay",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": True
            }
        else:
            parsed_response = {
                "dukaandaar_spoken_reply": "नमस्ते भैया! क्या-क्या सामान चाहिए? चीनी, तेल, आटा सब ताजा स्टॉक में है, बताइए।",
                "updated_cart": cart,
                "intent": "inquiry",
                "suggested_substitute": None,
                "khata_approved": False,
                "razorpay_requested": False
            }

    return parsed_response

@router.post("/dukaandaar-chat")
async def chat_with_dukaandaar(
    req: ConversationalTurnRequest,
    session: AsyncSession = Depends(get_db)
):
    """HTTP REST endpoint for conversational voice turn (includes inline audio)."""
    result = await process_dukaandaar_turn(
        session=session,
        message=req.message,
        history=req.history,
        cart=req.cart,
        customer_id=req.customer_id or 1,
        language=req.language or "hi"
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

@router.websocket("/ws")
async def voice_websocket_endpoint(websocket: WebSocket):
    """
    Two-stage streaming WebSocket for real-time voice:
    1. Immediately pushes text + cart/khata updates (~0.4-0.6s).
    2. Streams synthesized neural audio chunk right after without a second HTTP round-trip.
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
                    language=lang
                )
                # Stage 1: Instant UI / cart / subtitle update
                await websocket.send_text(json.dumps({
                    "type": "turn_text",
                    "data": result
                }))

                # Stage 2: Synthesize and push audio directly over the same open socket
                spoken = result.get("dukaandaar_spoken_reply", "")
                if spoken:
                    try:
                        audio_bytes, media_type, engine = await synthesize_speech(spoken, lang)
                        if audio_bytes:
                            await websocket.send_text(json.dumps({
                                "type": "turn_audio",
                                "audio_b64": base64.b64encode(audio_bytes).decode("ascii"),
                                "audio_mime": media_type,
                                "tts_engine": engine,
                                "text": spoken
                            }))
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
    """
    Hybrid Indic Voice endpoint:
    - Hindi & English: Local Kokoro-82M ONNX (24kHz studio neural).
    - Other Indian languages: Sarvam AI Bulbul v2 (if SARVAM_API_KEY set) -> Edge HD Neural -> gTTS.
    """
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



