"""
Merchant Co-Pilot Agent powered by Lyzr Framework principles and Finch Skills.
Protects the shopkeeper's inventory, enforces catalog prices, and prevents unapproved credit risks.
"""
from decimal import Decimal
import json
import re
from typing import Dict, Any, List, Optional
import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.config import settings
from backend.db.models import CatalogItem, Customer
from backend.db.ledger import calculate_customer_balance, to_decimal
from skills.indic_kirana_matcher.scripts.match import match_order_items
from skills.udhaar_risk_calculator.scripts.calculate import calculate_udhaar_risk


async def audit_order_with_lyzr(
    *,
    customer_id: int,
    customer_name: str,
    current_balance: float,
    credit_limit: float,
    order_total: float,
    payment_method: str,
    items: List[Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    """
    Async background call to the live Lyzr Studio Merchant Co-Pilot (with per-customer Memory).
    Returns parsed JSON {approved, risk_level, merchant_note, recommended_payment} or None on timeout/unconfigured.
    """
    api_key = (settings.LYZR_API_KEY or "").strip()
    agent_id = (settings.LYZR_AGENT_ID or "").strip()
    if not api_key or not agent_id:
        return None

    item_str = ", ".join(f"{i.get('qty', 1):g} {i.get('unit', '')} {i.get('name', '')}".strip() for i in items[:6])
    prompt = (
        f"Customer: {customer_name} | Current Khata Balance: ₹{current_balance:.0f} | "
        f"Credit Limit: ₹{credit_limit:.0f} | Order Total: ₹{order_total:.0f} | "
        f"Payment Method: {payment_method} | Items: {item_str}"
    )
    url = f"{settings.LYZR_API_BASE.rstrip('/')}/v3/inference/chat/"
    payload = {
        "user_id": settings.LYZR_USER_ID or "subharupn@gmail.com",
        "agent_id": agent_id,
        "session_id": f"{agent_id}-cust-{customer_id}",
        "message": prompt,
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                headers={"Content-Type": "application/json", "x-api-key": api_key},
                json=payload,
            )
            if resp.status_code != 200:
                return None
            data = resp.json()
            raw = str(data.get("response") or data.get("message") or "").strip()
            match = re.search(r"\{[\s\S]*\}", raw)
            if match:
                return json.loads(match.group(0))
            return {"merchant_note": raw[:160]} if raw else None
    except Exception:
        return None

class MerchantCopilotAgent:
    def __init__(self, name: str = "Merchant Co-Pilot (Lyzr)"):
        self.name = name

    async def evaluate_order_proposal(
        self,
        session: AsyncSession,
        customer_id: int,
        raw_items: List[Dict[str, Any]],
        payment_preference: str = "udhaar"
    ) -> Dict[str, Any]:
        """
        1. Fetches catalog from DB (read-only prices).
        2. Executes Finch Skill 'indic-kirana-matcher'.
        3. Fetches customer's deterministic balance from Ledger.
        4. Executes Finch Skill 'udhaar-risk-calculator'.
        5. Formulates decision: ORDER_AGREED, COUNTER_OFFER, or CLARIFICATION_REQUIRED.
        """
        # Load catalog
        catalog_res = await session.execute(select(CatalogItem))
        catalog = [
            {
                "id": c.id,
                "sku_code": c.sku_code,
                "name": c.name,
                "unit": c.unit,
                "unit_price": float(c.unit_price),
                "stock_qty": float(c.stock_qty),
                "aliases_json": c.aliases_json
            }
            for c in catalog_res.scalars().all()
        ]

        # 1. Match items using Finch Skill
        matching_result = match_order_items(raw_items, catalog)
        matched_items = matching_result["matches"]
        overall_confidence = matching_result["overall_confidence"]

        # Check for ambiguities
        ambiguous_items = [item for item in matched_items if item["needs_clarification"]]
        if ambiguous_items:
            return {
                "status": "CLARIFICATION_REQUIRED",
                "message_type": "CLARIFICATION_REQUEST",
                "matched_items": matched_items,
                "clarification_prompt": f"Please clarify: {', '.join([i['raw_text'] for i in ambiguous_items])}",
                "overall_confidence": overall_confidence
            }

        # Calculate total
        total_amount = sum(Decimal(str(item["line_total"])) for item in matched_items)

        # 2. Fetch customer & credit profile
        cust_res = await session.execute(select(Customer).where(Customer.id == customer_id))
        customer = cust_res.scalar_one_or_none()
        credit_limit = customer.credit_limit if customer else Decimal("1500.00")
        current_balance = await calculate_customer_balance(session, customer_id)

        # 3. Evaluate credit risk using Finch Skill
        risk_result = calculate_udhaar_risk(
            current_balance=current_balance,
            credit_limit=credit_limit,
            order_total=total_amount,
            payment_preference=payment_preference,
            items=matched_items
        )

        decision = risk_result["decision"]

        if decision == "COUNTER_OFFER":
            return {
                "status": "COUNTER_OFFERED",
                "message_type": "COUNTER_OFFER",
                "matched_items": matched_items,
                "total_amount": float(total_amount),
                "upfront_razorpay_amount": float(risk_result["recommended_upfront_razorpay"]),
                "udhaar_amount": float(risk_result["recommended_udhaar"]),
                "rationale": risk_result["rationale"],
                "overall_confidence": overall_confidence
            }
        elif decision == "REQUIRE_FULL_PAY":
            return {
                "status": "COUNTER_OFFERED",
                "message_type": "COUNTER_OFFER",
                "matched_items": matched_items,
                "total_amount": float(total_amount),
                "upfront_razorpay_amount": float(total_amount),
                "udhaar_amount": 0.0,
                "rationale": risk_result["rationale"],
                "overall_confidence": overall_confidence
            }
        else: # APPROVE_UDHAAR or PAY_NOW_CONFIRMED
            is_udhaar = (payment_preference == "udhaar")
            return {
                "status": "ORDER_AGREED",
                "message_type": "ORDER_AGREED",
                "matched_items": matched_items,
                "total_amount": float(total_amount),
                "upfront_razorpay_amount": 0.0 if is_udhaar else float(total_amount),
                "udhaar_amount": float(total_amount) if is_udhaar else 0.0,
                "rationale": risk_result["rationale"],
                "overall_confidence": overall_confidence
            }
