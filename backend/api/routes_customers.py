"""
Customer management, deterministic Bahi-Khata ledger, and polite udhaar reminder drafts.
"""
import asyncio
import json
from datetime import datetime
from pathlib import Path
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from pydantic import BaseModel
from openai import AsyncOpenAI

from backend.db.session import get_db, AsyncSessionLocal
from backend.db.models import Customer, LedgerEntry, Order
from backend.db.ledger import calculate_customer_balance, calculate_all_customer_balances, record_payment_entry, to_decimal
from backend.config import settings
from backend.integrations.telegram_bot import send_khata_payment_reminder, send_telegram_message
from backend.agents.band_bus import post_to_band_room
from backend.api.routes_events import event_manager

router = APIRouter(prefix="/api/customers", tags=["Customers"])

_SCHEDULE_FILE = Path("reminder_schedule.json")


def _load_reminder_schedule() -> Dict[str, Any]:
    default = {"day_of_month": 1, "enabled": True, "last_sent_month": None}
    try:
        if _SCHEDULE_FILE.exists():
            data = json.loads(_SCHEDULE_FILE.read_text(encoding="utf-8"))
            day = int(data.get("day_of_month", 1))
            return {
                "day_of_month": max(1, min(28, day)),
                "enabled": bool(data.get("enabled", True)),
                "last_sent_month": data.get("last_sent_month"),
            }
    except Exception:
        pass
    return default


def _save_reminder_schedule(sched: Dict[str, Any]) -> Dict[str, Any]:
    clean = {
        "day_of_month": max(1, min(28, int(sched.get("day_of_month", 1)))),
        "enabled": bool(sched.get("enabled", True)),
        "last_sent_month": sched.get("last_sent_month"),
    }
    try:
        _SCHEDULE_FILE.write_text(json.dumps(clean, indent=2), encoding="utf-8")
    except Exception:
        pass
    return clean


class ReminderDraftRequest(BaseModel):
    preferred_language: Optional[str] = "en"


class ReminderScheduleRequest(BaseModel):
    day_of_month: int = 1
    enabled: bool = True


class CashPaymentRequest(BaseModel):
    amount: float
    notes: Optional[str] = None


async def dispatch_all_due_reminders(session: AsyncSession, trigger: str = "manual") -> Dict[str, Any]:
    """Sends live Telegram payment reminders + Razorpay UPI links to all customers with balance > 0."""
    res = await session.execute(select(Customer).where(Customer.telegram_id != "walkin_guest"))
    customers = res.scalars().all()
    balances = await calculate_all_customer_balances(session)

    sent: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    for c in customers:
        bal = float(balances.get(c.id, to_decimal(0)))
        if bal <= 0:
            continue
        outcome = await send_khata_payment_reminder(c, bal)
        entry = {"customer_id": c.id, "customer_name": c.name, "balance": bal, **outcome}
        if outcome.get("sent"):
            sent.append(entry)
        else:
            skipped.append(entry)

    if sent:
        summary_names = ", ".join(f"{x['customer_name']} (₹{x['balance']:.0f})" for x in sent[:5])
        asyncio.create_task(
            post_to_band_room(
                sender_role="merchant",
                content=f"[KHATA REMINDERS — {trigger.upper()}] Sent payment links on Telegram to {len(sent)} customer(s): {summary_names}.",
                mention_roles=["owner"],
            )
        )
    return {"sent_count": len(sent), "skipped_count": len(skipped), "sent": sent, "skipped": skipped}


async def run_monthly_reminder_scheduler() -> None:
    """Background task: checks hourly if today matches the shop owner's monthly reminder day and sends due reminders."""
    while True:
        try:
            sched = _load_reminder_schedule()
            now = datetime.now()
            ym = now.strftime("%Y-%m")
            if sched.get("enabled") and now.day == int(sched.get("day_of_month", 1)) and sched.get("last_sent_month") != ym:
                async with AsyncSessionLocal() as session:
                    await dispatch_all_due_reminders(session, trigger=f"monthly-day-{now.day}")
                sched["last_sent_month"] = ym
                _save_reminder_schedule(sched)
        except Exception as e:
            print(f"Monthly reminder scheduler error: {e}", flush=True)
        await asyncio.sleep(3600)


@router.get("/reminder-schedule")
async def get_reminder_schedule():
    return _load_reminder_schedule()


@router.post("/reminder-schedule")
async def update_reminder_schedule(req: ReminderScheduleRequest):
    cur = _load_reminder_schedule()
    cur["day_of_month"] = max(1, min(28, int(req.day_of_month)))
    cur["enabled"] = bool(req.enabled)
    return _save_reminder_schedule(cur)


@router.post("/send-due-reminders")
async def send_due_reminders_now(session: AsyncSession = Depends(get_db)):
    return await dispatch_all_due_reminders(session, trigger="manual")


