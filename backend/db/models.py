"""
SQLAlchemy ORM models for Dukaan Saathi.
Implements:
1. CatalogItem (Kirana products with Indic phonetic aliases)
2. Customer (Profiles with credit limits)
3. Order (Voice orders, cart JSON, status lifecycle)
4. LedgerEntry (Deterministic Bahi-Khata ledger)
5. BandMessage (Multi-agent negotiation audit trail)
"""
from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, String, Text, Numeric, Boolean, DateTime, ForeignKey, JSON
)
from sqlalchemy.orm import relationship
from backend.db.session import Base

def utcnow():
    return datetime.now(timezone.utc)

class CatalogItem(Base):
    __tablename__ = "catalog_item"

    id = Column(Integer, primary_key=True, autoincrement=True)
    sku_code = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    category = Column(String(100), nullable=False, default="General")
    aliases_json = Column(JSON, nullable=False, default=list) # e.g. ["cheeni", "sugar", "sakre"]
    unit = Column(String(50), nullable=False) # kg, g, litre, ml, packet, piece
    unit_price = Column(Numeric(12, 2), nullable=False)
    stock_qty = Column(Numeric(12, 3), nullable=False, default=100.0)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

class Customer(Base):
    __tablename__ = "customer"

    id = Column(Integer, primary_key=True, autoincrement=True)
    telegram_id = Column(String(100), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    phone = Column(String(20), nullable=True)
    preferred_language = Column(String(10), nullable=False, default="hi") # hi, kn, en
    credit_limit = Column(Numeric(12, 2), nullable=False, default=1500.00)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    orders = relationship("Order", back_populates="customer", cascade="all, delete-orphan")
    ledger_entries = relationship("LedgerEntry", back_populates="customer", cascade="all, delete-orphan")

class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, autoincrement=True)
    customer_id = Column(Integer, ForeignKey("customer.id"), nullable=False, index=True)
    raw_transcript = Column(Text, nullable=True)
    detected_language = Column(String(20), nullable=True, default="hi")
    items_json = Column(JSON, nullable=False, default=list) # list of {name, qty, unit, unit_price, line_total}
    total_amount = Column(Numeric(12, 2), nullable=False, default=0.00)
    upfront_razorpay_amount = Column(Numeric(12, 2), nullable=False, default=0.00)
    udhaar_amount = Column(Numeric(12, 2), nullable=False, default=0.00)
    status = Column(String(50), nullable=False, default="pending_negotiation", index=True)
    # statuses: pending_negotiation, awaiting_clarification, counter_offered, awaiting_approval, paid, on_credit, partially_paid_on_credit, rejected
    payment_method = Column(String(50), nullable=False, default="udhaar") # razorpay_test, udhaar, split_razorpay_udhaar, cash
    razorpay_order_id = Column(String(100), nullable=True)
    razorpay_payment_link_id = Column(String(100), nullable=True)
    razorpay_payment_link_url = Column(String(500), nullable=True)
    band_room_id = Column(String(100), nullable=True)
    is_collected = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    customer = relationship("Customer", back_populates="orders")
    ledger_entries = relationship("LedgerEntry", back_populates="order")
    band_messages = relationship("BandMessage", back_populates="order", cascade="all, delete-orphan")

class LedgerEntry(Base):
    __tablename__ = "ledger_entry"

    id = Column(Integer, primary_key=True, autoincrement=True)
    customer_id = Column(Integer, ForeignKey("customer.id"), nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=True, index=True)
    entry_type = Column(String(20), nullable=False) # 'CREDIT' (adds debt) or 'PAYMENT' (clears debt)
    amount = Column(Numeric(12, 2), nullable=False)
    approved_by_vendor = Column(Boolean, nullable=False, default=False)
    reference_id = Column(String(100), nullable=True, unique=True) # Idempotency key (e.g. razorpay payment id)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    customer = relationship("Customer", back_populates="ledger_entries")
    order = relationship("Order", back_populates="ledger_entries")

class BandMessage(Base):
    __tablename__ = "band_messages"

    id = Column(Integer, primary_key=True, autoincrement=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=True, index=True)
    room_id = Column(String(100), nullable=False, index=True)
    sender_agent = Column(String(50), nullable=False) # customer_voice_agent, merchant_copilot_agent, ledger_settlement_agent, vendor_human
    recipient_agent = Column(String(50), nullable=False)
    message_type = Column(String(50), nullable=False) # ORDER_PROPOSAL, CLARIFICATION_REQUEST, COUNTER_OFFER, ORDER_AGREED, FINALIZED_ORDER, PAYMENT_LINK, LEDGER_CONFIRMATION
    payload_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    order = relationship("Order", back_populates="band_messages")
