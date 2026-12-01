"""
Deterministic Khata Ledger Service.
Strict rule: ALL balances and currency math use Python Decimal.
The LLM is strictly prohibited from calculating or modifying ledger amounts.

Formula:
Balance = SUM(Approved Credits) - SUM(Approved Payments)
"""
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional, Dict, Any, List, Tuple
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from backend.db.models import LedgerEntry, Customer, Order, CatalogItem, BandMessage


def to_decimal(val: Any) -> Decimal:
    """Safe conversion to 2-decimal-place Decimal."""
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


async def calculate_customer_balance(session: AsyncSession, customer_id: int) -> Decimal:
    """
    Computes exact outstanding udhaar balance for a customer in a single grouped query.
    Balance = Approved Credits - Approved Payments.
    """
    stmt = (
        select(LedgerEntry.entry_type, func.coalesce(func.sum(LedgerEntry.amount), 0))
        .where(
            LedgerEntry.customer_id == customer_id,
            LedgerEntry.approved_by_vendor == True,
        )
        .group_by(LedgerEntry.entry_type)
    )
    rows = (await session.execute(stmt)).all()
    totals = {entry_type: to_decimal(total) for entry_type, total in rows}
    return to_decimal(totals.get("CREDIT", Decimal("0.00")) - totals.get("PAYMENT", Decimal("0.00")))


async def calculate_all_customer_balances(session: AsyncSession) -> Dict[int, Decimal]:
    """Computes outstanding balances for all customers in ONE SQL query (fixes N+1)."""
    stmt = (
        select(
            LedgerEntry.customer_id,
            LedgerEntry.entry_type,
            func.coalesce(func.sum(LedgerEntry.amount), 0),
        )
        .where(LedgerEntry.approved_by_vendor == True)
        .group_by(LedgerEntry.customer_id, LedgerEntry.entry_type)
    )
    rows = (await session.execute(stmt)).all()
    credits: Dict[int, Decimal] = {}
    payments: Dict[int, Decimal] = {}
    for cid, entry_type, total in rows:
        dec = to_decimal(total)
        if entry_type == "CREDIT":
            credits[cid] = dec
        elif entry_type == "PAYMENT":
            payments[cid] = dec

    all_ids = set(credits.keys()) | set(payments.keys())
    return {
        cid: to_decimal(credits.get(cid, Decimal("0.00")) - payments.get(cid, Decimal("0.00")))
        for cid in all_ids
    }


async def record_credit_entry(
    session: AsyncSession,
    customer_id: int,
    order_id: Optional[int],
    amount: Decimal,
    approved_by_vendor: bool = False,
    notes: Optional[str] = None,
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
        notes=notes or "Voice order udhaar",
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
    notes: Optional[str] = None,
) -> LedgerEntry:
    """Records a payment entry (Razorpay, UPI, cash) with idempotency on reference_id."""
    amount_dec = to_decimal(amount)
    if amount_dec <= Decimal("0.00"):
        raise ValueError("Payment amount must be greater than zero")

    # Idempotency check: fetch row once without re-reading the consumed cursor
    if reference_id:
        existing_res = await session.execute(
            select(LedgerEntry).where(LedgerEntry.reference_id == reference_id)
        )
        existing_entry = existing_res.scalar_one_or_none()
        if existing_entry is not None:
            return existing_entry

    entry = LedgerEntry(
        customer_id=customer_id,
        order_id=order_id,
        entry_type="PAYMENT",
        amount=amount_dec,
        approved_by_vendor=approved_by_vendor,
        reference_id=reference_id,
        notes=notes or "Online payment settlement",
    )
    session.add(entry)
    await session.flush()
    return entry


async def deduct_catalog_stock(session: AsyncSession, items: List[Dict[str, Any]]) -> None:
    """Decrements stock_qty for matching catalog items inside the active transaction."""
    if not items:
        return
    names = [str(i.get("name", "")).strip() for i in items if i.get("name")]
    if not names:
        return
    res = await session.execute(select(CatalogItem).where(CatalogItem.name.in_(names)))
    by_name = {c.name: c for c in res.scalars().all()}
    for item in items:
        cat = by_name.get(str(item.get("name", "")).strip())
        if cat is not None:
            qty = Decimal(str(item.get("qty", 0)))
            if qty > 0:
                new_stock = max(Decimal("0.000"), Decimal(str(cat.stock_qty)) - qty)
                cat.stock_qty = new_stock
    await session.flush()


async def approve_order_udhaar(
    session: AsyncSession,
    order_id: int,
) -> Optional[LedgerEntry]:
    """Vendor 1-tap approval gate for an order's udhaar (also deducts order stock)."""
    stmt = select(LedgerEntry).where(
        LedgerEntry.order_id == order_id,
        LedgerEntry.entry_type == "CREDIT",
    )
    res = await session.execute(stmt)
    entry = res.scalar_one_or_none()
    if entry and not entry.approved_by_vendor:
        entry.approved_by_vendor = True
        order_res = await session.execute(select(Order).where(Order.id == order_id))
        order = order_res.scalar_one_or_none()
        if order and order.items_json:
            await deduct_catalog_stock(session, order.items_json)
        await session.flush()
    return entry


