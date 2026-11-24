"""
Deterministic Bahi-Khata Ledger Service.
Strict rule: ALL balances and currency math use Python Decimal.
The LLM is strictly prohibited from calculating or modifying ledger amounts.

Formula:
Balance = SUM(Approved Credits) - SUM(Approved Payments)
"""
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional, Dict, Any, List
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from backend.db.models import LedgerEntry, Customer, Order

def to_decimal(val: Any) -> Decimal:
    """Safe conversion to 2-decimal-place Decimal."""
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

async def calculate_customer_balance(session: AsyncSession, customer_id: int) -> Decimal:
    """
    Computes exact outstanding udhaar balance for a customer.
    Balance = Approved Credits - Approved Payments.
    """
    # Total approved credits
    credit_stmt = select(func.coalesce(func.sum(LedgerEntry.amount), 0)).where(
        LedgerEntry.customer_id == customer_id,
        LedgerEntry.entry_type == "CREDIT",
        LedgerEntry.approved_by_vendor == True
    )
    credits_res = await session.execute(credit_stmt)
    total_credits = to_decimal(credits_res.scalar() or 0)

    # Total approved payments
    payment_stmt = select(func.coalesce(func.sum(LedgerEntry.amount), 0)).where(
        LedgerEntry.customer_id == customer_id,
        LedgerEntry.entry_type == "PAYMENT",
        LedgerEntry.approved_by_vendor == True
    )
    payments_res = await session.execute(payment_stmt)
    total_payments = to_decimal(payments_res.scalar() or 0)

    return to_decimal(total_credits - total_payments)

async def record_credit_entry(
    session: AsyncSession,
    customer_id: int,
    order_id: Optional[int],
    amount: Decimal,
    approved_by_vendor: bool = False,
    notes: Optional[str] = None
) -> LedgerEntry:
    """Records an udhaar credit entry. Pending by default until vendor approves."""
    amount_dec = to_decimal(amount)
    if amount_dec <= Decimal("0.00"):
        raise ValueError("Credit amount must be greater than zero")

    entry = LedgerEntry(
        customer_id=customer_id,
        order_id=order_id,
        entry_type="CREDIT",
        amount=amount_dec,
        approved_by_vendor=approved_by_vendor,
        notes=notes or "Voice order udhaar"
    )
    session.add(entry)
    await session.flush()
    return entry

async def record_payment_entry(
    session: AsyncSession,
    customer_id: int,
    order_id: Optional[int],
    amount: Decimal,
    reference_id: Optional[str] = None,
    approved_by_vendor: bool = True,
    notes: Optional[str] = None
) -> LedgerEntry:
    """Records a payment entry (Razorpay test, UPI, cash). Approved immediately on payment capture."""
    amount_dec = to_decimal(amount)
    if amount_dec <= Decimal("0.00"):
        raise ValueError("Payment amount must be greater than zero")

    # Check idempotency if reference_id is provided
    if reference_id:
        existing = await session.execute(
            select(LedgerEntry).where(LedgerEntry.reference_id == reference_id)
        )
        if existing.scalar_one_or_none():
            # Already recorded, idempotent return
            return existing.scalar_one()

    entry = LedgerEntry(
        customer_id=customer_id,
        order_id=order_id,
        entry_type="PAYMENT",
        amount=amount_dec,
        approved_by_vendor=approved_by_vendor,
        reference_id=reference_id,
        notes=notes or "Online payment settlement"
    )
    session.add(entry)
    await session.flush()
    return entry

async def approve_order_udhaar(
    session: AsyncSession,
    order_id: int
) -> Optional[LedgerEntry]:
    """Vendor 1-tap approval gate for an order's udhaar."""
    stmt = select(LedgerEntry).where(
        LedgerEntry.order_id == order_id,
        LedgerEntry.entry_type == "CREDIT"
    )
    res = await session.execute(stmt)
    entry = res.scalar_one_or_none()
    if entry:
        entry.approved_by_vendor = True
        await session.flush()
    return entry
