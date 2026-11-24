"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mic, ArrowRight, ShieldCheck, Cpu, Database, Volume2, Sparkles, CheckCircle2, ChevronRight, Play, RefreshCw } from "lucide-react";

const SAMPLE_VOICE_DEMOS = [
  {
    title: "Diwali Festive Split-Pay",
    audioTranscript: "भैया, 2 किलो बेसन, 1 किलो देसी घी और 1 किलो काजू दिवाली के लिए उधार पे भेज देना।",
    translation: "Bhaiya, send 2kg besan, 1kg desi ghee, and 1kg cashews for Diwali on credit.",
    customer: "Ramesh Kumar (Telegram #1001)",
    existingDebt: "₹650.00",
    creditLimit: "₹1,500.00",
    orderTotal: "₹1,730.00",
    outcome: "Split Counter-Offer: ₹810 on Udhaar + ₹920 on Razorpay UPI",
    bandMessages: [
      { sender: "Customer Voice Agent", text: "Order proposal: 2kg Besan, 1kg Ghee, 1kg Cashews. Requested: 100% Udhaar." },
      { sender: "Merchant Co-Pilot (Lyzr + Finch)", text: "Evaluated limit: ₹1,500 ceiling. Existing balance ₹650. Total ₹1,730 exceeds headroom by ₹880. Emitted COUNTER_OFFER." },
      { sender: "Ledger Settlement Agent", text: "Generated Razorpay Test UPI Link for ₹920. Prepared pending credit entry for ₹810." }
    ]
  },
  {
    title: "Instant UPI Order",
    audioTranscript: "bhaiya ek packet Tata Salt aur 2 litre Fortune oil online pay karunga QR bhej do",
    translation: "Bhaiya, 1 packet Tata Salt and 2L Fortune oil, will pay online, send QR.",
    customer: "Priya Sharma (Telegram #1002)",
    existingDebt: "₹0.00",
    creditLimit: "₹1,500.00",
    orderTotal: "₹298.00",
    outcome: "Instant Razorpay Link Generated (Zero Udhaar Risk)",
    bandMessages: [
      { sender: "Customer Voice Agent", text: "Order proposal: 1x Tata Salt, 2L Fortune Oil. Payment: razorpay_test." },
      { sender: "Merchant Co-Pilot (Lyzr + Finch)", text: "Stock verified (Salt: 90, Oil: 45). Approved with zero credit risk." },
      { sender: "Ledger Settlement Agent", text: "Generated Razorpay Checkout Link for ₹298.00." }
    ]
  },
  {
    title: "Regular Bahi-Khata Credit",
    audioTranscript: "aadha kilo toor dal aur ek kilo cheeni khate mein likh do kal subah",
    translation: "Put 500g toor dal and 1kg sugar in my ledger account for tomorrow morning.",
    customer: "Manjunath Gowda (Telegram #1003)",
    existingDebt: "₹450.00",
    creditLimit: "₹3,000.00",
    orderTotal: "₹128.50",
    outcome: "Approved on Udhaar (Awaiting Vendor 1-Tap Sign-off)",
    bandMessages: [
      { sender: "Customer Voice Agent", text: "Order proposal: 500g Toor Dal, 1kg Sugar. Requested: Udhaar." },
      { sender: "Merchant Co-Pilot (Lyzr + Finch)", text: "New balance ₹578.50 <= ₹3,000 limit. ORDER_AGREED emitted to BAND." },
      { sender: "Ledger Settlement Agent", text: "Pending credit entry recorded. Telegram 1-tap card dispatched to vendor." }
    ]
  }
];