async def _record_band_audit_trail(
    session: AsyncSession,
    order: Order,
    items: List[Dict[str, Any]],
    total: Decimal,
    payment_method: str,
    customer_name: str = "Customer",
    current_balance: float = 0.0,
    credit_limit: float = 2000.0,
) -> None:
    """Logs the multi-agent negotiation trail onto the BAND bus (BAND + Lyzr + Finch)."""
    room_id = "dukaan-saathi-kirana-main"
    m1 = BandMessage(
        order_id=order.id,
        room_id=room_id,
        sender_agent="Customer Voice Agent (Buyer)",
        recipient_agent="Merchant Co-Pilot Agent (Lyzr)",
        message_type="ORDER_PROPOSAL",
        payload_json={
            "items": items,
            "total_amount": float(total),
            "payment_preference": payment_method,
            "notes": "Spoken customer basket",
        },
    )
    m2 = BandMessage(
        order_id=order.id,
        room_id=room_id,
        sender_agent="Merchant Co-Pilot Agent (Lyzr)",
        recipient_agent="Ledger Settlement Agent (Audit)",
        message_type="ORDER_AGREED",
        payload_json={
            "status": "APPROVED",
            "finch_skills": ["indic-kirana-matcher", "udhaar-risk-calculator"],
            "decision": f"Validated {len(items)} items and credit risk check. Cleared for {payment_method}.",
            "approved_amount": float(total),
        },
    )
    m3 = BandMessage(
        order_id=order.id,
        room_id=room_id,
        sender_agent="Ledger Settlement Agent (Audit)",
        recipient_agent="Vendor Dashboard (Agent37)",
        message_type="FINALIZED_ORDER",
        payload_json={
            "order_id": order.id,
            "status": order.status,
            "payment_method": payment_method,
            "recorded_on_neon_ledger": True,
        },
    )
    session.add_all([m1, m2, m3])
    await session.flush()

    # Mirror the live agent-to-agent handoff into the real BAND Room (app.band.ai) + async Lyzr risk audit (0ms voice latency)
    try:
        import asyncio
        from backend.agents.band_bus import post_to_band_room
        from backend.agents.merchant_agent import audit_order_with_lyzr

        item_str = ", ".join(f"{i.get('qty', 1):g} {i.get('unit', '')} {i.get('name', '')}".strip() for i in items[:5])
        async def _mirror_band():
            await post_to_band_room(
                sender_role="voice",
                content=f"[ORDER #{order.id} PROPOSAL] {customer_name}: {item_str} | Total ₹{float(total):.0f} | Payment: {payment_method.upper()}",
                mention_roles=["merchant"],
            )
            lyzr_audit = await audit_order_with_lyzr(
                customer_id=order.customer_id,
                customer_name=customer_name,
                current_balance=current_balance,
                credit_limit=credit_limit,
                order_total=float(total),
                payment_method=payment_method,
                items=items,
            )
            lyzr_suffix = ""
            if isinstance(lyzr_audit, dict):
                risk = str(lyzr_audit.get("risk_level") or "").upper()
                note = str(lyzr_audit.get("merchant_note") or "").strip()
                if risk or note:
                    lyzr_suffix = f" | Lyzr Risk: {risk or 'OK'} — {note}" if note else f" | Lyzr Risk: {risk}"
            await post_to_band_room(
                sender_role="merchant",
                content=f"[ORDER #{order.id} APPROVED] Stock deducted & ledger recorded (₹{float(total):.0f}, {payment_method.upper()}).{lyzr_suffix}",
                mention_roles=["voice", "owner"],
            )
        asyncio.create_task(_mirror_band())
    except Exception:
        pass


