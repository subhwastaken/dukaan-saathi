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
    <div className="min-h-screen bg-[#05070e] text-slate-100 flex flex-col font-sans selection:bg-blue-500/20 selection:text-sky-400">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-[#05070e]/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <Link href="/" className="text-slate-400 hover:text-white transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-base">भैया किराना स्टोर</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                  Live Terminal
                </span>
              </div>
              <span className="text-xs text-slate-400">Indiranagar 100ft Road, Bengaluru</span>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {/* Soundbox toggle */}
            <button
              onClick={() => setSoundboxEnabled(!soundboxEnabled)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                soundboxEnabled
                  ? "border-blue-500/30 bg-blue-500/10 text-sky-400"
                  : "border-slate-800 bg-slate-900 text-slate-500"
              }`}
            >
              {soundboxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Soundbox Speaker: {soundboxEnabled ? "ON" : "OFF"}
            </button>

            <button
              onClick={fetchData}
              className="p-2 rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-white transition-colors"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="max-w-7xl mx-auto px-6 py-8 flex-1 w-full space-y-8">
        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/40">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Pending Approvals</span>
              <AlertTriangle className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-2xl font-bold text-white tabular-nums">{pendingCount} orders</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Awaiting 1-tap sign-off</span>
          </div>

          <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/40">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Total Outstanding Udhaar</span>
              <DollarSign className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-2xl font-bold text-rose-400 tabular-nums">₹{totalUdhaar.toFixed(2)}</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Deterministic Khata balance</span>
          </div>

          <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/40">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Today&apos;s Razorpay UPI</span>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold text-emerald-400 tabular-nums">₹{todayRazorpay.toFixed(2)}</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Instant test captures</span>
          </div>

          <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/40">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>BAND Multi-Agent Bus</span>
              <Activity className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-2xl font-bold text-white tabular-nums">3 Active Peers</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Buyer • Lyzr • Settlement</span>
          </div>
        </div>

        {/* Quick Voice Simulator Bar */}
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="h-8 w-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-sky-400 flex-shrink-0">
              <Mic className="w-4 h-4" />
            </div>
            <div className="flex-1 md:w-96">
              <input
                type="text"
                value={customTranscript}
                onChange={(e) => setCustomTranscript(e.target.value)}
                placeholder="Type or speak Indic order (e.g. 2 kilo cheeni...)"
                className="w-full bg-[#05070e] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto justify-end">
            <select
              value={customPayment}
              onChange={(e) => setCustomPayment(e.target.value)}
              className="bg-[#05070e] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none"
            >
              <option value="udhaar">Pay Later (Udhaar)</option>
              <option value="razorpay_test">Pay Now (Razorpay UPI)</option>
            </select>

            <button
              onClick={handleTriggerVoiceSimulation}
              disabled={isSimulating}
              className="px-4 py-1.5 bg-blue-500 hover:bg-sky-400 text-white font-medium text-xs rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {isSimulating ? "Negotiating..." : "Simulate Spoken Voice Note"}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center space-x-2 border-b border-slate-800 pb-2">
          <button
            onClick={() => setActiveTab("orders")}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === "orders" ? "bg-zinc-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Approval Queue ({orders.length})
          </button>
          <button
            onClick={() => setActiveTab("band")}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === "band" ? "bg-zinc-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            BAND Live Multi-Agent Log
          </button>
          <button
            onClick={() => setActiveTab("ledger")}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === "ledger" ? "bg-zinc-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Kirana Khata ({customers.length})
          </button>
          <button
            onClick={() => setActiveTab("catalog")}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === "catalog" ? "bg-zinc-800 text-white" : "text-slate-400 hover:text-slate-200"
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
                <div className="p-8 text-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl">
                  No orders recorded yet. Click &quot;Simulate Spoken Voice Note&quot; above to create one.
                </div>
              ) : (
                orders.map((o) => (
                  <div
                    key={o.id}
                    onClick={() => setSelectedOrder(o)}
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      selectedOrder?.id === o.id
                        ? "border-blue-500/50 bg-slate-900/80 shadow-md"
                        : "border-slate-800/80 bg-slate-900/30 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-semibold text-white text-sm">Order #{o.id}</span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase ${
                        o.status === "awaiting_approval" ? "bg-blue-500/10 text-sky-400 border border-blue-500/20" :
                        o.status === "counter_offered" ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" :
                        o.status === "paid" || o.status === "on_credit" ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                        "bg-zinc-800 text-slate-400"
                      }`}>
                        {o.status.replace("_", " ")}
                      </span>
                    </div>

                    <div className="text-xs text-slate-400 mb-2 truncate">
                      👤 {o.customer_name} • 📞 {o.customer_phone}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800/60">
                      <span className="text-slate-500">Total: <strong className="text-slate-200 tabular-nums">₹{o.total_amount.toFixed(2)}</strong></span>
                      <span className="text-slate-500 font-mono text-[11px]">{o.created_at ? new Date(o.created_at).toLocaleTimeString() : ""}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Selected Order Detail & 1-Tap Action */}
            <div className="lg:col-span-7">
              {selectedOrder ? (
                <div className="p-6 rounded-2xl border border-slate-800 bg-slate-900/50 space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <div>
                      <h3 className="font-bold text-white text-lg">Order #{selectedOrder.id} Review</h3>
                      <p className="text-xs text-slate-400">{selectedOrder.customer_name} • Telegram ID: {selectedOrder.customer_id}</p>
                    </div>

                    {/* 1-Tap Action Buttons */}
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleApprove(selectedOrder.id)}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <Check className="w-4 h-4" />
                        Approve (स्वीकारें)
                      </button>
                      <button
                        onClick={() => handleReject(selectedOrder.id)}
                        className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <X className="w-4 h-4" />
                        Reject
                      </button>
                    </div>
                  </div>

                  {/* Transcript quote */}
                  <div className="p-3.5 rounded-xl border border-slate-800/80 bg-[#05070e] text-xs">
                    <span className="text-slate-500 block text-[11px] mb-1">Spoken Voice Transcript:</span>
                    <p className="text-slate-200 font-medium italic">&ldquo;{selectedOrder.raw_transcript}&rdquo;</p>
                  </div>

                  {/* Matched items table */}
                  <div>
                    <span className="text-xs font-semibold text-slate-300 block mb-2">Finch Matched Line Items:</span>
                    <div className="rounded-xl border border-slate-800 overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#05070e] text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="p-2.5">Item</th>
                            <th className="p-2.5">Qty</th>
                            <th className="p-2.5">Rate</th>
                            <th className="p-2.5 text-right">Line Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60">
                          {selectedOrder.items && selectedOrder.items.map((item, idx) => (
                            <tr key={idx} className="hover:bg-[#05070e]/40">
                              <td className="p-2.5 font-medium text-slate-200">{item.name}</td>
                              <td className="p-2.5 text-slate-400 tabular-nums">{item.qty} {item.unit}</td>
                              <td className="p-2.5 text-slate-400 tabular-nums">₹{item.unit_price}</td>
                              <td className="p-2.5 text-right font-semibold text-white tabular-nums">₹{item.line_total.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Payment Breakdown Card */}
                  <div className="grid grid-cols-3 gap-3 p-4 rounded-xl border border-slate-800 bg-[#05070e] text-xs">
                    <div>
                      <span className="text-slate-500 block">Total Bill</span>
                      <span className="font-bold text-white text-base tabular-nums">₹{selectedOrder.total_amount.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Udhaar Added</span>
                      <span className="font-bold text-sky-400 text-base tabular-nums">₹{selectedOrder.udhaar_amount.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Upfront UPI</span>
                      <span className="font-bold text-emerald-400 text-base tabular-nums">₹{selectedOrder.upfront_razorpay_amount.toFixed(2)}</span>
                    </div>
                  </div>

                  {/* Razorpay Simulation Button if upfront amount exists */}
                  {selectedOrder.upfront_razorpay_amount > 0 && selectedOrder.status !== "paid" && (
                    <div className="p-3.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex items-center justify-between text-xs">
                      <div className="space-y-0.5">
                        <span className="font-medium text-emerald-400 block">Razorpay Test Mode Link Active</span>
                        <span className="text-slate-400 text-[11px]">{selectedOrder.razorpay_payment_link_url || "https://rzp.io/i/test_mock"}</span>
                      </div>
                      <button
                        onClick={() => handleSimulatePayment(selectedOrder.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-medium text-xs transition-colors"
                      >
                        Simulate Customer Paid UPI
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-12 text-center text-slate-500 text-xs border border-slate-800 rounded-xl">
                  Select an order on the left to inspect.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: BAND Live Multi-Agent Log */}
        {activeTab === "band" && (
          <div className="p-6 rounded-2xl border border-slate-800 bg-slate-900/40 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-white text-base">BAND Autonomous Message Bus</h3>
                <p className="text-xs text-slate-400">Chronological peer-to-peer exchange history for Order #{selectedOrder?.id || "Selected"}</p>
              </div>
              <span className="font-mono text-xs text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded border border-emerald-500/20">
                room: dukaan-saathi-kirana-main
              </span>
            </div>

            <div className="space-y-3 font-mono text-xs">
              {bandMessages.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  No BAND messages yet for this order. Run a voice simulation to see live exchanges.
                </div>
              ) : (
                bandMessages.map((msg, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-800 bg-[#05070e] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sky-400">{msg.sender}</span>
                        <span className="text-slate-500">➔</span>
                        <span className="font-medium text-slate-300">{msg.recipient}</span>
                      </div>
                      <span className="text-slate-500">{msg.type}</span>
                    </div>
                    <pre className="text-slate-300 bg-slate-900/80 p-2.5 rounded-lg overflow-x-auto text-[11px]">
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
          <div className="rounded-2xl border border-slate-800 overflow-hidden bg-slate-900/40">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white text-base">बही-खाता (Deterministic Customer Ledger)</h3>
                <p className="text-xs text-slate-400">Strictly computed via Python Decimal: Balance = Sum(Credits) - Sum(Payments)</p>
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="bg-[#05070e] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Telegram ID</th>
                  <th className="p-3">Language</th>
                  <th className="p-3">Credit Limit</th>
                  <th className="p-3">Current Udhaar</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#05070e]/40">
                    <td className="p-3 font-semibold text-white">{c.name}</td>
                    <td className="p-3 text-slate-400 font-mono">{c.telegram_id}</td>
                    <td className="p-3 text-slate-400 uppercase">{c.preferred_language}</td>
                    <td className="p-3 text-slate-300 tabular-nums">₹{c.credit_limit.toFixed(2)}</td>
                    <td className="p-3 font-bold text-rose-400 tabular-nums">₹{c.current_balance.toFixed(2)}</td>
                    <td className="p-3 text-right">
                      <button
                        onClick={() => handleDraftReminder(c.id)}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-slate-200 text-xs font-medium transition-colors"
                      >
                        Draft Reminder
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Reminder Draft Display Modal / Card */}
            {reminderDraft && (
              <div className="p-4 border-t border-slate-800 bg-[#05070e] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-sky-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Vendor-Approved Polite Diwali Reminder Draft:
                  </span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(reminderDraft.text);
                      alert("Copied draft to clipboard!");
                    }}
                    className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Message
                  </button>
                </div>
                <p className="p-3 rounded-lg border border-slate-800 bg-slate-900 text-xs text-slate-200">
                  {reminderDraft.text}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Kirana Catalog */}
        {activeTab === "catalog" && (
          <div className="rounded-2xl border border-slate-800 overflow-hidden bg-slate-900/40">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white text-base">Kirana Catalog & Indic Phonetic Aliases</h3>
                <p className="text-xs text-slate-400">Database read-only prices enforced by Finch indic-kirana-matcher</p>
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="bg-[#05070e] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Product Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Unit Rate</th>
                  <th className="p-3">Stock</th>
                  <th className="p-3">Phonetic Aliases</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {catalog.slice(0, 15).map((item) => (
                  <tr key={item.id} className="hover:bg-[#05070e]/40">
                    <td className="p-3 font-mono text-slate-400 text-[11px]">{item.sku_code}</td>
                    <td className="p-3 font-semibold text-white">{item.name}</td>
                    <td className="p-3 text-slate-400">{item.category}</td>
                    <td className="p-3 font-semibold text-slate-200 tabular-nums">₹{item.unit_price}/{item.unit}</td>
                    <td className="p-3 text-emerald-400 tabular-nums">{item.stock_qty}</td>
                    <td className="p-3 text-slate-400 text-[11px]">
                      {item.aliases && item.aliases.slice(0, 4).join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
