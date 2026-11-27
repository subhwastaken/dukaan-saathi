"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { 
  ArrowLeft, Check, X, Volume2, VolumeX, Mic, RefreshCw, Send,
  AlertTriangle, ShieldCheck, DollarSign, Users, Package, Activity,
  Sparkles, ExternalLink, Copy
} from "lucide-react";

interface OrderItem {
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
  line_total: number;
  confidence?: number;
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
  razorpay_payment_link_url?: string;
  created_at: string;
}

interface Customer {
  id: number;
  name: string;
  phone: string;
  telegram_id: string;
  credit_limit: number;
  current_balance: number;
  available_credit: number;
  preferred_language: string;
}

interface BandMessage {
  id: number;
  sender: string;
  recipient: string;
  type: string;
  payload: any;
  timestamp: string;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

export default function VendorDashboard() {
  const [activeTab, setActiveTab] = useState<"orders" | "band" | "ledger" | "catalog">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [bandMessages, setBandMessages] = useState<BandMessage[]>([]);
  const [soundboxEnabled, setSoundboxEnabled] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);
  const [reminderDraft, setReminderDraft] = useState<{ customerId: number; text: string } | null>(null);

  // Quick Voice Simulator state
  const [customTranscript, setCustomTranscript] = useState("भैया, 2 किलो चीनी और 1 लीटर तेल उधार पे लिख लो");
  const [customLanguage, setCustomLanguage] = useState("hi");
  const [customPayment, setCustomPayment] = useState("udhaar");

  // Fetch initial data
  const fetchData = async () => {
    try {
      const [ordersRes, custRes, catRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/orders`).then(r => r.ok ? r.json() : []),
        fetch(`${BACKEND_URL}/api/customers`).then(r => r.ok ? r.json() : []),
        fetch(`${BACKEND_URL}/api/catalog`).then(r => r.ok ? r.json() : [])
      ]);
      setOrders(ordersRes);
      setCustomers(custRes);
      setCatalog(catRes);
      if (ordersRes.length > 0 && !selectedOrder) {
        setSelectedOrder(ordersRes[0]);
      }
    } catch (e) {
      console.warn("Backend not yet running or using mock fallback:", e);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 4000);
    return () => clearInterval(interval);
  }, []);

  // Fetch BAND messages when selected order changes
  useEffect(() => {
    if (selectedOrder) {
      fetch(`${BACKEND_URL}/api/orders/${selectedOrder.id}`)
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (data && data.band_negotiation_history) {
            setBandMessages(data.band_negotiation_history);
          }
        })
        .catch(() => {});
    }
  }, [selectedOrder]);

  const speakSoundbox = (text: string, lang = "hi-IN") => {
    if (!soundboxEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  };

  const handleApprove = async (orderId: number) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/orders/${orderId}/approve`, { method: "POST" });
      if (res.ok) {
        speakSoundbox(`ऑर्डर स्वीकार किया। उधारी खाते में जोड़ा गया।`);
        fetchData();
      }
    } catch (e) {
      alert("Error approving order");
    }
  };

  const handleReject = async (orderId: number) => {
    try {
      await fetch(`${BACKEND_URL}/api/orders/${orderId}/reject`, { method: "POST" });
      fetchData();
    } catch (e) {
      alert("Error rejecting order");
    }
  };

