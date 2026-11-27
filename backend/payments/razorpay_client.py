"""
Razorpay Test Mode client & webhook signature verification.
Uses standard Razorpay test API keys to generate test orders and payment links.
Strictly verifies HMAC-SHA256 signatures for callbacks.
"""
import base64
import hmac
import hashlib
import io
import time
from typing import Dict, Any, Optional
from decimal import Decimal
import httpx
from backend.config import settings

class RazorpayTestClient:
    def __init__(self):
        self.key_id = settings.RAZORPAY_KEY_ID
        self.key_secret = settings.RAZORPAY_KEY_SECRET

    def create_test_order(self, amount: Decimal, receipt_id: str) -> Dict[str, Any]:
        """Creates an order in Razorpay (in paise)."""
        amount_paise = int(amount * 100)
        try:
            import razorpay
            client = razorpay.Client(auth=(self.key_id, self.key_secret))
            client.set_app_details({"title": "Dukaan Saathi", "version": "1.0"})
            order_data = {
                "amount": amount_paise,
                "currency": "INR",
                "receipt": f"order_{receipt_id}",
                "payment_capture": 1
            }
            order = client.order.create(data=order_data)
            return {
                "id": order["id"],
                "amount": amount_paise,
                "currency": "INR",
                "status": "created"
            }
        except Exception as e:
            # Deterministic test stub if live keys are dummy
            return {
                "id": f"order_test_{receipt_id}",
                "amount": amount_paise,
                "currency": "INR",
                "status": "created",
                "mock": True
            }

    def create_payment_link(
        self,
        amount: Decimal,
        order_id: int,
        customer_name: str = "Customer",
        customer_phone: str = "+919876543210"
    ) -> Dict[str, Any]:
        """Creates a Razorpay payment link for instant UPI checkout."""
        amount_paise = int(amount * 100)
        try:
            import razorpay
            client = razorpay.Client(auth=(self.key_id, self.key_secret))
            link_data = {
                "amount": amount_paise,
                "currency": "INR",
                "accept_partial": False,
                "reference_id": f"link_order_{order_id}",
                "description": f"Dukaan Saathi Kirana Order #{order_id}",
                "customer": {
                    "name": customer_name,
                    "contact": customer_phone
                },
                "notify": {"sms": False, "email": False},
                "reminder_enable": False
            }
            res = client.payment_link.create(link_data)
            return {
                "link_id": res.get("id"),
                "short_url": res.get("short_url"),
                "status": res.get("status")
            }
        except Exception as e:
            # Deterministic test URL
            return {
                "link_id": f"plink_test_{order_id}",
                "short_url": f"https://rzp.io/i/test_{order_id}",
                "status": "created",
                "mock": True
            }

    @staticmethod
    def verify_webhook_signature(raw_body: bytes, signature: str, secret: Optional[str] = None) -> bool:
        """Verifies X-Razorpay-Signature HMAC-SHA256."""
        webhook_secret = secret or settings.RAZORPAY_WEBHOOK_SECRET
        if not webhook_secret or not signature:
            return False
        expected_sig = hmac.new(
            webhook_secret.encode("utf-8"),
            raw_body,
            hashlib.sha256
        ).hexdigest()
        return hmac.compare_digest(expected_sig, signature)


def _render_qr_data_url(payload: str) -> str:
    """Renders a crisp scannable QR PNG data URL using installed qrcode package."""
    import qrcode
    qr = qrcode.QRCode(version=None, box_size=8, border=2)
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#05070e", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


async def create_live_razorpay_qr(
    amount_inr: float,
    customer_name: str = "Customer",
    customer_phone: str = "+919876543210",
    description: str = "Dukaan Saathi Kirana Checkout",
) -> Dict[str, Any]:
    """
    Creates a real Razorpay Test Mode Payment Link via REST API and encodes its hosted checkout URL
    as a scannable QR PNG. Scanning on any phone opens official Razorpay Test UPI Checkout.
    """
    safe_amount = max(1.0, float(amount_inr))
    amount_paise = int(round(safe_amount * 100))
    ref_id = f"ds_{int(time.time() * 1000)}"
    phone = (customer_phone or "+919876543210").strip()
    if not phone.startswith("+"):
        phone = "+91" + "".join(ch for ch in phone if ch.isdigit())[-10:]

    auth = (settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                "https://api.razorpay.com/v1/payment_links",
                auth=auth,
                json={
                    "amount": amount_paise,
                    "currency": "INR",
                    "accept_partial": False,
                    "reference_id": ref_id,
                    "description": description[:200],
                    "customer": {"name": customer_name[:60], "contact": phone},
                    "notify": {"sms": False, "email": False},
                    "reminder_enable": False,
                },
            )
            if resp.status_code in (200, 201):
                data = resp.json()
                short_url = data.get("short_url") or ""
                if short_url:
                    return {
                        "link_id": data["id"],
                        "short_url": short_url,
                        "qr_data_url": _render_qr_data_url(short_url),
                        "amount": safe_amount,
                        "status": data.get("status", "created"),
                        "live": True,
                    }
    except Exception:
        pass

    fallback_upi = f"upi://pay?pa=dukaansaathi@razorpay&pn=Dukaan%20Saathi&am={safe_amount:.2f}&cu=INR"
    return {
        "link_id": f"plink_local_{ref_id}",
        "short_url": fallback_upi,
        "qr_data_url": _render_qr_data_url(fallback_upi),
        "amount": safe_amount,
        "status": "created",
        "live": False,
    }


async def fetch_razorpay_link_status(link_id: str) -> Dict[str, Any]:
    """Polls live Razorpay Test Mode Payment Link status (detects real phone scan + pay)."""
    if not link_id or link_id.startswith("plink_local_"):
        return {"link_id": link_id, "status": "created", "paid": False}
    auth = (settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(f"https://api.razorpay.com/v1/payment_links/{link_id}", auth=auth)
            if resp.status_code == 200:
                data = resp.json()
                st = data.get("status", "created")
                paid = st == "paid" or (int(data.get("amount_paid", 0)) >= int(data.get("amount", 1)))
                return {
                    "link_id": link_id,
                    "status": st,
                    "paid": paid,
                    "amount_paid": int(data.get("amount_paid", 0)) / 100.0,
                }
    except Exception:
        pass
    return {"link_id": link_id, "status": "unknown", "paid": False}