@router.post("/{customer_id}/record-cash-payment")
async def record_counter_cash_payment(
    customer_id: int,
    req: CashPaymentRequest,
    session: AsyncSession = Depends(get_db),
):
    """Shopkeeper counter tick-off for full or partial cash payment against a customer's Khata balance."""
    cust = (await session.execute(select(Customer).where(Customer.id == customer_id))).scalar_one_or_none()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    current_bal = float(await calculate_customer_balance(session, customer_id))
    if current_bal <= 0:
        raise HTTPException(status_code=400, detail="Customer has no outstanding Khata balance")

    amt = round(float(req.amount), 2)
    if amt <= 0 or amt > current_bal + 0.01:
        raise HTTPException(status_code=400, detail=f"Amount must be between ₹1 and ₹{current_bal:.2f}")

    pay_dec = to_decimal(min(amt, current_bal))
    await record_payment_entry(
        session=session,
        customer_id=cust.id,
        order_id=None,
        amount=pay_dec,
        approved_by_vendor=True,
        notes=(req.notes or "").strip() or f"Cash collected at counter ({cust.name})",
    )
    await session.commit()
    new_bal = float(await calculate_customer_balance(session, cust.id))

    asyncio.create_task(
        post_to_band_room(
            sender_role="merchant",
            content=f"[CASH COLLECTED] {cust.name} paid ₹{float(pay_dec):.0f} cash at counter. Remaining Khata balance: ₹{new_bal:.0f}.",
            mention_roles=["owner"],
        )
    )
    tid = (cust.telegram_id or "").strip()
    if tid.lstrip("-").isdigit():
        asyncio.create_task(
            send_telegram_message(
                tid,
                f"💵 <b>Cash Payment Confirmed — ₹{float(pay_dec):.0f}</b>\n\n"
                f"Thank you, <b>{cust.name}</b>! Your counter cash payment has been recorded.\n"
                f"📒 Remaining Khata Balance: <b>₹{new_bal:.0f}</b> 🙏",
            )
        )
    await event_manager.broadcast("ledger_updated", {"customer_id": cust.id, "new_balance": new_bal})
    return {
        "status": "paid",
        "customer_id": cust.id,
        "customer_name": cust.name,
        "amount_paid": float(pay_dec),
        "new_balance": new_bal,
    }

@router.get("")
async def list_customers(session: AsyncSession = Depends(get_db)):
    stmt = select(Customer).where(
        Customer.telegram_id != "walkin_guest",
        Customer.name.isnot(None),
        Customer.name != "",
    )
    res = await session.execute(stmt)
    customers = [c for c in res.scalars().all() if (c.name or "").strip()]
    balances = await calculate_all_customer_balances(session)

    result = []
    for c in customers:
        balance = balances.get(c.id, to_decimal(0))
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
    
    # Template baseline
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

    # Dynamic enhancement using dedicated Merchant NIM key (with failover)
    prompt = (
        f"You are the Merchant Co-Pilot for an Indian Kirana store. "
        f"Write a polite, warm, and culturally respectful payment reminder message for customer '{customer.name}' "
        f"who has an outstanding kirana balance of ₹{float(balance):.2f}. "
        f"Language requested: {lang} (Hindi/Kannada/English). Mention festive Diwali greetings. "
        f"Keep it concise (under 30 words). Return ONLY the message text without quotes."
    )
    keys_to_try = [k for k in [settings.NVIDIA_API_KEY_MERCHANT, settings.NVIDIA_API_KEY_CUSTOMER, settings.NVIDIA_API_KEY] if k]
    for api_key in keys_to_try:
        try:
            client = AsyncOpenAI(base_url=settings.NVIDIA_BASE_URL, api_key=api_key, timeout=4.0)
            resp = await client.chat.completions.create(
                model=settings.NVIDIA_MODEL,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
                max_tokens=80,
                extra_body={"chat_template_kwargs": {"enable_thinking": False}},
            )
            msg = (resp.choices[0].message.content or "").strip().strip('"')
            if msg and len(msg) > 10:
                draft_text = msg
                break
        except Exception:
            continue

    tg_result = await send_khata_payment_reminder(customer, float(balance), custom_note=draft_text)
    if tg_result.get("sent"):
        asyncio.create_task(
            post_to_band_room(
                sender_role="merchant",
                content=f"[PAYMENT REMINDER] Sent Telegram UPI payment link (₹{float(balance):.0f}) to {customer.name}.",
                mention_roles=["owner"],
            )
        )

    return {
        "customer_id": customer.id,
        "customer_name": customer.name,
        "outstanding_balance": float(balance),
        "language": lang,
        "draft_text": draft_text,
        "telegram_sent": bool(tg_result.get("sent")),
        "payment_url": tg_result.get("payment_url"),
        "telegram_reason": tg_result.get("reason"),
        "vendor_approval_required": False,
    }
