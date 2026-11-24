"""
Ledger & Settlement Agent.
Bridges agreed order terms to deterministic ledger entries and Razorpay Test payments.
"""
from decimal import Decimal
from typing import Dict, Any, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from backend.db.models import Order
from backend.db.ledger import record_credit_entry, record_payment_entry, to_decimal
from backend.payments.razorpay_client import RazorpayTestClient

class SettlementAgent:
    def __init__(self, name: str = "Ledger & Settlement Agent"):
        self.name = name
        self.razorpay = RazorpayTestClient()

    async def prepare_order_settlement(
        self,
        session: AsyncSession,
        order: Order
    ) -> Dict[str, Any]:
        """
        Creates pending udhaar entry if udhaar_amount > 0.
        Creates Razorpay test order & payment link if upfront_razorpay_amount > 0.
        """
        total = to_decimal(order.total_amount)
        udhaar = to_decimal(order.udhaar_amount)
        upfront = to_decimal(order.upfront_razorpay_amount)

        payment_link = None
        if upfront > Decimal("0.00"):
            link_res = self.razorpay.create_payment_link(
                amount=upfront,
                order_id=order.id
            )
            order.razorpay_payment_link_id = link_res.get("link_id")
            order.razorpay_payment_link_url = link_res.get("short_url")
            payment_link = link_res.get("short_url")

        if udhaar > Decimal("0.00"):
            # Record unapproved credit entry
            await record_credit_entry(
                session=session,
                customer_id=order.customer_id,
                order_id=order.id,
                amount=udhaar,
                approved_by_vendor=False,
                notes=f"Order #{order.id} Udhaar"
            )

        await session.flush()
        return {
            "order_id": order.id,
            "total_amount": float(total),
            "udhaar_amount": float(udhaar),
            "upfront_razorpay_amount": float(upfront),
            "payment_link_url": payment_link,
            "status": order.status
        }

    async def settle_razorpay_payment(
        self,
        session: AsyncSession,
        order: Order,
        payment_id: str,
        amount_paid: Decimal
    ) -> Dict[str, Any]:
        """Executes when Razorpay webhook confirms payment."""
        amount_dec = to_decimal(amount_paid)

        # Record deterministic payment entry
        await record_payment_entry(
            session=session,
            customer_id=order.customer_id,
            order_id=order.id,
            amount=amount_dec,
            reference_id=payment_id,
            approved_by_vendor=True,
            notes=f"Razorpay Test Payment ({payment_id})"
        )

        if to_decimal(order.udhaar_amount) > Decimal("0.00"):
            order.status = "partially_paid_on_credit"
        else:
            order.status = "paid"

        await session.flush()
        return {
            "order_id": order.id,
            "status": order.status,
            "payment_id": payment_id,
            "amount_settled": float(amount_dec)
        }