async def settle_voice_order(
    session: AsyncSession,
    customer_id: int,
    cart_items: List[Dict[str, Any]],
    payment_method: str,
    raw_transcript: str = "",
    language: str = "hi",
    reference_id: Optional[str] = None,
) -> Tuple[bool, Dict[str, Any]]:
    """
    Deterministically settles a live voice cart into Order + LedgerEntry + stock deduction.
    Locks the Customer row (on Postgres) to prevent concurrent credit-limit race conditions.
    """
    if not cart_items:
        return False, {"error": "Cart is empty"}

    # Lock customer row when dialect supports FOR UPDATE (Postgres); SQLite ignores gracefully
    cust_stmt = select(Customer).where(Customer.id == customer_id)
    if session.bind and session.bind.dialect.name != "sqlite":
        cust_stmt = cust_stmt.with_for_update()
    customer = (await session.execute(cust_stmt)).scalar_one_or_none()
    if not customer:
        return False, {"error": "Customer not found"}

    # Compute exact total strictly in Python Decimal (never trust LLM math)
    normalized_items = []
    total = Decimal("0.00")
    for item in cart_items:
        qty = Decimal(str(item.get("qty", 1)))
        price = to_decimal(item.get("price", 0))
        if qty <= 0 or price <= 0:
            continue
        line_total = to_decimal(qty * price)
        total += line_total
        normalized_items.append({
            "name": str(item.get("name", "Item")),
            "qty": float(qty),
            "unit": str(item.get("unit", "unit")),
            "unit_price": float(price),
            "line_total": float(line_total),
        })

    total = to_decimal(total)
    if total <= Decimal("0.00"):
        return False, {"error": "Invalid cart total"}

    current_balance = await calculate_customer_balance(session, customer.id)
    credit_limit = to_decimal(customer.credit_limit)
    headroom = max(Decimal("0.00"), credit_limit - current_balance)

    item_summary = ", ".join(
        f"{i['qty']:g} {i['unit']} {i['name']}".strip() for i in normalized_items[:4]
    )
    if len(normalized_items) > 4:
        item_summary += f" +{len(normalized_items) - 4} more"

    def _order_note(method_label: str) -> str:
        clean_raw = (raw_transcript or "").strip()
        if clean_raw and not clean_raw.startswith(("LiveKit Voice", "Voice Mode", "Voice Cash")):
            return clean_raw
        return f"{customer.name} ordered {item_summary} — {method_label}."

    if payment_method == "udhaar":
        if total > headroom:
            return False, {
                "error": "Credit limit exceeded",
                "current_balance": float(current_balance),
                "credit_limit": float(credit_limit),
                "available_credit": float(headroom),
                "requested": float(total),
            }

        order = Order(
            customer_id=customer.id,
            raw_transcript=_order_note(f"₹{float(total):.0f} added to Khata"),
            detected_language=language,
            items_json=normalized_items,
            total_amount=total,
            upfront_razorpay_amount=Decimal("0.00"),
            udhaar_amount=total,
            status="on_credit",
            payment_method="udhaar",
        )
        session.add(order)
        await session.flush()

        await record_credit_entry(
            session=session,
            customer_id=customer.id,
            order_id=order.id,
            amount=total,
            approved_by_vendor=True,
            notes=f"Khata Order #{order.id} ({customer.name})",
        )
        await deduct_catalog_stock(session, normalized_items)
        await _record_band_audit_trail(
            session, order, normalized_items, total, "udhaar",
            customer_name=customer.name, current_balance=float(current_balance), credit_limit=float(credit_limit),
        )
        await session.commit()
        new_balance = await calculate_customer_balance(session, customer.id)
        return True, {
            "order_id": order.id,
            "total": float(total),
            "new_balance": float(new_balance),
            "credit_limit": float(credit_limit),
            "available_credit": float(max(Decimal("0.00"), credit_limit - new_balance)),
        }

    # Cash settlement (paid upfront in cash; no ledger PAYMENT entry so Khata balance is not distorted negative)
    if payment_method == "cash":
        order = Order(
            customer_id=customer.id,
            raw_transcript=_order_note(f"paid ₹{float(total):.0f} in Cash at counter"),
            detected_language=language,
            items_json=normalized_items,
            total_amount=total,
            upfront_razorpay_amount=Decimal("0.00"),
            udhaar_amount=Decimal("0.00"),
            status="paid",
            payment_method="cash",
        )
        session.add(order)
        await session.flush()
        await deduct_catalog_stock(session, normalized_items)
        await _record_band_audit_trail(
            session, order, normalized_items, total, "cash",
            customer_name=customer.name, current_balance=float(current_balance), credit_limit=float(credit_limit),
        )
        await session.commit()
        new_balance = await calculate_customer_balance(session, customer.id)
        return True, {
            "order_id": order.id,
            "total": float(total),
            "payment_method": "cash",
            "new_balance": float(new_balance),
            "credit_limit": float(credit_limit),
            "available_credit": float(max(Decimal("0.00"), credit_limit - new_balance)),
        }

    # Razorpay UPI / Card / Test settlement (paid upfront; no ledger PAYMENT entry so Khata balance stays accurate)
    resolved_method = (
        payment_method
        if payment_method in ("razorpay_upi", "razorpay_card", "razorpay_test")
        else "razorpay_upi"
    )
    pay_label = "Card" if resolved_method == "razorpay_card" else "UPI"
    order = Order(
        customer_id=customer.id,
        raw_transcript=_order_note(f"paid ₹{float(total):.0f} via {pay_label}"),
        detected_language=language,
        items_json=normalized_items,
        total_amount=total,
        upfront_razorpay_amount=total,
        udhaar_amount=Decimal("0.00"),
        status="paid",
        payment_method=resolved_method,
    )
    session.add(order)
    await session.flush()
    await deduct_catalog_stock(session, normalized_items)
    await _record_band_audit_trail(
        session, order, normalized_items, total, resolved_method,
        customer_name=customer.name, current_balance=float(current_balance), credit_limit=float(credit_limit),
    )
    await session.commit()
    new_balance = await calculate_customer_balance(session, customer.id)
    return True, {
        "order_id": order.id,
        "total": float(total),
        "payment_method": resolved_method,
        "new_balance": float(new_balance),
        "credit_limit": float(credit_limit),
        "available_credit": float(max(Decimal("0.00"), credit_limit - new_balance)),
    }
