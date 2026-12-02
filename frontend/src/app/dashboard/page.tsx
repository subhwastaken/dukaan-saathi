"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  X,
  SpeakerHigh,
  SpeakerSlash,
  ArrowsClockwise,
  ShieldCheck,
  CurrencyInr,
  Receipt,
  Package,
  Sparkle,
  Copy,
  Plus,
  Minus,
  CheckCircle,
} from "@phosphor-icons/react";
import { ShinyButton } from "@/components/ui/shiny-button";

interface OrderItem {
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
  line_total: number;
}

interface Order {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_phone: string;
  raw_transcript: string;
  items: OrderItem[];
  total_amount: number;
  udhaar_amount: number;
  upfront_razorpay_amount: number;
  payment_method: string;
  status: string;
  is_collected?: boolean;
  created_at: string;
}

interface Customer {
  id: number;
  name: string;
  phone: string;
  credit_limit: number;
  current_balance: number;
  available_credit: number;
  preferred_language: string;
}

interface CatalogItem {
  id: number;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  stock_qty: number;
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

function getPaymentBadge(method: string): { label: string; className: string } {
  const m = (method || "").toLowerCase();
  if (m === "cash") {
    return {
      label: "Cash",
      className: "bg-emerald-500/10 text-[#059669] border border-emerald-500/25",
    };
  }
  if (m === "razorpay_card" || m === "card") {
    return {
      label: "Card",
      className: "bg-sky-500/10 text-[#0284C7] border border-sky-500/25",
    };
  }
  if (m === "razorpay_upi" || m === "razorpay_test" || m === "upi") {
    return {
      label: "UPI",
      className: "bg-indigo-500/10 text-[#4F46E5] border border-indigo-500/25",
    };
  }
  if (m === "udhaar" || m === "khata") {
    return {
      label: "Khata",
      className: "bg-amber-500/10 text-[#D97706] border border-amber-500/25",
    };
  }
  return {
    label: method ? method.replace(/_/g, " ") : "Order",
    className: "bg-slate-100 text-slate-600 border border-slate-200",
  };
}

function getStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case "awaiting_approval":
      return {
        label: "Awaiting Approval",
        className: "bg-orange-500/10 text-[#D97706] border border-orange-500/25",
      };
    case "paid":
      return {
        label: "Paid",
        className: "bg-emerald-500/10 text-[#059669] border border-emerald-500/25",
      };
    case "on_credit":
    case "partially_paid_on_credit":
      return {
        label: "On Khata",
        className: "bg-amber-500/10 text-[#D97706] border border-amber-500/25",
      };
    case "rejected":
    case "counter_offered":
      return {
        label: status === "rejected" ? "Rejected" : "Counter Offered",
        className: "bg-rose-500/10 text-rose-600 border border-rose-500/25",
      };
    default:
      return {
        label: status.replace(/_/g, " "),
        className: "bg-slate-100 text-slate-600 border border-slate-200",
      };
  }
}

