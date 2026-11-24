"""
Voice Intake Engine for Dukaan Saathi.
Listens to real human buyer voice orders in Indic languages (Hindi, Hinglish, Kannada, Indian English).
Extracts grocery items, quantities, units, and payment preferences using NVIDIA NIM or structured fallback.
"""
import re
import json
from typing import Dict, Any, List
from openai import AsyncOpenAI
from backend.config import settings

EXTRACTION_SYSTEM_PROMPT = """
You are the Voice Intake Engine for Dukaan Saathi (दुकान साथी).
A human customer speaks an order to their local kirana store in Hindi, Hinglish, Kannada, or Indian English.
Extract the grocery items and their payment preference into strict JSON.

Output format:
{
  "items": [
    {"raw_text": "cheeni", "qty": 1.0, "unit": "kg"},
    {"raw_text": "tel", "qty": 1.0, "unit": "litre"}
  ],
  "payment_preference": "udhaar" | "razorpay_test" | "cash",
  "customer_notes": "optional notes"
}

Keywords for payment_preference:
- "udhaar", "likh lo", "baad mein", "khate mein" -> "udhaar"
- "online", "gpay", "phonepe", "upi", "qr", "card" -> "razorpay_test"
- "nagad", "cash" -> "cash"
Default to "udhaar" if ambiguous or mentioning account/khata.
Output ONLY valid JSON.
"""

class VoiceIntakeAgent:
    def __init__(self, name: str = "Voice Intake Engine"):
        self.name = name

    async def extract_order_from_transcript(self, transcript: str, language: str = "hi") -> Dict[str, Any]:
        """Uses dedicated Customer Agent NVIDIA NIM key with failover to Merchant key or heuristic parser."""
        api_keys_to_try = [k for k in [settings.NVIDIA_API_KEY_CUSTOMER, settings.NVIDIA_API_KEY_MERCHANT, settings.NVIDIA_API_KEY] if k]
        
        for api_key in api_keys_to_try:
            try:
                client = AsyncOpenAI(
                    base_url=settings.NVIDIA_BASE_URL,
                    api_key=api_key,
                    timeout=5.0
                )
                response = await client.chat.completions.create(
                    model=settings.NVIDIA_MODEL,
                    messages=[
                        {"role": "system", "content": EXTRACTION_SYSTEM_PROMPT},
                        {"role": "user", "content": f"Customer Voice Transcript: {transcript}"}
                    ],
                    temperature=0.1,
                    max_tokens=150
                )
                content = response.choices[0].message.content or ""
                if not content and hasattr(response.choices[0].message, "reasoning_content"):
                    content = getattr(response.choices[0].message, "reasoning_content", "") or ""

                # Extract JSON if enclosed in markdown code fences or raw
                if "```json" in content:
                    content = content.split("```json")[1].split("```")[0].strip()
                elif "```" in content:
                    content = content.split("```")[1].split("```")[0].strip()
                elif "{" in content and "}" in content:
                    start = content.find("{")
                    end = content.rfind("}") + 1
                    content = content[start:end]

                parsed = json.loads(content)
                parsed["raw_transcript"] = transcript
                parsed["detected_language"] = language
                return parsed
            except Exception:
                continue

        # Heuristic Indic parser fallback
        return self._heuristic_parse(transcript, language)

    def _heuristic_parse(self, transcript: str, language: str) -> Dict[str, Any]:
        norm = transcript.lower()

        # Payment preference
        payment_pref = "udhaar"
        if any(w in norm for w in ["online", "gpay", "upi", "razorpay", "paytm", "phonepe"]):
            payment_pref = "razorpay_test"
        elif any(w in norm for w in ["cash", "nagad"]):
            payment_pref = "cash"

        items = []
        # Pattern matching for common Indian groceries: (qty) (unit) (item)
        # e.g. "2 kilo cheeni", "1 packet namak", "aadha litre tel", "500 gram dal"
        units_pattern = r"(kilo|kg|litre|liter|packet|dabba|gram|gm|g|ml)"
        tokens = norm.replace(",", " aur ").split(" aur ")

        for segment in tokens:
            seg = segment.strip()
            if not seg:
                continue

            # check for quantity
            qty = 1.0
            qty_match = re.search(r"(\d+(\.\d+)?)", seg)
            if qty_match:
                qty = float(qty_match.group(1))
            elif "aadha" in seg or "half" in seg:
                qty = 0.5
            elif "ek" in seg or "one" in seg:
                qty = 1.0
            elif "do" in seg or "two" in seg:
                qty = 2.0
            elif "teen" in seg or "three" in seg:
                qty = 3.0

            # Unit
            unit = "piece"
            unit_match = re.search(units_pattern, seg)
            if unit_match:
                unit = unit_match.group(1)
                if unit in ["kilo", "kg"]:
                    unit = "kg"
                elif unit in ["litre", "liter"]:
                    unit = "litre"
                elif unit in ["gram", "gm", "g"]:
                    unit = "g"

            # Clean item name
            clean_item = re.sub(r"(\d+(\.\d+)?|kilo|kg|litre|liter|packet|gram|gm|g|ml|aadha|half|ek|do|teen|bhaiya|chahiye|de do|bhej do|udhaar|pe|likh|lo)", "", seg).strip()
            if not clean_item:
                clean_item = seg

            items.append({
                "raw_text": clean_item,
                "qty": qty,
                "unit": unit
            })

        if not items:
            items = [{"raw_text": "cheeni", "qty": 1.0, "unit": "kg"}]

        return {
            "items": items,
            "payment_preference": payment_pref,
            "raw_transcript": transcript,
            "detected_language": language
        }

CustomerVoiceAgent = VoiceIntakeAgent