  const handleSimulatePayment = async (orderId: number) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/orders/${orderId}/simulate-razorpay-paid`, { method: "POST" });
      if (res.ok) {
        speakSoundbox(`Razorpay par payment prapt hua.`);
        fetchData();
      }
    } catch (e) {
      alert("Error simulating payment");
    }
  };

  const handleTriggerVoiceSimulation = async () => {
    setIsSimulating(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/orders/simulate-voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: 1,
          transcript: customTranscript,
          language: customLanguage,
          payment_preference: customPayment
        })
      });
      if (res.ok) {
        const data = await res.json();
        speakSoundbox("नया वॉइस ऑर्डर प्राप्त हुआ।");
        fetchData();
        setSelectedOrder(data);
      }
    } catch (e) {
      alert("Error running voice simulation");
    } finally {
      setIsSimulating(false);
    }
  };

  const handleDraftReminder = async (custId: number) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/customers/${custId}/reminder-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferred_language: "hi" })
      });
      if (res.ok) {
        const data = await res.json();
        setReminderDraft({ customerId: custId, text: data.draft_text });
      }
    } catch (e) {
      alert("Error drafting reminder");
    }
  };

  // KPI Calculations
  const pendingCount = orders.filter(o => o.status === "awaiting_approval" || o.status === "counter_offered").length;
  const totalUdhaar = customers.reduce((sum, c) => sum + (c.current_balance || 0), 0);
  const paidOrders = orders.filter(o => o.status === "paid" || o.status === "partially_paid_on_credit");
  const todayRazorpay = paidOrders.reduce((sum, o) => sum + (o.upfront_razorpay_amount || o.total_amount), 0);

  return (
    <div className="min-h-screen relative overflow-x-clip bg-gradient-to-br from-[#FAFCFF] via-[#F2F6FE] to-[#E8EFFC] text-[#13121E] flex flex-col font-sans selection:bg-indigo-500/15 selection:text-indigo-700">
      {/* Subtle Sarvam-inspired ambient radial glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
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
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#13121E] text-base tracking-tight">भैया किराना स्टोर</span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-[#059669] border border-emerald-500/25 font-semibold inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" />
                  Live Terminal
                </span>
              </div>
              <span className="text-xs text-slate-500">Indiranagar 100ft Road, Bengaluru</span>
            </div>
          </div>

          <div className="flex items-center space-x-2.5">
            {/* Soundbox toggle */}
            <button
              onClick={() => setSoundboxEnabled(!soundboxEnabled)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition-all shadow-xs ${
                soundboxEnabled
                  ? "border-indigo-200/90 bg-indigo-50/90 text-[#4F46E5] hover:bg-indigo-100/80"
                  : "border-slate-200/90 bg-white/80 text-slate-500 hover:text-slate-700"
              }`}
            >
              {soundboxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Soundbox Speaker: {soundboxEnabled ? "ON" : "OFF"}
            </button>

            <button
              onClick={fetchData}
              className="w-9 h-9 rounded-full border border-slate-200/80 bg-white/80 text-slate-600 hover:text-[#4F46E5] hover:border-indigo-200 hover:bg-white shadow-xs flex items-center justify-center transition-all"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="relative z-10 max-w-7xl mx-auto px-6 py-8 flex-1 w-full space-y-7">
        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(249,115,22,0.14)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Pending Approvals</span>
              <span className="w-8 h-8 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-[#F97316]">
                <AlertTriangle className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#13121E] tabular-nums tracking-tight">{pendingCount} orders</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Awaiting 1-tap sign-off</span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(244,63,94,0.12)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Total Outstanding Udhaar</span>
              <span className="w-8 h-8 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600">
                <DollarSign className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-rose-600 tabular-nums tracking-tight">₹{totalUdhaar.toFixed(2)}</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Deterministic Khata balance</span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(5,150,105,0.14)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>Today&apos;s Razorpay UPI</span>
              <span className="w-8 h-8 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-[#059669]">
                <ShieldCheck className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#059669] tabular-nums tracking-tight">₹{todayRazorpay.toFixed(2)}</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Instant test captures</span>
          </div>

          <div className="p-5 rounded-[24px] bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] hover:shadow-[0_16px_40px_-12px_rgba(79,70,229,0.15)] transition-all">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-3">
              <span>BAND Multi-Agent Bus</span>
              <span className="w-8 h-8 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-[#4F46E5]">
                <Activity className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-[#13121E] tabular-nums tracking-tight">3 Active Peers</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Buyer • Lyzr • Settlement</span>
          </div>
        </div>

        {/* Quick Voice Simulator Bar */}
        <div className="p-4 rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] flex flex-col md:flex-row items-center justify-between gap-3.5">
          <div className="flex items-center gap-3 w-full md:w-auto flex-1">
            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-[#4F46E5] to-[#2563EB] flex items-center justify-center text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)] flex-shrink-0">
              <Mic className="w-4 h-4" />
            </div>
            <div className="flex-1 max-w-xl">
              <input
                type="text"
                value={customTranscript}
                onChange={(e) => setCustomTranscript(e.target.value)}
                placeholder="Type or speak Indic order (e.g. 2 kilo cheeni...)"
                className="w-full bg-white/95 border border-slate-200/90 rounded-full px-4 py-2 text-xs text-[#13121E] placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 shadow-xs transition-all"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
            <select
              value={customPayment}
              onChange={(e) => setCustomPayment(e.target.value)}
              className="bg-white/95 border border-slate-200/90 rounded-full px-3.5 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 shadow-xs"
            >
              <option value="udhaar">Pay Later (Udhaar)</option>
              <option value="razorpay_test">Pay Now (Razorpay UPI)</option>
            </select>

            <button
              onClick={handleTriggerVoiceSimulation}
              disabled={isSimulating}
              className="px-4 py-2 rounded-full bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] text-white font-semibold text-xs shadow-[0_8px_20px_-6px_rgba(37,99,235,0.5)] transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {isSimulating ? "Negotiating..." : "Simulate Spoken Voice Note"}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-full bg-white/75 backdrop-blur-md border border-white/90 shadow-[0_10px_28px_-12px_rgba(30,32,51,0.08)]">
          <button
            onClick={() => setActiveTab("orders")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all ${
              activeTab === "orders"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Approval Queue ({orders.length})
          </button>
          <button
            onClick={() => setActiveTab("band")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all ${
              activeTab === "band"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            BAND Live Multi-Agent Log
          </button>
          <button
            onClick={() => setActiveTab("ledger")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all ${
              activeTab === "ledger"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Kirana Khata ({customers.length})
          </button>
          <button
            onClick={() => setActiveTab("catalog")}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all ${
              activeTab === "catalog"
                ? "bg-[#4F46E5] text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45)]"
                : "text-slate-600 hover:text-[#13121E] hover:bg-white/80"
            }`}
          >
            Kirana Catalog ({catalog.length} SKUs)
          </button>
        </div>

        {/* Tab 1: Orders Approval Queue */}
        {activeTab === "orders" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Orders List */}
            <div className="lg:col-span-5 space-y-3">
              {orders.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs border border-dashed border-indigo-200/80 bg-white/60 backdrop-blur-sm rounded-[24px]">
                  No orders recorded yet. Click &quot;Simulate Spoken Voice Note&quot; above to create one.
                </div>
              ) : (
                orders.map((o) => (
                  <div
                    key={o.id}
                    onClick={() => setSelectedOrder(o)}
                    className={`p-4 rounded-2xl border cursor-pointer transition-all backdrop-blur-md ${
                      selectedOrder?.id === o.id
                        ? "border-indigo-400/80 bg-white/95 shadow-[0_12px_32px_-10px_rgba(79,70,229,0.18)] ring-1 ring-indigo-500/15"
                        : "border-white/90 bg-white/70 hover:bg-white/90 hover:border-indigo-200/80 shadow-[0_8px_24px_-12px_rgba(30,32,51,0.07)]"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-[#13121E] text-sm">Order #{o.id}</span>
                      <span className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full uppercase tracking-wide ${
                        o.status === "awaiting_approval" ? "bg-orange-500/10 text-[#D97706] border border-orange-500/25" :
                        o.status === "counter_offered" ? "bg-rose-500/10 text-rose-600 border border-rose-500/25" :
                        o.status === "paid" || o.status === "on_credit" ? "bg-emerald-500/10 text-[#059669] border border-emerald-500/25" :
                        "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}>
                        {o.status.replace("_", " ")}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 mb-2.5 truncate">
                      👤 {o.customer_name} • 📞 {o.customer_phone}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-2.5 border-t border-slate-200/70">
                      <span className="text-slate-500">Total: <strong className="text-[#13121E] tabular-nums">₹{o.total_amount.toFixed(2)}</strong></span>
                      <span className="text-slate-400 font-mono text-[11px]">{o.created_at ? new Date(o.created_at).toLocaleTimeString() : ""}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Selected Order Detail & 1-Tap Action */}
            <div className="lg:col-span-7">
              {selectedOrder ? (
                <div className="p-6 rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/75 pb-4">
                    <div>
                      <h3 className="font-bold text-[#13121E] text-lg tracking-tight">Order #{selectedOrder.id} Review</h3>
                      <p className="text-xs text-slate-600">{selectedOrder.customer_name} • Telegram ID: {selectedOrder.customer_id}</p>
                    </div>

                    {/* 1-Tap Action Buttons */}
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleApprove(selectedOrder.id)}
                        className="px-4 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-[0_6px_16px_-4px_rgba(5,150,105,0.4)] transition-all"
                      >
                        <Check className="w-4 h-4" />
                        Approve (स्वीकारें)
                      </button>
                      <button
                        onClick={() => handleReject(selectedOrder.id)}
                        className="px-4 py-2 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 hover:border-rose-200 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all"
                      >
                        <X className="w-4 h-4" />
                        Reject
                      </button>
                    </div>
                  </div>

                  {/* Transcript quote */}
                  <div className="p-4 rounded-2xl border border-indigo-100/90 bg-indigo-50/45 text-xs">
                    <span className="text-[#4F46E5] font-semibold block text-[11px] mb-1">Spoken Voice Transcript:</span>
                    <p className="text-[#13121E] font-medium italic">&ldquo;{selectedOrder.raw_transcript}&rdquo;</p>
                  </div>

                  {/* Matched items table */}
                  <div>
                    <span className="text-xs font-semibold text-slate-700 block mb-2.5">Finch Matched Line Items:</span>
                    <div className="rounded-2xl border border-slate-200/80 bg-white/90 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                          <tr>
                            <th className="p-3 font-semibold">Item</th>
                            <th className="p-3 font-semibold">Qty</th>
                            <th className="p-3 font-semibold">Rate</th>
                            <th className="p-3 font-semibold text-right">Line Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {selectedOrder.items && selectedOrder.items.map((item, idx) => (
                            <tr key={idx} className="hover:bg-indigo-50/35 transition-colors">
                              <td className="p-3 font-semibold text-[#13121E]">{item.name}</td>
                              <td className="p-3 text-slate-600 tabular-nums">{item.qty} {item.unit}</td>
                              <td className="p-3 text-slate-600 tabular-nums">₹{item.unit_price}</td>
                              <td className="p-3 text-right font-bold text-[#13121E] tabular-nums">₹{item.line_total.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Payment Breakdown Card */}
                  <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl border border-slate-200/80 bg-[#F7FAFF] text-xs">
                    <div>
                      <span className="text-slate-500 block mb-0.5">Total Bill</span>
                      <span className="font-bold text-[#13121E] text-base tabular-nums">₹{selectedOrder.total_amount.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">Udhaar Added</span>
                      <span className="font-bold text-[#D97706] text-base tabular-nums">₹{selectedOrder.udhaar_amount.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">Upfront UPI</span>
                      <span className="font-bold text-[#059669] text-base tabular-nums">₹{selectedOrder.upfront_razorpay_amount.toFixed(2)}</span>
                    </div>
                  </div>

                  {/* Razorpay Simulation Button if upfront amount exists */}
                  {selectedOrder.upfront_razorpay_amount > 0 && selectedOrder.status !== "paid" && (
                    <div className="p-4 rounded-2xl border border-emerald-200/90 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <span className="font-semibold text-[#059669] block">Razorpay Test Mode Link Active</span>
                        <span className="text-slate-600 text-[11px]">{selectedOrder.razorpay_payment_link_url || "https://rzp.io/i/test_mock"}</span>
                      </div>
                      <button
                        onClick={() => handleSimulatePayment(selectedOrder.id)}
                        className="px-4 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-full font-semibold text-xs shadow-[0_6px_16px_-4px_rgba(5,150,105,0.35)] transition-all"
                      >
                        Simulate Customer Paid UPI
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-12 text-center text-slate-500 text-xs bg-white/70 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.06)] rounded-[24px]">
                  Select an order on the left to inspect.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: BAND Live Multi-Agent Log */}
        {activeTab === "band" && (
          <div className="p-6 rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/75 pb-4">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">BAND Autonomous Message Bus</h3>
                <p className="text-xs text-slate-600">Chronological peer-to-peer exchange history for Order #{selectedOrder?.id || "Selected"}</p>
              </div>
              <span className="font-mono text-xs text-[#059669] bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/25 font-medium">
                room: dukaan-saathi-kirana-main
              </span>
            </div>

            <div className="space-y-3 font-mono text-xs">
              {bandMessages.length === 0 ? (
                <div className="p-8 text-center text-slate-500 font-sans">
                  No BAND messages yet for this order. Run a voice simulation to see live exchanges.
                </div>
              ) : (
                bandMessages.map((msg, idx) => (
                  <div key={idx} className="p-4 rounded-2xl border border-slate-200/80 bg-white/90 shadow-xs space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#4F46E5]">{msg.sender}</span>
                        <span className="text-slate-400">➔</span>
                        <span className="font-semibold text-[#13121E]">{msg.recipient}</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-100 text-[10px] font-semibold">
                        {msg.type}
                      </span>
                    </div>
                    <pre className="text-slate-700 bg-[#F4F7FE] border border-slate-200/70 p-3 rounded-xl overflow-x-auto text-[11px]">
                      {JSON.stringify(msg.payload, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Bahi-Khata Ledger */}
        {activeTab === "ledger" && (
          <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] overflow-hidden">
            <div className="p-5 border-b border-slate-200/75 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">बही-खाता (Deterministic Customer Ledger)</h3>
                <p className="text-xs text-slate-600">Strictly computed via Python Decimal: Balance = Sum(Credits) - Sum(Payments)</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                  <tr>
                    <th className="p-3.5 font-semibold">Customer</th>
                    <th className="p-3.5 font-semibold">Telegram ID</th>
                    <th className="p-3.5 font-semibold">Language</th>
                    <th className="p-3.5 font-semibold">Credit Limit</th>
                    <th className="p-3.5 font-semibold">Current Udhaar</th>
                    <th className="p-3.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-indigo-50/35 transition-colors">
                      <td className="p-3.5 font-semibold text-[#13121E]">{c.name}</td>
                      <td className="p-3.5 text-slate-500 font-mono">{c.telegram_id}</td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-100 text-[10px] font-semibold uppercase">
                          {c.preferred_language}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-700 tabular-nums">₹{c.credit_limit.toFixed(2)}</td>
                      <td className="p-3.5 font-bold text-rose-600 tabular-nums">₹{c.current_balance.toFixed(2)}</td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleDraftReminder(c.id)}
                          className="px-3.5 py-1.5 rounded-full bg-orange-500/10 hover:bg-orange-500/20 text-[#D97706] border border-orange-500/25 text-xs font-semibold transition-colors"
                        >
                          Draft Reminder
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Reminder Draft Display Modal / Card */}
            {reminderDraft && (
              <div className="p-5 border-t border-slate-200/80 bg-gradient-to-r from-indigo-50/70 via-white/85 to-orange-50/60 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#4F46E5] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                    Vendor-Approved Polite Diwali Reminder Draft:
                  </span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(reminderDraft.text);
                      alert("Copied draft to clipboard!");
                    }}
                    className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:text-[#4F46E5] hover:border-indigo-200 flex items-center gap-1 transition-all"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Message
                  </button>
                </div>
                <p className="p-3.5 rounded-2xl border border-slate-200/80 bg-white text-xs text-[#13121E] leading-relaxed shadow-xs">
                  {reminderDraft.text}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Kirana Catalog */}
        {activeTab === "catalog" && (
          <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/90 shadow-[0_12px_36px_-12px_rgba(30,32,51,0.08)] overflow-hidden">
            <div className="p-5 border-b border-slate-200/75 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-[#13121E] text-base tracking-tight">Kirana Catalog & Indic Phonetic Aliases</h3>
                <p className="text-xs text-slate-600">Database read-only prices enforced by Finch indic-kirana-matcher</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F7FE] text-slate-600 border-b border-slate-200/80">
                  <tr>
                    <th className="p-3.5 font-semibold">SKU</th>
                    <th className="p-3.5 font-semibold">Product Name</th>
                    <th className="p-3.5 font-semibold">Category</th>
                    <th className="p-3.5 font-semibold">Unit Rate</th>
                    <th className="p-3.5 font-semibold">Stock</th>
                    <th className="p-3.5 font-semibold">Phonetic Aliases</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60">
                  {catalog.slice(0, 15).map((item) => (
                    <tr key={item.id} className="hover:bg-indigo-50/35 transition-colors">
                      <td className="p-3.5 font-mono text-[#4F46E5] text-[11px] font-medium">{item.sku_code}</td>
                      <td className="p-3.5 font-semibold text-[#13121E]">{item.name}</td>
                      <td className="p-3.5 text-slate-600">{item.category}</td>
                      <td className="p-3.5 font-semibold text-[#13121E] tabular-nums">₹{item.unit_price}/{item.unit}</td>
                      <td className="p-3.5 font-semibold text-[#059669] tabular-nums">{item.stock_qty}</td>
                      <td className="p-3.5 text-slate-500 text-[11px]">
                        {item.aliases && item.aliases.slice(0, 4).join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
