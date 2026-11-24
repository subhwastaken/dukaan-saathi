"""
Customer management, deterministic Bahi-Khata ledger, and polite udhaar reminder drafts.
"""
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from pydantic import BaseModel

from backend.db.session import get_db
from backend.db.models import Customer, LedgerEntry, Order
from backend.db.ledger import calculate_customer_balance, to_decimal

router = APIRouter(prefix="/api/customers", tags=["Customers"])

class ReminderDraftRequest(BaseModel):
    preferred_language: Optional[str] = "hi" # hi, kn, en

@router.get("")
async def list_customers(session: AsyncSession = Depends(get_db)):
    res = await session.execute(select(Customer))
    customers = res.scalars().all()

    result = []
    for c in customers:
        balance = await calculate_customer_balance(session, c.id)
        limit = to_decimal(c.credit_limit)
        result.append({
            "id": c.id,
            "telegram_id": c.telegram_id,
            "name": c.name,
            "phone": c.phone,
            "preferred_language": c.preferred_language,
            "credit_limit": float(limit),
            "current_balance": float(balance),
            "available_credit": float(max(0, limit - balance))
        })
    return result

@router.get("/{customer_id}/ledger")
async def get_customer_ledger(customer_id: int, session: AsyncSession = Depends(get_db)):
    cust_res = await session.execute(select(Customer).where(Customer.id == customer_id))
    customer = cust_res.scalar_one_or_none()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    balance = await calculate_customer_balance(session, customer_id)

    stmt = select(LedgerEntry).where(LedgerEntry.customer_id == customer_id).order_by(desc(LedgerEntry.created_at))
    res = await session.execute(stmt)
    entries = res.scalars().all()

    return {
        "customer": {
            "id": customer.id,
            "name": customer.name,
            "phone": customer.phone,
            "credit_limit": float(customer.credit_limit),
            "outstanding_balance": float(balance)
        },
        "entries": [
            {
                "id": e.id,
                "order_id": e.order_id,
                "entry_type": e.entry_type,
                "amount": float(e.amount),
                "approved_by_vendor": e.approved_by_vendor,
                "reference_id": e.reference_id,
                "notes": e.notes,
                "created_at": e.created_at.isoformat() if e.created_at else None
            }
            for e in entries
        ]
    }

@router.post("/{customer_id}/reminder-draft")
async def draft_udhaar_reminder(
    customer_id: int,
    req: ReminderDraftRequest,
    session: AsyncSession = Depends(get_db)
):
    """
    Drafts a polite, dignified reminder for outstanding udhaar.
    Requires shopkeeper review; NEVER sent automatically.
    """
    cust_res = await session.execute(select(Customer).where(Customer.id == customer_id))
    customer = cust_res.scalar_one_or_none()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    balance = await calculate_customer_balance(session, customer_id)
    if balance <= 0:
        return {"draft": "No outstanding balance for this customer.", "balance": 0.0}

    lang = req.preferred_language or customer.preferred_language or "hi"
    if lang == "kn":
        draft_text = (
            f"ನಮಸ್ಕಾರ {customer.name} ಅವರೇ, ನಿಮ್ಮ ಅಂಗಡಿಯ ಹಿಂದಿನ ಬಾಕಿ ₹{float(balance):.2f} ಇದೆ. "
            f"ದೀಪಾವಳಿ ಹಬ್ಬದ ಶುಭಾಶಯಗಳು! ಅನುಕೂಲವಾದಾಗ ದಯವಿಟ್ಟು ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು."
        )
    elif lang == "en":
        draft_text = (
            f"Hello {customer.name}, warm festive greetings! Your pending kirana balance is ₹{float(balance):.2f}. "
            f"Please settle at your convenience via UPI or at the shop. Thank you."
        )
    else: # Hindi default
        draft_text = (
            f"नमस्ते {customer.name} जी, दिवाली की हार्दिक शुभकामनाएं! आपकी दुकान की पुरानी उधारी ₹{float(balance):.2f} बाकी है। "
            f"कृपया सुविधानुसार UPI या दुकान पर जमा करा दें। धन्यवाद!"
        )

    return {
        "customer_id": customer.id,
        "customer_name": customer.name,
        "outstanding_balance": float(balance),
        "language": lang,
        "draft_text": draft_text,
        "vendor_approval_required": True
    }
