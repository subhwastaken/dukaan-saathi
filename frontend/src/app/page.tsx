"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Mic,
  MicOff,
  Volume2,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  QrCode,
  CreditCard,
  Sparkles,
  RefreshCw,
  Send,
  X,
  ExternalLink,
  Play
} from "lucide-react";

interface MarketplaceItem {
  id: number;
  name: string;
  indicName: string;
  category: string;
  price: number;
  unit: string;
  icon: string;
}

interface CartItem {
  id: number;
  name: string;
  indicName: string;
  price: number;
  qty: number;
  unit: string;
}

const MARKETPLACE_ITEMS: MarketplaceItem[] = [
  { id: 1, name: "Madhur Pure Sugar", indicName: "चीनी (Sugar)", category: "Staples", price: 48.5, unit: "kg", icon: "🍬" },
  { id: 2, name: "Fortune Sunlite Sunflower Oil", indicName: "तेल (Oil)", category: "Oils", price: 145.0, unit: "litre", icon: "🛢️" },
  { id: 3, name: "Aashirvaad Shudh Chakki Atta", indicName: "आटा (Atta)", category: "Flour", price: 240.0, unit: "5kg", icon: "🌾" },
  { id: 4, name: "Maggi 2-Minute Masala Noodles", indicName: "मैगी (Maggi)", category: "Snacks", price: 14.0, unit: "pack", icon: "🍜" },
  { id: 5, name: "Tata Salt Vacuum Evaporated", indicName: "नमक (Salt)", category: "Staples", price: 28.0, unit: "kg", icon: "🧂" },
  { id: 6, name: "Amul Taaza Toned Milk", indicName: "दूध (Milk)", category: "Dairy", price: 27.0, unit: "500ml", icon: "🥛" },
  { id: 7, name: "Tata Tea Premium", indicName: "चाय पत्ती (Tea)", category: "Beverages", price: 110.0, unit: "250g", icon: "☕" },
  { id: 8, name: "Surf Excel Easy Wash", indicName: "सर्फ (Detergent)", category: "Household", price: 135.0, unit: "kg", icon: "🧼" },
];

const PRESET_VOICE_COMMANDS = [
  {
    label: "2 kg Sugar + 1 L Oil on Khata",
    indicText: "भैया 2 किलो चीनी और 1 लीटर तेल खाते में लिख लो",
    translation: "Bhaiya, note 2 kg sugar and 1 litre oil in my ledger",
    preference: "udhaar",
    items: [
      { id: 1, qty: 2 },
      { id: 2, qty: 1 }
    ]
  },
  {
    label: "1 Salt + 2 Maggi via UPI",
    indicText: "ek packet Tata Salt aur do packet Maggi online pay karunga",
    translation: "1 packet Tata Salt and 2 Maggi, will pay online",
    preference: "razorpay",
    items: [
      { id: 5, qty: 1 },
      { id: 4, qty: 2 }
    ]
  },
  {
    label: "5kg Atta + Milk + Tea",
    indicText: "5 kilo atta, ek dabba doodh aur ek packet chai patti",
    translation: "5 kg wheat flour, 1 milk pouch, and 1 tea pack",
    preference: "udhaar",
    items: [
      { id: 3, qty: 1 },
      { id: 6, qty: 1 },
      { id: 7, qty: 1 }
    ]
  }
];