export default function VendorDashboard() {
  const [activeTab, setActiveTab] = useState<"orders" | "ledger" | "catalog" | "cash">(
    "orders"
  );
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [soundboxEnabled, setSoundboxEnabled] = useState(true);
  const [reminderDraft, setReminderDraft] = useState<{
    customerId: number;
    customerName: string;
    text: string;
    telegramSent?: boolean;
    paymentUrl?: string | null;
    telegramReason?: string | null;
  } | null>(null);
  const [copiedReminder, setCopiedReminder] = useState(false);
  const [reminderDay, setReminderDay] = useState<number>(1);
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(true);
  const [sendingAllReminders, setSendingAllReminders] = useState<boolean>(false);
  const [reminderBanner, setReminderBanner] = useState<string | null>(null);
  const [cashAmounts, setCashAmounts] = useState<Record<number, string>>({});
  const [recordingCashId, setRecordingCashId] = useState<number | null>(null);
  const [cashNotice, setCashNotice] = useState<string | null>(null);

  // Inventory quick-update & add-item state
  const [updatingItemId, setUpdatingItemId] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState("Groceries");
  const [newItemUnit, setNewItemUnit] = useState("kg");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [newItemStock, setNewItemStock] = useState("25");

  const fetchData = useCallback(async () => {
    try {
      const [ordersRes, custRes, catRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/orders`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${BACKEND_URL}/api/customers`).then((r) =>
          r.ok ? r.json() : []
        ),
        fetch(`${BACKEND_URL}/api/catalog`).then((r) => (r.ok ? r.json() : [])),
      ]);
      const nextOrders: Order[] = Array.isArray(ordersRes) ? ordersRes : [];
      const nextCustomers: Customer[] = Array.isArray(custRes) ? custRes : [];
      const nextCatalog: CatalogItem[] = Array.isArray(catRes) ? catRes : [];

      setOrders(nextOrders);
      setCustomers(nextCustomers);
      setCatalog(nextCatalog);

      setSelectedOrder((prev) => {
        if (nextOrders.length === 0) return null;
        if (!prev) return nextOrders[0];
        return nextOrders.find((o) => o.id === prev.id) || nextOrders[0];
      });
    } catch (e) {
      console.warn("Unable to reach store backend:", e);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 4000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const speakSoundbox = (text: string, lang = "en-IN") => {
    if (
      !soundboxEnabled ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    ) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  };

  const handleApprove = async (orderId: number) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/orders/${orderId}/approve`, {
        method: "POST",
      });
      if (res.ok) {
        speakSoundbox("Order approved and recorded on Khata");
        fetchData();
      }
    } catch {
      console.error("Error approving order");
    }
  };

  const handleReject = async (orderId: number) => {
    try {
      await fetch(`${BACKEND_URL}/api/orders/${orderId}/reject`, {
        method: "POST",
      });
      fetchData();
    } catch {
      console.error("Error rejecting order");
    }
  };

  const handleToggleCollected = async (orderId: number, collected: boolean) => {
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/orders/${orderId}/collect?collected=${collected}`,
        { method: "POST" }
      );
      if (res.ok) {
        fetchData();
      }
    } catch {
      console.error("Error updating order collection status");
    }
  };

  const handleDraftReminder = async (cust: Customer) => {
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/customers/${cust.id}/reminder-draft`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            preferred_language: cust.preferred_language || "en",
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setCopiedReminder(false);
        setReminderDraft({
          customerId: cust.id,
          customerName: cust.name,
          text: data.draft_text || data.draft || "No balance due.",
          telegramSent: Boolean(data.telegram_sent),
          paymentUrl: data.payment_url || null,
          telegramReason: data.telegram_reason || null,
        });
      }
    } catch {
      console.error("Error drafting reminder");
    }
  };

  useEffect(() => {
    fetch(`${BACKEND_URL}/api/customers/reminder-schedule`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.day_of_month === "number") {
          setReminderDay(d.day_of_month);
          setReminderEnabled(Boolean(d.enabled));
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveReminderDay = async (nextDay: number, nextEnabled: boolean) => {
    setReminderDay(nextDay);
    setReminderEnabled(nextEnabled);
    try {
      const res = await fetch(`${BACKEND_URL}/api/customers/reminder-schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day_of_month: nextDay, enabled: nextEnabled }),
      });
      if (res.ok) {
        setReminderBanner(
          nextEnabled
            ? `Auto-reminder set for day ${nextDay} of every month.`
            : "Monthly auto-reminder paused."
        );
        setTimeout(() => setReminderBanner(null), 4000);
      }
    } catch {}
  };

  const handleSendAllReminders = async () => {
    setSendingAllReminders(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/customers/send-due-reminders`, {
        method: "POST",
      });
      if (res.ok) {
        const data = await res.json();
        setReminderBanner(
          data.sent_count > 0
            ? `Sent Telegram payment link to ${data.sent_count} customer(s)${data.skipped_count ? ` (${data.skipped_count} without Telegram)` : ""}.`
            : data.skipped_count > 0
            ? `${data.skipped_count} customer(s) have dues, but haven't linked Telegram yet.`
            : "All customer Khata balances are ₹0 — no reminders needed."
        );
        setTimeout(() => setReminderBanner(null), 6000);
      }
    } catch {
      setReminderBanner("Failed to send reminders. Check backend connection.");
      setTimeout(() => setReminderBanner(null), 4000);
    } finally {
      setSendingAllReminders(false);
    }
  };

  const handleRecordCashPayment = async (cust: Customer) => {
    const rawVal = cashAmounts[cust.id] ?? cust.current_balance.toFixed(0);
    const amount = parseFloat(rawVal);
    if (!Number.isFinite(amount) || amount <= 0 || amount > cust.current_balance + 0.01) {
      setCashNotice(`Enter a valid amount between ₹1 and ₹${cust.current_balance.toFixed(2)}.`);
      setTimeout(() => setCashNotice(null), 4000);
      return;
    }
    setRecordingCashId(cust.id);
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/customers/${cust.id}/record-cash-payment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setCashNotice(
          `✓ Recorded ₹${Number(data.amount_paid).toFixed(0)} cash from ${cust.name}. Remaining Khata: ₹${Number(data.new_balance).toFixed(0)}.`
        );
        setTimeout(() => setCashNotice(null), 5000);
        setCashAmounts((prev) => {
          const next = { ...prev };
          delete next[cust.id];
          return next;
        });
        await fetchData();
      } else {
        const err = await res.json().catch(() => ({}));
        setCashNotice(err.detail || "Could not record cash payment.");
        setTimeout(() => setCashNotice(null), 4000);
      }
    } catch {
      setCashNotice("Network error recording cash payment.");
      setTimeout(() => setCashNotice(null), 4000);
    } finally {
      setRecordingCashId(null);
    }
  };

  const handleUpdateStock = async (item: CatalogItem, delta: number) => {
    const nextQty = Math.max(0, Number(item.stock_qty) + delta);
    setUpdatingItemId(item.id);
    setCatalog((prev) =>
      prev.map((c) => (c.id === item.id ? { ...c, stock_qty: nextQty } : c))
    );
    try {
      const res = await fetch(`${BACKEND_URL}/api/catalog/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock_qty: nextQty }),
      });
      if (res.ok) {
        await fetchData();
      }
    } catch {
      await fetchData();
    } finally {
      setUpdatingItemId(null);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newItemName.trim();
    const parsedPrice = parseFloat(newItemPrice);
    const parsedStock = parseFloat(newItemStock);
    if (!trimmedName || Number.isNaN(parsedPrice) || parsedPrice <= 0) return;

    setIsAddingItem(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/catalog`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          category: newItemCategory.trim() || "Groceries",
          unit: newItemUnit.trim() || "kg",
          unit_price: parsedPrice,
          stock_qty: Number.isNaN(parsedStock) ? 0 : Math.max(0, parsedStock),
        }),
      });
      if (res.ok) {
        setNewItemName("");
        setNewItemCategory("Groceries");
        setNewItemUnit("kg");
        setNewItemPrice("");
        setNewItemStock("25");
        setShowAddForm(false);
        setInventoryNotice(
          `"${trimmedName}" added to inventory — Raju can sell it right away.`
        );
        setTimeout(() => setInventoryNotice(null), 5000);
        await fetchData();
      }
    } catch {
      console.error("Error adding catalog item");
    } finally {
      setIsAddingItem(false);
    }
  };

  // KPI Calculations
  const totalUdhaar = customers.reduce(
    (sum, c) => sum + (Number(c.current_balance) || 0),
    0
  );
  const totalCollected = orders
    .filter((o) => o.status === "paid")
    .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
  const inStockCount = catalog.filter((item) => item.stock_qty > 0).length;
  const outOfStockCount = catalog.filter((item) => item.stock_qty <= 0).length;

  return (
    <div className="min-h-screen relative overflow-x-clip bg-gradient-to-br from-[#FAFCFF] via-[#F2F6FE] to-[#E8EFFC] text-[#13121E] flex flex-col font-sans selection:bg-indigo-500/15 selection:text-indigo-700">
      {/* Subtle Sarvam-inspired ambient radial glows */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        <div className="absolute -top-24 -left-24 w-[460px] h-[460px] rounded-full bg-[radial-gradient(circle,rgba(249,115,22,0.11)_0%,transparent_68%)]" />
        <div className="absolute -top-20 right-[-80px] w-[520px] h-[520px] rounded-full bg-[radial-gradient(circle,rgba(79,70,229,0.11)_0%,transparent_68%)]" />
        <div className="absolute bottom-[-140px] left-1/2 -translate-x-1/2 w-[640px] h-[420px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.08)_0%,transparent_70%)]" />
      </div>

      {/* Top Bar */}
      <header className="border-b border-white/80 bg-white/70 backdrop-blur-xl shadow-[0_8px_30px_-14px_rgba(30,32,51,0.08)] sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3.5">
            <Link
              href="/"
              className="w-9 h-9 rounded-full border border-slate-200/80 bg-white/80 text-slate-600 hover:text-[#13121E] hover:border-indigo-200 hover:bg-white shadow-xs flex items-center justify-center transition-all"
              title="Back to Voice Counter"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <img
              src="/dukaan-saathi-dp.png"
              alt="Dukaan Saathi"
              className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-xs"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#13121E] text-base tracking-tight">
                  Dukaan Saathi Store
                </span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-[#059669] border border-emerald-500/25 font-semibold inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" />
                  Store Live
                </span>
              </div>
              <span className="text-xs text-slate-500">
                Indiranagar 100ft Road, Bengaluru
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-2.5">
            {/* Soundbox toggle */}
            <button
              onClick={() => setSoundboxEnabled(!soundboxEnabled)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
                soundboxEnabled
                  ? "border-indigo-200/90 bg-indigo-50/90 text-[#4F46E5] hover:bg-indigo-100/80"
                  : "border-slate-200/90 bg-white/80 text-slate-500 hover:text-slate-700"
              }`}
            >
              {soundboxEnabled ? (
                <SpeakerHigh weight="duotone" className="w-4 h-4" />
              ) : (
                <SpeakerSlash weight="duotone" className="w-4 h-4" />
              )}
              Soundbox: {soundboxEnabled ? "ON" : "OFF"}
            </button>

            <button
              onClick={fetchData}
              className="w-9 h-9 rounded-full border border-slate-200/80 bg-white/80 text-slate-600 hover:text-[#4F46E5] hover:border-indigo-200 hover:bg-white shadow-xs flex items-center justify-center transition-all cursor-pointer"
              title="Refresh"
            >
              <ArrowsClockwise weight="duotone" className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="relative z-10 max-w-7xl mx-auto px-6 py-8 flex-1 w-full space-y-7">
        {/* 4 Store Owner KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(79,70,229,0.14)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Total Orders</span>
              <span className="w-8 h-8 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-[#4F46E5]">
                <Receipt weight="duotone" className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#13121E] tabular-nums tracking-tight">
              {orders.length}
            </div>
            <span className="text-[11px] text-slate-500 mt-1 block">
              Live store bills
            </span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(244,63,94,0.12)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Pending Khata</span>
              <span className="w-8 h-8 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600">
                <CurrencyInr weight="duotone" className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-rose-600 tabular-nums tracking-tight">
              ₹{totalUdhaar.toFixed(2)}
            </div>
            <span className="text-[11px] text-slate-500 mt-1 block">
              Customer credit due
            </span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(5,150,105,0.14)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Payments Collected</span>
              <span className="w-8 h-8 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-[#059669]">
                <ShieldCheck weight="duotone" className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#059669] tabular-nums tracking-tight">
              ₹{totalCollected.toFixed(2)}
            </div>
            <span className="text-[11px] text-slate-500 mt-1 block">
              UPI, Card &amp; Cash
            </span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(249,115,22,0.14)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Store Inventory</span>
              <span className="w-8 h-8 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-[#F97316]">
                <Package weight="duotone" className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#13121E] tabular-nums tracking-tight">
              {inStockCount} in stock
            </div>
            <span className="text-[11px] text-slate-500 mt-1 block">
              {outOfStockCount} out of stock
            </span>
          </div>
        </div>

        {/* Navigation Tabs (3 Clean Store Tabs) */}
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-full bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_10px_28px_-12px_rgba(30,32,51,0.08)]">
          <button
            onClick={() => setActiveTab("orders")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer ${
              activeTab === "orders"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Orders ({orders.length})
          </button>
          <button
            onClick={() => setActiveTab("ledger")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer ${
              activeTab === "ledger"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Customer Khata ({customers.length})
          </button>
          <button
            onClick={() => setActiveTab("catalog")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer ${
              activeTab === "catalog"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Store Inventory ({catalog.length} items)
          </button>
          <button
            onClick={() => setActiveTab("cash")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer ${
              activeTab === "cash"
                ? "bg-[#059669] text-white shadow-[0_6px_16px_-4px_rgba(5,150,105,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Cash Counter ({customers.filter((c) => c.current_balance > 0).length} due)
          </button>
        </div>

        {/* Tab 1: Orders */}
        {activeTab === "orders" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Orders List */}
            <div className="lg:col-span-5 space-y-3">
              {orders.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs border border-dashed border-indigo-200/80 bg-white/60 backdrop-blur-sm rounded-[24px]">
                  No orders yet. Customer orders with Raju appear here live.
                </div>
              ) : (
                orders.map((o) => {
                  const payBadge = getPaymentBadge(o.payment_method);
                  const statusBadge = getStatusBadge(o.status);
                  return (
                    <div
                      key={o.id}
                      onClick={() => setSelectedOrder(o)}
                      className={`p-4 rounded-2xl border cursor-pointer transition-all backdrop-blur-md ${
                        o.is_collected ? "opacity-65 " : ""
                      }${
                        selectedOrder?.id === o.id
                          ? "border-indigo-400/80 bg-white/95 shadow-[0_12px_32px_-10px_rgba(79,70,229,0.18)] ring-1 ring-indigo-500/15"
                          : "border-white/90 bg-white/70 hover:bg-white/90 hover:border-indigo-200/80 shadow-[0_8px_24px_-12px_rgba(30,32,51,0.07)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#13121E] text-sm">
                            Order #{o.id}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${payBadge.className}`}
                          >
                            {payBadge.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              o.is_collected
                                ? "bg-emerald-500/10 text-[#059669] border border-emerald-500/25"
                                : "bg-amber-500/10 text-amber-700 border border-amber-500/25"
                            }`}
                          >
                            {o.is_collected ? "Done" : "Not Collected"}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 mb-2.5 truncate">
                        {o.customer_name}
                        {o.customer_phone ? ` • ${o.customer_phone}` : ""}
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2.5 border-t border-slate-200/70">
                        <span className="text-slate-500">
                          Total:{" "}
                          <strong className="text-[#13121E] tabular-nums">
                            ₹{o.total_amount.toFixed(2)}
                          </strong>
                        </span>
                        <span className="text-slate-400 font-mono text-[11px]">
                          {o.created_at
                            ? new Date(o.created_at).toLocaleTimeString()
                            : ""}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Selected Order Bill Detail */}
            <div className="lg:col-span-7">
              {selectedOrder ? (
                <div className="p-6 rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/75 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-[#13121E] text-lg tracking-tight">
                          Order #{selectedOrder.id} Bill
                        </h3>
                        <span
                          className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${
                            getPaymentBadge(selectedOrder.payment_method)
                              .className
                          }`}
                        >
                          {getPaymentBadge(selectedOrder.payment_method).label}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${
                            getStatusBadge(selectedOrder.status).className
                          }`}
                        >
                          {getStatusBadge(selectedOrder.status).label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {selectedOrder.customer_name}
                        {selectedOrder.customer_phone
                          ? ` • ${selectedOrder.customer_phone}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex items-center space-x-2">
                      {/* 1-Tap Approve/Reject ONLY when awaiting approval */}
                      {selectedOrder.status === "awaiting_approval" && (
                        <>
                          <ShinyButton
                            variant="emerald"
                            size="sm"
                            onClick={() => handleApprove(selectedOrder.id)}
                          >
                            <Check className="w-3.5 h-3.5 text-emerald-300" />
                            <span>Approve</span>
                          </ShinyButton>
                          <button
                            onClick={() => handleReject(selectedOrder.id)}
                            className="px-4 py-2 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 hover:border-rose-200 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                            Reject
                          </button>
                        </>
                      )}
                      {selectedOrder.is_collected ? (
                        <button
                          onClick={() => handleToggleCollected(selectedOrder.id, false)}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                          title="Click to mark as not yet collected"
                        >
                          ✓ Done (Handed Over)
                        </button>
                      ) : (
                        <ShinyButton
                          variant="emerald"
                          size="sm"
                          onClick={() => handleToggleCollected(selectedOrder.id, true)}
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                          <span>Done</span>
                        </ShinyButton>
                      )}
                    </div>
                  </div>

                  {/* Order Note */}
                  {selectedOrder.raw_transcript && (
                    <div className="p-4 rounded-2xl border border-indigo-100/90 bg-indigo-50/45 text-xs">
                      <span className="text-[#4F46E5] font-semibold block text-[11px] mb-1">
                        Order Note
                      </span>
                      <p className="text-[#13121E] font-medium italic">
                        &ldquo;{selectedOrder.raw_transcript}&rdquo;
                      </p>
                    </div>
                  )}

                  {/* Line Items Table */}
                  <div>
                    <span className="text-xs font-semibold text-slate-700 block mb-2.5">
                      Items
                    </span>
                    <div className="rounded-2xl border border-slate-200/80 bg-white/90 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                          <tr>
                            <th className="p-3 font-semibold">Item</th>
                            <th className="p-3 font-semibold">Qty</th>
                            <th className="p-3 font-semibold">Rate</th>
                            <th className="p-3 font-semibold text-right">
                              Line Total
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {selectedOrder.items &&
                            selectedOrder.items.map((item, idx) => (
                              <tr
                                key={idx}
                                className="hover:bg-indigo-50/35 transition-colors"
                              >
                                <td className="p-3 font-semibold text-[#13121E]">
                                  {item.name}
                                </td>
                                <td className="p-3 text-slate-600 tabular-nums">
                                  {item.qty} {item.unit}
                                </td>
                                <td className="p-3 text-slate-600 tabular-nums">
                                  ₹{item.unit_price}
                                </td>
                                <td className="p-3 text-right font-bold text-[#13121E] tabular-nums">
                                  ₹{item.line_total.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Payment Breakdown Card */}
                  <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl border border-slate-200/80 bg-[#F7FAFF] text-xs">
                    <div>
                      <span className="text-slate-500 block mb-0.5">
                        Total Bill
                      </span>
                      <span className="font-bold text-[#13121E] text-base tabular-nums">
                        ₹{selectedOrder.total_amount.toFixed(2)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">
                        Added to Khata
                      </span>
                      <span className="font-bold text-[#D97706] text-base tabular-nums">
                        ₹{selectedOrder.udhaar_amount.toFixed(2)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">
                        Paid Now
                      </span>
                      <span className="font-bold text-[#059669] text-base tabular-nums">
                        ₹
                        {(
                          selectedOrder.upfront_razorpay_amount ||
                          (selectedOrder.status === "paid"
                            ? selectedOrder.total_amount
                            : 0)
                        ).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-12 text-center text-slate-500 text-xs bg-white/70 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.06)] rounded-[24px]">
                  Select an order on the left to view the bill.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Customer Khata */}
        {activeTab === "ledger" && (
          <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] overflow-hidden">
            <div className="p-5 border-b border-slate-200/75 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">
                  Customer Khata
                </h3>
                <p className="text-xs text-slate-600">
                  Track store credit limits, balances due, and send Telegram UPI
                  payment reminders
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100/90 border border-slate-200 text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={reminderEnabled}
                    onChange={(e) =>
                      handleSaveReminderDay(reminderDay, e.target.checked)
                    }
                    className="accent-[#4F46E5] cursor-pointer"
                  />
                  <span>Auto-remind on day</span>
                  <select
                    value={reminderDay}
                    onChange={(e) =>
                      handleSaveReminderDay(Number(e.target.value), reminderEnabled)
                    }
                    className="bg-white border border-slate-300 rounded-md px-1.5 py-0.5 text-xs font-semibold text-[#13121E] cursor-pointer"
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <span>monthly</span>
                </label>
                <button
                  onClick={handleSendAllReminders}
                  disabled={sendingAllReminders}
                  className="px-3.5 py-1.5 rounded-full bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  {sendingAllReminders ? "Sending..." : "Send All Due Reminders"}
                </button>
              </div>
            </div>
            {reminderBanner && (
              <div className="px-5 py-2.5 bg-indigo-50 border-b border-indigo-200/70 text-xs font-medium text-indigo-800">
                {reminderBanner}
              </div>
            )}

            {customers.length === 0 ? (
              <div className="p-10 text-center text-slate-500 text-xs">
                No Khata accounts yet. Accounts open automatically when a
                customer shares their name.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                    <tr>
                      <th className="p-3.5 font-semibold">Customer</th>
                      <th className="p-3.5 font-semibold">Credit Limit</th>
                      <th className="p-3.5 font-semibold">Balance Due</th>
                      <th className="p-3.5 font-semibold">Available</th>
                      <th className="p-3.5 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60">
                    {customers.map((c) => {
                      const available =
                        typeof c.available_credit === "number"
                          ? c.available_credit
                          : Math.max(0, c.credit_limit - c.current_balance);
                      return (
                        <tr
                          key={c.id}
                          className="hover:bg-indigo-50/35 transition-colors"
                        >
                          <td className="p-3.5">
                            <div className="font-semibold text-[#13121E]">
                              {c.name}
                            </div>
                            {c.phone && (
                              <div className="text-[11px] text-slate-500">
                                {c.phone}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 text-slate-700 tabular-nums">
                            ₹{c.credit_limit.toFixed(2)}
                          </td>
                          <td className="p-3.5 font-bold text-rose-600 tabular-nums">
                            ₹{c.current_balance.toFixed(2)}
                          </td>
                          <td className="p-3.5 font-semibold text-[#059669] tabular-nums">
                            ₹{available.toFixed(2)}
                          </td>
                          <td className="p-3.5 text-right">
                            <button
                              onClick={() => handleDraftReminder(c)}
                              className="px-3.5 py-1.5 rounded-full bg-orange-500/10 hover:bg-orange-500/20 text-[#D97706] border border-orange-500/25 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Payment Reminder
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Payment Reminder Draft Card */}
            {reminderDraft && (
              <div className="p-5 border-t border-slate-200/80 bg-gradient-to-r from-indigo-50/70 via-white/85 to-orange-50/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[#4F46E5] flex items-center gap-1.5">
                      <Sparkle
                        weight="duotone"
                        className="w-4 h-4 text-[#F97316]"
                      />
                      Payment Reminder for {reminderDraft.customerName}
                    </span>
                    {reminderDraft.telegramSent ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                        ✓ Sent on Telegram with UPI Payment Link
                      </span>
                    ) : reminderDraft.telegramReason ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium text-[11px]">
                        {reminderDraft.telegramReason}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {reminderDraft.paymentUrl && (
                      <a
                        href={reminderDraft.paymentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1 rounded-full bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 transition-all"
                      >
                        Payment Link ↗
                      </a>
                    )}
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(
                          reminderDraft.paymentUrl
                            ? `${reminderDraft.text}\nPay here: ${reminderDraft.paymentUrl}`
                            : reminderDraft.text
                        );
                        setCopiedReminder(true);
                        setTimeout(() => setCopiedReminder(false), 2500);
                      }}
                      className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:text-[#4F46E5] hover:border-indigo-200 flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedReminder ? "Copied!" : "Copy Message"}
                    </button>
                    <button
                      onClick={() => setReminderDraft(null)}
                      className="p-1 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                      aria-label="Close Reminder"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="p-3.5 rounded-2xl border border-slate-200/80 bg-white text-xs text-[#13121E] leading-relaxed shadow-xs">
                  {reminderDraft.text}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Store Inventory */}
        {activeTab === "catalog" && (
          <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] overflow-hidden">
            <div className="p-5 border-b border-slate-200/75 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">
                  Store Inventory
                </h3>
                <p className="text-xs text-slate-600">
                  Update live stock levels or add new groceries for Raju to sell
                  right away
                </p>
              </div>

              <ShinyButton
                variant="indigo"
                size="sm"
                onClick={() => setShowAddForm((prev) => !prev)}
              >
                {showAddForm ? (
                  <>
                    <X className="w-3.5 h-3.5 text-indigo-200" />
                    <span>Close Form</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 text-indigo-200" />
                    <span>Add Item</span>
                  </>
                )}
              </ShinyButton>
            </div>

            {inventoryNotice && (
              <div className="mx-5 mt-4 p-3 rounded-2xl bg-emerald-50/90 border border-emerald-200/80 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                <CheckCircle
                  weight="duotone"
                  className="w-4 h-4 text-emerald-600 shrink-0"
                />
                <span>{inventoryNotice}</span>
              </div>
            )}

            {/* Toggleable Add Item Form */}
            {showAddForm && (
              <form
                onSubmit={handleAddItem}
                className="p-5 border-b border-slate-200/75 bg-gradient-to-r from-indigo-50/55 via-white/90 to-sky-50/55 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Name
                    </span>
                    <input
                      type="text"
                      required
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder="e.g. Aashirvaad Atta"
                      className="w-full bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Category
                    </span>
                    <input
                      type="text"
                      value={newItemCategory}
                      onChange={(e) => setNewItemCategory(e.target.value)}
                      placeholder="e.g. Staples, Dairy"
                      className="w-full bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Unit
                    </span>
                    <input
                      type="text"
                      required
                      value={newItemUnit}
                      onChange={(e) => setNewItemUnit(e.target.value)}
                      placeholder="kg / litre / packet"
                      className="w-full bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Price ₹
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      required
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder="55"
                      className="w-full bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Stock Qty
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      value={newItemStock}
                      onChange={(e) => setNewItemStock(e.target.value)}
                      placeholder="25"
                      className="w-full bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 tabular-nums"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-4 py-2 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:text-[#13121E] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <ShinyButton
                    type="submit"
                    variant="emerald"
                    size="sm"
                    disabled={isAddingItem}
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{isAddingItem ? "Saving..." : "Save Item"}</span>
                  </ShinyButton>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                  <tr>
                    <th className="p-3.5 font-semibold">Item</th>
                    <th className="p-3.5 font-semibold">Category</th>
                    <th className="p-3.5 font-semibold">Price</th>
                    <th className="p-3.5 font-semibold">Stock</th>
                    <th className="p-3.5 font-semibold">Status</th>
                    <th className="p-3.5 font-semibold text-right">
                      Quick Update
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60">
                  {catalog.map((item) => {
                    const isInStock = item.stock_qty > 0;
                    const isBusy = updatingItemId === item.id;
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-indigo-50/35 transition-colors"
                      >
                        <td className="p-3.5 font-semibold text-[#13121E]">
                          {item.name}
                        </td>
                        <td className="p-3.5 text-slate-600">
                          {item.category}
                        </td>
                        <td className="p-3.5 font-semibold text-[#13121E] tabular-nums">
                          ₹{item.unit_price}/{item.unit}
                        </td>
                        <td className="p-3.5 font-semibold text-[#13121E] tabular-nums">
                          {item.stock_qty} {item.unit}
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${
                              isInStock
                                ? "bg-emerald-500/10 text-[#059669] border border-emerald-500/25"
                                : "bg-rose-500/10 text-rose-600 border border-rose-500/25"
                            }`}
                          >
                            {isInStock ? "In Stock" : "Out of Stock"}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5 bg-slate-100/90 rounded-full p-0.5 border border-slate-200/90">
                            <button
                              type="button"
                              disabled={isBusy || item.stock_qty <= 0}
                              onClick={() => handleUpdateStock(item, -1)}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-600 hover:bg-white hover:text-[#13121E] disabled:opacity-40 transition-all cursor-pointer"
                              aria-label={`Decrease stock for ${item.name}`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleUpdateStock(item, 1)}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-600 hover:bg-white hover:text-[#4F46E5] disabled:opacity-40 transition-all cursor-pointer"
                              aria-label={`Increase stock for ${item.name}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Cash Counter (Mark Full or Partial Cash Paid) */}
        {activeTab === "cash" && (
          <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] overflow-hidden">
            <div className="p-5 border-b border-slate-200/75 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">
                  Cash Counter — Mark Cash Received
                </h3>
                <p className="text-xs text-slate-600">
                  Enter the full or partial cash amount handed at the counter and click the tick to settle Khata immediately
                </p>
              </div>
            </div>

            {cashNotice && (
              <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200/80 text-xs font-medium text-emerald-800">
                {cashNotice}
              </div>
            )}

            {customers.filter((c) => c.current_balance > 0).length === 0 ? (
              <div className="p-10 text-center text-slate-500 text-xs">
                🎉 No pending Khata cash dues right now — every customer account is settled!
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                    <tr>
                      <th className="p-3.5 font-semibold">Customer</th>
                      <th className="p-3.5 font-semibold">Total Due</th>
                      <th className="p-3.5 font-semibold">Cash Received (₹)</th>
                      <th className="p-3.5 font-semibold text-right">Confirm</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60">
                    {customers
                      .filter((c) => c.current_balance > 0)
                      .map((c) => {
                        const inputVal =
                          cashAmounts[c.id] ?? c.current_balance.toFixed(0);
                        const isBusy = recordingCashId === c.id;
                        return (
                          <tr
                            key={c.id}
                            className="hover:bg-emerald-50/35 transition-colors"
                          >
                            <td className="p-3.5">
                              <div className="font-semibold text-[#13121E]">
                                {c.name}
                              </div>
                              {c.phone && (
                                <div className="text-[11px] text-slate-500">
                                  {c.phone}
                                </div>
                              )}
                            </td>
                            <td className="p-3.5 font-bold text-rose-600 tabular-nums">
                              ₹{c.current_balance.toFixed(2)}
                            </td>
                            <td className="p-3.5">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="1"
                                  max={c.current_balance}
                                  step="1"
                                  value={inputVal}
                                  onChange={(e) =>
                                    setCashAmounts((prev) => ({
                                      ...prev,
                                      [c.id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#13121E] tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCashAmounts((prev) => ({
                                      ...prev,
                                      [c.id]: (c.current_balance / 2).toFixed(0),
                                    }))
                                  }
                                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium cursor-pointer"
                                >
                                  Half
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCashAmounts((prev) => ({
                                      ...prev,
                                      [c.id]: c.current_balance.toFixed(0),
                                    }))
                                  }
                                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium cursor-pointer"
                                >
                                  Full
                                </button>
                              </div>
                            </td>
                            <td className="p-3.5 text-right">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRecordCashPayment(c)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                              >
                                <Check weight="bold" className="w-3.5 h-3.5" />
                                <span>{isBusy ? "Saving..." : "Paid Cash"}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
