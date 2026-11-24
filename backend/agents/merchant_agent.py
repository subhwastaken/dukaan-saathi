"""
Merchant Co-Pilot Agent powered by Lyzr Framework principles and Finch Skills.
Protects the shopkeeper's inventory, enforces catalog prices, and prevents unapproved credit risks.
"""
from decimal import Decimal
from typing import Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.db.models import CatalogItem, Customer
from backend.db.ledger import calculate_customer_balance, to_decimal
from skills.indic_kirana_matcher.scripts.match import match_order_items
from skills.udhaar_risk_calculator.scripts.calculate import calculate_udhaar_risk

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