export default function VoiceFirstLandingPage() {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [spokenTranscript, setSpokenTranscript] = useState("");
  const [activeSpeechStatus, setActiveSpeechStatus] = useState<string | null>(null);
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  
  // Checkout & Settlement States
  const [isRazorpayModalOpen, setIsRazorpayModalOpen] = useState(false);
  const [razorpaySuccess, setRazorpaySuccess] = useState(false);
  const [khataSuccess, setKhataSuccess] = useState(false);
  const [lastSettlementNote, setLastSettlementNote] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);

  // Soundbox speech synthesis helper
  const speakOutLoud = (text: string, lang = "hi-IN") => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 0.95;
      utterance.onstart = () => setIsPlayingAudio(true);
      utterance.onend = () => setIsPlayingAudio(false);
      utterance.onerror = () => setIsPlayingAudio(false);
      window.speechSynthesis.speak(utterance);
    }
  };

  // Live Browser Microphone Speech Recognition
  const toggleLiveMic = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }

    if (typeof window === "undefined") return;

    // Check for webkitSpeechRecognition
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Browser speech recognition not supported in this browser. Please use the 1-Tap Voice Presets below!");
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = "hi-IN";
      recognition.interimResults = true;
      recognition.continuous = false;

      recognition.onstart = () => {
        setIsListening(true);
        setActiveSpeechStatus("Listening... बोलिए (Speak in Hindi or English)");
      };

      recognition.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((result: any) => result[0].transcript)
          .join("");
        setSpokenTranscript(transcript);
      };

      recognition.onerror = (event: any) => {
        console.error("Speech recognition error:", event.error);
        setIsListening(false);
        setActiveSpeechStatus(null);
      };

      recognition.onend = () => {
        setIsListening(false);
        setActiveSpeechStatus(null);
        if (spokenTranscript) {
          processSpokenCommand(spokenTranscript);
        }
      };

      recognition.start();
    } catch (e) {
      console.error("Speech init error:", e);
      setIsListening(false);
    }
  };

  // Process voice input and populate cart
  const processSpokenCommand = async (transcript: string) => {
    setIsProcessingAI(true);
    setActiveSpeechStatus("NVIDIA NIM & Finch AI analyzing voice entities...");

    try {
      // Call backend voice simulation
      const res = await fetch("http://localhost:8000/api/orders/simulate-voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: 1,
          transcript: transcript,
          language: "hi",
          payment_preference: "udhaar"
        })
      });

      if (res.ok) {
        const data = await res.json();
        // Add extracted items to cart
        const newItems: CartItem[] = (data.items || []).map((i: any, idx: number) => ({
          id: idx + 10,
          name: i.name,
          indicName: i.indic_alias || i.name,
          price: i.unit_price || 50,
          qty: i.qty || 1,
          unit: i.unit || "item"
        }));

        setCart(prev => {
          const merged = [...prev];
          for (const item of newItems) {
            const existing = merged.find(m => m.name.toLowerCase() === item.name.toLowerCase());
            if (existing) {
              existing.qty += item.qty;
            } else {
              merged.push(item);
            }
          }
          return merged;
        });

        // Speak Soundbox audio confirmation out loud!
        const soundboxMsg = `नमस्ते, आपका ${data.total_amount || 200} रुपये का सामान कार्ट में जोड़ दिया गया है।`;
        speakOutLoud(soundboxMsg);
        setLastSettlementNote(soundboxMsg);
      } else {
        // Fallback local pattern matcher
        fallbackLocalCartAdd(transcript);
      }
    } catch {
      fallbackLocalCartAdd(transcript);
    } finally {
      setIsProcessingAI(false);
      setActiveSpeechStatus(null);
    }
  };

  const fallbackLocalCartAdd = (transcript: string) => {
    const lower = transcript.toLowerCase();
    const toAdd: CartItem[] = [];

    if (lower.includes("cheeni") || lower.includes("sugar") || lower.includes("चीनी")) {
      toAdd.push({ id: 1, name: "Madhur Pure Sugar", indicName: "चीनी (Sugar)", price: 48.5, qty: 2, unit: "kg" });
    }
    if (lower.includes("tel") || lower.includes("oil") || lower.includes("तेल")) {
      toAdd.push({ id: 2, name: "Fortune Sunlite Sunflower Oil", indicName: "तेल (Oil)", price: 145.0, qty: 1, unit: "litre" });
    }
    if (lower.includes("atta") || lower.includes("आटा")) {
      toAdd.push({ id: 3, name: "Aashirvaad Shudh Chakki Atta", indicName: "आटा (Atta)", price: 240.0, qty: 1, unit: "5kg" });
    }
    if (lower.includes("maggi") || lower.includes("मैगी")) {
      toAdd.push({ id: 4, name: "Maggi 2-Minute Masala Noodles", indicName: "मैगी (Maggi)", price: 14.0, qty: 2, unit: "pack" });
    }
    if (lower.includes("salt") || lower.includes("namak") || lower.includes("नमक")) {
      toAdd.push({ id: 5, name: "Tata Salt Vacuum Evaporated", indicName: "नमक (Salt)", price: 28.0, qty: 1, unit: "kg" });
    }

    if (toAdd.length === 0) {
      toAdd.push({ id: 1, name: "Madhur Pure Sugar", indicName: "चीनी (Sugar)", price: 48.5, qty: 1, unit: "kg" });
    }

    setCart(prev => {
      const merged = [...prev];
      for (const item of toAdd) {
        const existing = merged.find(m => m.id === item.id);
        if (existing) {
          existing.qty += item.qty;
        } else {
          merged.push(item);
        }
      }
      return merged;
    });

    const msg = "नमस्ते, आपका किराना सामान कार्ट में जोड़ दिया गया है।";
    speakOutLoud(msg);
    setLastSettlementNote(msg);
  };

  // Add marketplace item manually
  const addToCart = (item: MarketplaceItem) => {
    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i => (i.id === item.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { id: item.id, name: item.name, indicName: item.indicName, price: item.price, qty: 1, unit: item.unit }];
    });
  };

  const updateCartQty = (id: number, delta: number) => {
    setCart(prev =>
      prev
        .map(i => {
          if (i.id === id) {
            const newQty = i.qty + delta;
            return newQty > 0 ? { ...i, qty: newQty } : null;
          }
          return i;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const removeFromCart = (id: number) => {
    setCart(prev => prev.filter(i => i.id !== id));
  };

  // Totals
  const subtotal = cart.reduce((acc, item) => acc + item.price * item.qty, 0);
  const total = subtotal;

  // Checkout Actions
  const handleCheckoutKhata = () => {
    if (cart.length === 0) return;
    setKhataSuccess(true);
    const audioMsg = `नमस्ते रमेश जी, आपका ${total.toFixed(0)} रुपये का ऑर्डर किराना खाते में दर्ज हो गया है।`;
    setLastSettlementNote(audioMsg);
    speakOutLoud(audioMsg);
    setTimeout(() => {
      setKhataSuccess(false);
      setCart([]);
    }, 4000);
  };

  const handleCheckoutRazorpay = () => {
    if (cart.length === 0) return;
    setIsRazorpayModalOpen(true);
  };

  const handleSimulateRazorpayPay = () => {
    setRazorpaySuccess(true);
    const audioMsg = `Paytm पर ${total.toFixed(0)} रुपये प्राप्त हुए! Razorpay UPI भुगतान सफल।`;
    setLastSettlementNote(audioMsg);
    speakOutLoud(audioMsg);
    setTimeout(() => {
      setRazorpaySuccess(false);
      setIsRazorpayModalOpen(false);
      setCart([]);
    }, 3000);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-amber-500/30 selection:text-amber-400">
      {/* Top Navbar */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm shadow-amber-500/20">
              <Mic className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-white flex items-center gap-2">
                दुकान साथी <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-semibold border border-amber-500/30">Voice First</span>
              </div>
              <div className="text-[11px] text-zinc-400">Autonomous Indic Kirana Co-Pilot</div>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <a
              href="https://t.me/DukaanSaathi_Bot"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400 text-xs font-semibold hover:bg-sky-500/20 transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>@DukaanSaathi_Bot (Telegram)</span>
            </a>

            <Link
              href="/dashboard"
              className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold rounded-lg transition-all shadow-md shadow-amber-500/20"
            >
              <span>Vendor Console</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex flex-col gap-6">
        {/* Voice Command Banner */}
        <div className="p-6 rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-zinc-900/60 to-zinc-900/40 relative overflow-hidden">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center md:text-left">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                Listen & Act • Voice Track
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                बोलिए और सामान मंगाएं। <span className="text-amber-400">खाते में या UPI से चुकाएं।</span>
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 max-w-xl">
                Press the mic below or choose a voice prompt. Watch items automatically match to inventory, populate the live cart, and choose between instant <b>Razorpay UPI</b> or <b>Kirana Khata</b>.
              </p>
            </div>

            {/* Central Glowing Mic Button */}
            <div className="flex flex-col items-center">
              <button
                onClick={toggleLiveMic}
                className={`w-20 h-20 rounded-full flex items-center justify-center transition-all shadow-xl ${
                  isListening
                    ? "bg-rose-500 text-white animate-pulse scale-105 shadow-rose-500/50"
                    : "bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/30 hover:scale-105"
                }`}
                title="Click to speak in Hindi or English"
              >
                {isListening ? <MicOff className="w-8 h-8" /> : <Mic className="w-8 h-8" />}
              </button>
              <span className="text-[11px] font-bold mt-2 text-zinc-300">
                {isListening ? "Listening... (बोलिए)" : "Tap to Speak (माइक दबाएं)"}
              </span>
            </div>
          </div>

          {/* Active Transcript / Audio Status */}
          {(spokenTranscript || activeSpeechStatus) && (
            <div className="mt-4 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping"></span>
                <span className="text-zinc-400">Heard:</span>
                <span className="font-semibold text-amber-300 italic">&ldquo;{spokenTranscript || activeSpeechStatus}&rdquo;</span>
              </div>
              {isProcessingAI && <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />}
            </div>
          )}

          {/* Preset Voice Chips */}
          <div className="mt-4 pt-4 border-t border-zinc-800/80 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Try 1-Tap Voice Prompts:</span>
            {PRESET_VOICE_COMMANDS.map((cmd, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setSpokenTranscript(cmd.indicText);
                  processSpokenCommand(cmd.indicText);
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs flex items-center gap-1.5 transition-colors group"
              >
                <Play className="w-3 h-3 text-amber-400 group-hover:scale-110" />
                <span>&ldquo;{cmd.indicText}&rdquo;</span>
              </button>
            ))}
          </div>
        </div>

        {/* 2-Column Split: Left = Kirana Marketplace | Right = Dynamic Voice Cart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Marketplace Shelf (7 Cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-400" />
                <h2 className="text-base font-bold text-white">Kirana Marketplace Shelf (किराना दुकान)</h2>
              </div>
              <span className="text-xs text-zinc-400">{MARKETPLACE_ITEMS.length} items in stock</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MARKETPLACE_ITEMS.map(item => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900/80 transition-all flex items-center justify-between group"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{item.icon}</span>
                    <div>
                      <div className="text-xs font-bold text-zinc-100 group-hover:text-amber-400 transition-colors">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-zinc-400 flex items-center gap-1">
                        <span>{item.indicName}</span>
                        <span>•</span>
                        <span className="tabular-nums font-semibold text-zinc-300">₹{item.price.toFixed(2)}</span>
                        <span className="text-zinc-500">/{item.unit}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => addToCart(item)}
                    className="p-2 rounded-lg bg-zinc-800 hover:bg-amber-500 hover:text-zinc-950 text-zinc-300 transition-colors shadow-sm"
                    title="Add to Cart"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Telegram Soundbox Broadcast Box */}
            {lastSettlementNote && (
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-emerald-300 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
                    <Volume2 className={`w-5 h-5 ${isPlayingAudio ? "animate-pulse" : ""}`} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <span>Telegram Soundbox Audio Note (आवाज़ में सुनें)</span>
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                    </div>
                    <div className="text-xs text-zinc-300 mt-0.5 italic">&ldquo;{lastSettlementNote}&rdquo;</div>
                  </div>
                </div>

                <button
                  onClick={() => speakOutLoud(lastSettlementNote)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs flex items-center gap-1 transition-all"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Replay</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Column: Live Simulated Cart & Settlement (5 Cols) */}
          <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-5 sticky top-24">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-amber-400 animate-pulse"></div>
                <h3 className="text-sm font-bold text-white">Live Voice Cart (सक्रिय कार्ट)</h3>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                {cart.reduce((a, b) => a + b.qty, 0)} items
              </span>
            </div>

            {/* Cart Items List */}
            {cart.length === 0 ? (
              <div className="py-12 text-center text-zinc-500 space-y-3">
                <ShoppingBag className="w-10 h-10 mx-auto text-zinc-600 stroke-[1.5]" />
                <p className="text-xs">Your voice cart is empty.<br />Speak into the mic or click &ldquo;+&rdquo; on any item.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {cart.map(item => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold text-zinc-200">{item.name}</div>
                      <div className="text-[11px] text-zinc-400">
                        ₹{item.price.toFixed(2)} × {item.qty} = <span className="font-bold text-amber-300">₹{(item.price * item.qty).toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900">
                        <button
                          onClick={() => updateCartQty(item.id, -1)}
                          className="px-2 py-1 text-zinc-400 hover:text-white"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 font-bold tabular-nums text-zinc-200">{item.qty}</span>
                        <button
                          onClick={() => updateCartQty(item.id, 1)}
                          className="px-2 py-1 text-zinc-400 hover:text-white"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        onClick={() => removeFromCart(item.id)}
                        className="text-zinc-500 hover:text-rose-400 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Subtotal & Bill Breakdown */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Subtotal</span>
                <span className="font-semibold tabular-nums text-zinc-200">₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>GST / Taxes</span>
                <span className="text-emerald-400 font-semibold">Included</span>
              </div>
              <div className="flex items-center justify-between text-sm font-bold text-white pt-2 border-t border-zinc-800">
                <span>Total Amount (कुल राशि)</span>
                <span className="text-amber-400 text-lg tabular-nums">₹{total.toFixed(2)}</span>
              </div>
            </div>

            {/* Dual Checkout Action Buttons */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              {/* Option A: Add to Khata */}
              <button
                onClick={handleCheckoutKhata}
                disabled={cart.length === 0}
                className="py-3 px-3 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-100 font-bold text-xs flex flex-col items-center justify-center gap-1 transition-all"
              >
                <div className="flex items-center gap-1.5 text-amber-400">
                  <ShieldCheck className="w-4 h-4" />
                  <span>खाते में लिखें</span>
                </div>
                <span className="text-[10px] text-zinc-400 font-normal">Add in Khata (Udhaar)</span>
              </button>

              {/* Option B: Pay via Razorpay */}
              <button
                onClick={handleCheckoutRazorpay}
                disabled={cart.length === 0}
                className="py-3 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-bold text-xs flex flex-col items-center justify-center gap-1 transition-all shadow-md shadow-amber-500/20"
              >
                <div className="flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4" />
                  <span>ऑनलाइन भुगतान</span>
                </div>
                <span className="text-[10px] text-zinc-900/80 font-medium">Pay via Razorpay</span>
              </button>
            </div>

            {/* Feedback Banners */}
            {khataSuccess && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span>₹{total.toFixed(2)} ग्राहक के खाते में लिख दिया गया है! Soundbox घोषणा जारी।</span>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Razorpay Test Modal Simulation */}
      {isRazorpayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-5 relative shadow-2xl">
            <button
              onClick={() => setIsRazorpayModalOpen(false)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-zinc-800 pb-4">
              <div className="h-10 w-10 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  Razorpay Checkout <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 font-bold border border-blue-500/30">Test Mode</span>
                </div>
                <div className="text-xs text-zinc-400">Dukaan Saathi Kirana Store</div>
              </div>
            </div>

            {razorpaySuccess ? (
              <div className="py-6 text-center space-y-3">
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto animate-bounce" />
                <h4 className="text-base font-bold text-white">Payment Successful!</h4>
                <p className="text-xs text-zinc-400">₹{total.toFixed(2)} captured via Razorpay UPI.<br />Soundbox confirmation playing...</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-2">
                  <div className="text-xs text-zinc-400">Payable Amount</div>
                  <div className="text-3xl font-extrabold text-white tabular-nums">₹{total.toFixed(2)}</div>
                  <div className="text-[11px] text-zinc-500">Order ID: rzp_order_{Date.now().toString().slice(-6)}</div>
                </div>

                <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/40 text-xs space-y-1.5">
                  <div className="flex justify-between text-zinc-400">
                    <span>Payment Gateway:</span>
                    <span className="text-zinc-200 font-medium">Razorpay Test Sandbox</span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>Customer:</span>
                    <span className="text-zinc-200 font-medium">Ramesh Kumar (Telegram)</span>
                  </div>
                </div>

                <button
                  onClick={handleSimulateRazorpayPay}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30"
                >
                  <span>Simulate Instant UPI Payment (₹{total.toFixed(2)})</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
