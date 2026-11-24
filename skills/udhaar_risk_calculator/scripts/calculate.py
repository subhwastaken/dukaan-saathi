"""
Deterministic credit risk & split-payment evaluation script for Finch Skill: udhaar-risk-calculator.
"""
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, Any, List

def to_dec(val: Any) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

def calculate_udhaar_risk(
    current_balance: Any,
    credit_limit: Any,
    order_total: Any,
    payment_preference: str = "udhaar",
    items: List[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Deterministic risk evaluation.
    Returns:
    - decision: APPROVE_UDHAAR | COUNTER_OFFER | REQUIRE_FULL_PAY
    - projected_balance
    - credit_excess
    - recommended_upfront_razorpay
    - recommended_udhaar
    - rationale
    """
    balance = to_dec(current_balance)
    limit = to_dec(credit_limit)
    total = to_dec(order_total)

    if payment_preference in ["razorpay_test", "cash"]:
        return {
            "decision": "PAY_NOW_CONFIRMED",
            "projected_balance": str(balance),
            "credit_excess": "0.00",
            "recommended_upfront_razorpay": str(total),
            "recommended_udhaar": "0.00",
            "rationale": "Customer chose upfront payment; zero udhaar risk."
        }

    projected = balance + total

    if projected <= limit:
        return {
            "decision": "APPROVE_UDHAAR",
            "projected_balance": str(projected),
            "credit_excess": "0.00",
            "recommended_upfront_razorpay": "0.00",
            "recommended_udhaar": str(total),
            "rationale": f"Order within credit headroom (Limit: ₹{limit}, Existing: ₹{balance}, New Total: ₹{projected})."
        }

    # Credit limit exceeded -> Generate split-payment counter-offer
    available_headroom = max(Decimal("0.00"), limit - balance)
    upfront_required = total - available_headroom

    if available_headroom > Decimal("0.00"):
        return {
            "decision": "COUNTER_OFFER",
            "projected_balance": str(limit),
            "credit_excess": str(projected - limit),
            "recommended_upfront_razorpay": str(upfront_required),
            "recommended_udhaar": str(available_headroom),
            "rationale": (
                f"Credit limit ₹{limit} reached. Existing udhaar is ₹{balance}. "
                f"Offer: ₹{available_headroom} on Udhaar + ₹{upfront_required} via Razorpay UPI deposit."
            )
        }
    else:
        return {
            "decision": "REQUIRE_FULL_PAY",
            "projected_balance": str(balance),
            "credit_excess": str(total),
            "recommended_upfront_razorpay": str(total),
            "recommended_udhaar": "0.00",
            "rationale": f"Credit ceiling ₹{limit} fully exhausted. Order requires full payment via Razorpay."
        }