export default function LandingPage() {
  const [activeDemoIndex, setActiveDemoIndex] = useState(0);
  const activeDemo = SAMPLE_VOICE_DEMOS[activeDemoIndex];
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);

  const handleSimulateAudio = () => {
    setIsPlayingAudio(true);
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(activeDemo.audioTranscript);
      utterance.lang = "hi-IN";
      utterance.rate = 0.95;
      utterance.onend = () => setIsPlayingAudio(false);
      utterance.onerror = () => setIsPlayingAudio(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => setIsPlayingAudio(false), 2000);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-zinc-950 text-zinc-100 antialiased selection:bg-amber-500/20 selection:text-amber-400">
      {/* Navigation */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <span className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse"></span>
              दुकान साथी <span className="text-xs font-normal text-zinc-400 border border-zinc-800 rounded px-1.5 py-0.5">Dukaan Saathi</span>
            </span>
          </div>

          <nav className="flex items-center space-x-6">
            <div className="hidden md:flex items-center space-x-2 text-xs text-zinc-400">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
              <span>Diwali Festiverse 2026</span>
            </div>
            <Link
              href="/dashboard"
              className="px-4 py-2 text-sm font-medium bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg transition-colors flex items-center gap-1.5 hover-lift"
            >
              Open Vendor Console
              <ArrowRight className="w-4 h-4" />
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="pt-20 pb-16 px-6 max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400 text-xs font-medium mb-8">
          <Sparkles className="w-3.5 h-3.5" />
          Voice Track: Listen & Act • Multi-Agent Kirana Co-Pilot
        </div>

        <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-white max-w-4xl mx-auto leading-tight mb-6">
          Speak your order. <br className="hidden md:inline" />
          The shop&apos;s agents handle the bill and the bahi-khata.
        </h1>

        <p className="text-lg md:text-xl text-zinc-400 max-w-2xl mx-auto leading-relaxed mb-10">
          Indian kiranas lose ₹25,000 every month in forgotten credit. Dukaan Saathi turns Telegram Indic voice notes into verified carts, negotiates credit headroom via BAND, and keeps a mathematically deterministic ledger.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/dashboard"
            className="w-full sm:w-auto px-6 py-3.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold rounded-xl transition-all flex items-center justify-center gap-2 hover-lift shadow-lg shadow-amber-500/20"
          >
            Launch Live Vendor Console
            <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto px-6 py-3.5 border border-zinc-800 hover:border-zinc-700 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-300 font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            View Public GitHub Repo
          </a>
        </div>
      </section>

      {/* Interactive Hero Product Frame */}
      <section className="px-6 pb-24 max-w-6xl mx-auto w-full">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6 md:p-8 amber-glow">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800/80 pb-6 mb-8">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                Interactive Multi-Agent Simulator
              </div>
              <h2 className="text-xl font-bold text-white">Experience Indic Voice Ordering in Action</h2>
            </div>
            
            {/* Scenario Switcher Tabs */}
            <div className="flex items-center gap-2 bg-zinc-950 p-1.5 rounded-xl border border-zinc-800">
              {SAMPLE_VOICE_DEMOS.map((demo, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveDemoIndex(idx)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                    activeDemoIndex === idx
                      ? "bg-zinc-800 text-white shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {demo.title}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Left Column: Voice Note Player & Customer View */}
            <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-amber-400" />
                    Incoming Telegram Voice Note (.oga)
                  </span>
                  <span>{activeDemo.customer}</span>
                </div>

                <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950 space-y-3">
                  <p className="text-base text-zinc-100 font-medium italic">
                    &ldquo;{activeDemo.audioTranscript}&rdquo;
                  </p>
                  <p className="text-xs text-zinc-400 border-t border-zinc-900 pt-2">
                    <span className="text-zinc-500">English translation:</span> {activeDemo.translation}
                  </p>
                  
                  <button
                    onClick={handleSimulateAudio}
                    disabled={isPlayingAudio}
                    className="w-full mt-2 py-2 px-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-medium rounded-lg border border-zinc-800 flex items-center justify-center gap-2 transition-colors"
                  >
                    <Volume2 className={`w-3.5 h-3.5 ${isPlayingAudio ? "text-amber-400 animate-pulse" : ""}`} />
                    {isPlayingAudio ? "Playing Indic Voice..." : "Hear Spoken Audio (Soundbox TTS)"}
                  </button>
                </div>

                {/* Customer Account Summary */}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60">
                    <span className="text-zinc-500 block mb-0.5">Existing Udhaar</span>
                    <span className="font-semibold text-zinc-200 tabular-nums">{activeDemo.existingDebt}</span>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60">
                    <span className="text-zinc-500 block mb-0.5">Credit Ceiling</span>
                    <span className="font-semibold text-emerald-400 tabular-nums">{activeDemo.creditLimit}</span>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-300 text-xs flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span>{activeDemo.outcome}</span>
              </div>
            </div>

            {/* Right Column: Live BAND Agent Negotiation Bus */}
            <div className="lg:col-span-7 flex flex-col space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400 border-b border-zinc-800/80 pb-2">
                <span className="font-medium flex items-center gap-1.5 text-zinc-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping"></span>
                  BAND Real-Time Multi-Agent Room ({activeDemo.bandMessages.length} exchanges)
                </span>
                <span className="text-zinc-500 font-mono text-[11px]">room_id: dukaan-saathi-main</span>
              </div>

              <div className="space-y-3 font-mono text-xs">
                {activeDemo.bandMessages.map((msg, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/80 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-amber-400">{msg.sender}</span>
                      <span className="text-zinc-500">Step {idx + 1}</span>
                    </div>
                    <p className="text-zinc-300 font-sans text-xs leading-relaxed">{msg.text}</p>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Total Calculated: <strong className="text-white tabular-nums">{activeDemo.orderTotal}</strong></span>
                <Link
                  href="/dashboard"
                  className="text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1"
                >
                  Open Live Vendor Screen
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5-Sponsor Stack Grid */}
      <section className="py-16 px-6 max-w-6xl mx-auto border-t border-zinc-800/80">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h3 className="text-2xl font-bold text-white mb-2">Built With Official Hackathon Sponsors</h3>
          <p className="text-sm text-zinc-400">
            Dukaan Saathi uses each sponsor stack for its strongest native capability.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/30 hover-lift">
            <div className="font-bold text-white text-base mb-1">BAND</div>
            <div className="text-amber-400 text-xs font-semibold mb-2">$250 Cash Pool</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Agent-to-agent bi-directional negotiation, state sync, and persistent room messaging.
            </p>
          </div>

          <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/30 hover-lift">
            <div className="font-bold text-white text-base mb-1">Lyzr</div>
            <div className="text-amber-400 text-xs font-semibold mb-2">$250 Cash + Credits</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Powers the Merchant Co-Pilot Agent with guardrails for stock preservation and credit risk.
            </p>
          </div>

          <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/30 hover-lift">
            <div className="font-bold text-white text-base mb-1">Finch</div>
            <div className="text-amber-400 text-xs font-semibold mb-2">Best Use of Stack</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Reusable skills: <code className="text-zinc-300">indic-kirana-matcher</code> and <code className="text-zinc-300">udhaar-risk-calculator</code>.
            </p>
          </div>

          <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/30 hover-lift">
            <div className="font-bold text-white text-base mb-1">Agent37</div>
            <div className="text-amber-400 text-xs font-semibold mb-2">$200 Cash + Credits</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Cloud sandboxed hosting with public-ports HTTPS mapping for Telegram & Razorpay webhooks.
            </p>
          </div>

          <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/30 hover-lift">
            <div className="font-bold text-white text-base mb-1">AdaL</div>
            <div className="text-amber-400 text-xs font-semibold mb-2">AdaL Pro + Credits</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Generates the automated 2-minute demo video presentation for the jury submission.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-zinc-900 py-8 px-6 text-center text-xs text-zinc-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>© 2026 Dukaan Saathi • Diwali Festiverse Hackathon (Bengaluru)</p>
          <div className="flex items-center gap-4 text-zinc-400">
            <Link href="/dashboard" className="hover:text-white transition-colors">Vendor Console</Link>
            <span>•</span>
            <span className="text-zinc-500">Neon Postgres + NVIDIA NIM + Razorpay Test</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
