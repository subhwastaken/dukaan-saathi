"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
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
  MessageSquare,
  ChevronRight
} from "lucide-react";

interface CartItem {
  name: string;
  qty: number;
  unit: string;
  price: number;
}

interface MessageTurn {
  role: "user" | "dukaandaar";
  text: string;
}

const CONVERSATION_PROMPTS = [
  {
    title: "1. Ask for Out-of-Stock Oil",
    speech: "भैया Saffola oil hai kya?",
    hint: "Tests smart substitution ('Saffola is out, take Fortune ₹30 cheaper')"
  },
  {
    title: "2. Accept & Add Sugar",
    speech: "Haan Fortune de do aur 2 kilo cheeni bhi",
    hint: "Adds substitute oil + sugar to your live cart"
  },
  {
    title: "3. Settle on Khata",
    speech: "Bhaiya khate mein likh lo",
    hint: "Validates credit headroom & logs deterministic ledger"
  },
  {
    title: "4. Pay via UPI",
    speech: "Online pay karunga, QR bhej do",
    hint: "Launches instant Razorpay UPI test checkout"
  }
];

export default function ChatGPTVoiceModePage() {
  // Voice & Conversation States
  const [voiceState, setVoiceState] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [dukaandaarReply, setDukaandaarReply] = useState("नमस्ते भैया! क्या-क्या सामान चाहिए? चीनी, तेल, आटा सब ताजा है, बताइए।");
  const [history, setHistory] = useState<MessageTurn[]>([
    { role: "dukaandaar", text: "नमस्ते भैया! क्या-क्या सामान चाहिए? चीनी, तेल, आटा सब ताजा है, बताइए।" }
  ]);

  // Cart & Drawer States
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Settlement Modals
  const [isRazorpayOpen, setIsRazorpayOpen] = useState(false);
  const [khataNotification, setKhataNotification] = useState<string | null>(null);

  // Refs for Continuous VAD and WebSocket
  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const cartRef = useRef<CartItem[]>([]);
  cartRef.current = cart;

  // Initialize persistent WebSocket on mount
  useEffect(() => {
    let ws: WebSocket;
    const connectWS = () => {
      try {
        ws = new WebSocket("ws://localhost:8000/api/voice/ws");
        ws.onopen = () => console.log("🎙️ Live Voice WebSocket connected");
        ws.onmessage = (event) => {
          try {
            const res = JSON.parse(event.data);
            if (res.type === "turn_response" && res.data) {
              handleIncomingTurnData(res.data);
            }
          } catch (e) {
            console.error("WS message error:", e);
          }
        };
        ws.onclose = () => {
          console.log("WS closed, reconnecting in 2s...");
          setTimeout(connectWS, 2000);
        };
        wsRef.current = ws;
      } catch (e) {
        console.error("WS connect failed:", e);
      }
    };

    connectWS();
    return () => {
      if (ws) ws.close();
    };
  }, []);

  // Speech Synthesis with automatic mic reactivation
  const speakText = (text: string) => {
    if (isMuted) {
      setVoiceState("idle");
      return;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "hi-IN";
      utterance.rate = 1.0;
      utterance.pitch = 0.95;

      utterance.onstart = () => setVoiceState("speaking");
      utterance.onend = () => {
        // Automatically resume listening for continuous dialogue!
        setVoiceState("listening");
        setUserTranscript("");
        startContinuousRecognition();
      };
      utterance.onerror = () => {
        setVoiceState("listening");
        startContinuousRecognition();
      };

      window.speechSynthesis.speak(utterance);
    }
  };

  const startContinuousRecognition = () => {
    if (typeof window === "undefined") return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) {}
      }

      const recognition = new SpeechRec();
      recognition.lang = "hi-IN";
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setVoiceState("listening");
      };

      recognition.onresult = (event: any) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }

        if (transcript.trim()) {
          setUserTranscript(transcript);

          // Continuous VAD: reset silence timer
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            if (transcript.trim().length > 1) {
              try { recognition.stop(); } catch (e) {}
              handleSendMessage(transcript);
            }
          }, 1100); // 1.1s natural speech pause triggers real-time turn!
        }
      };

      recognition.onerror = (e: any) => {
        if (e.error !== "no-speech") {
          console.error("Speech error:", e);
        }
      };

      recognition.onend = () => {
        // Only restart if still in listening state and no pending turn
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (e) {
      console.error("Recognition start error:", e);
    }
  };

  // Toggle Live Session
  const toggleListening = () => {
    if (isSessionActive) {
      setIsSessionActive(false);
      setVoiceState("idle");
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) {}
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    setIsSessionActive(true);
    setVoiceState("listening");
    startContinuousRecognition();
  };

  const handleIncomingTurnData = (data: any) => {
    const reply = data.dukaandaar_spoken_reply || "जी भैया, लिख लिया है।";
    setDukaandaarReply(reply);
    setHistory(prev => [...prev, { role: "dukaandaar", text: reply }]);

    // Sync cart
    if (data.updated_cart && Array.isArray(data.updated_cart) && data.updated_cart.length > 0) {
      setCart(data.updated_cart);
      setIsCartOpen(true);
    }

    // Trigger actions
    if (data.razorpay_requested) {
      setIsRazorpayOpen(true);
    }
    if (data.khata_approved) {
      setKhataNotification("उधार खाता अपडेट हो गया (Approved on Khata)");
      setTimeout(() => setKhataNotification(null), 4000);
    }

    // Speak out loud!
    speakText(reply);
  };

  // Dispatch turn to WebSocket or HTTP fallback
  const handleSendMessage = async (text: string) => {
    if (!text.trim()) return;

    setVoiceState("thinking");
    setUserTranscript(text);

    const updatedHistory = [...history, { role: "user" as const, text }];
    setHistory(updatedHistory);

    // 1. Try real-time WebSocket if open
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        message: text,
        history: updatedHistory.slice(-4),
        cart: cartRef.current,
        customer_id: 1
      }));
      return;
    }

    // 2. HTTP Fallback
    try {
      const res = await fetch("http://localhost:8000/api/voice/dukaandaar-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: updatedHistory.slice(-4),
          cart: cartRef.current,
          customer_id: 1
        })
      });

      if (res.ok) {
        const data = await res.json();
        handleIncomingTurnData(data);
      } else {
        fallbackReply(text);
      }
    } catch {
      fallbackReply(text);
    }
  };

  const fallbackReply = (text: string) => {
    const lower = text.toLowerCase();
    let reply = "हाँजी भैया, और क्या सामान चाहिए?";

    if (lower.includes("saffola")) {
      reply = "भैया, सफोला तेल तो अभी खत्म है। फॉर्च्यून सनफ्लावर ले लो—₹135 का है, ₹30 सस्ता भी है और बहुत बढ़िया भी है, वो दे दूं?";
    } else if (lower.includes("fortune") || lower.includes("tel") || lower.includes("cheeni")) {
      reply = "जी भैया, 1 फॉर्च्यून तेल और 2 किलो चीनी कार्ट में डाल दी है, कुल ₹227 हुआ। खाते में लिखूं या UPI करेंगे?";
      setCart([
        { name: "Fortune Sunlite Sunflower Oil", qty: 1, unit: "litre", price: 135 },
        { name: "Madhur Pure Sugar", qty: 2, unit: "kg", price: 46 }
      ]);
      setIsCartOpen(true);
    } else if (lower.includes("khate") || lower.includes("udhaar")) {
      reply = "रमेश जी, आपका सामान खाते में लिख लिया है! पुराना बकाया ₹450 था, नया बिल ₹227, कुल ₹677 हिसाब में दर्ज हो गया है।";
      setKhataNotification("उधार खाता अपडेट हो गया (Approved on Khata)");
      setTimeout(() => setKhataNotification(null), 4000);
    } else if (lower.includes("online") || lower.includes("upi")) {
      reply = "जी बिल्कुल, स्क्रीन पर Razorpay UPI का QR कोड आ गया है, स्कैन करके पे कर दीजिए।";
      setIsRazorpayOpen(true);
    }

    setDukaandaarReply(reply);
    setHistory(prev => [...prev, { role: "dukaandaar", text: reply }]);
    speakText(reply);
  };

  const cartTotal = cart.reduce((acc, item) => acc + item.price * item.qty, 0);

  return (
    <div className="relative w-screen h-screen bg-black text-white overflow-hidden flex flex-col font-sans select-none">
      {/* Top Floating Glass Header */}
      <header className="absolute top-0 left-0 right-0 z-30 px-6 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900/80 border border-zinc-800 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-xs font-semibold text-zinc-200">दुकान साथी</span>
            <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono">Voice Mode</span>
          </div>

          <a
            href="https://t.me/DukaanSaathi_Bot"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-900/80 border border-zinc-800 text-xs text-sky-400 hover:text-sky-300 backdrop-blur-md transition-colors"
          >
            <Send className="w-3 h-3" />
            <span>@DukaanSaathi_Bot</span>
          </a>
        </div>

        <div className="flex items-center gap-3">
          {/* Audio Mute/Unmute */}
          <button
            onClick={() => setIsMuted(!isMuted)}
            className="p-2.5 rounded-full bg-zinc-900/80 border border-zinc-800 text-zinc-300 hover:text-white backdrop-blur-md transition-colors"
            title={isMuted ? "Unmute Soundbox Voice" : "Mute Soundbox Voice"}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          {/* Cart Trigger Badge */}
          <button
            onClick={() => setIsCartOpen(!isCartOpen)}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-900/80 border border-zinc-800 text-xs font-bold text-amber-400 hover:bg-zinc-800 backdrop-blur-md transition-colors"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span className="tabular-nums">₹{cartTotal.toFixed(2)}</span>
            <span className="text-zinc-500">•</span>
            <span className="text-zinc-300">{cart.length} items</span>
          </button>

          {/* Vendor Console Link */}
          <Link
            href="/dashboard"
            className="px-3.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-all shadow-md shadow-amber-500/20"
          >
            Console
          </Link>
        </div>
      </header>

      {/* Main Immersive Stage: The Voice Orb */}
      <main className="flex-1 flex flex-col items-center justify-center relative px-6 z-10">
        {/* Glowing Background Ambiance */}
        <div
          className={`absolute w-96 h-96 rounded-full blur-[120px] transition-all duration-1000 pointer-events-none opacity-30 ${
            voiceState === "listening"
              ? "bg-cyan-500 scale-125"
              : voiceState === "speaking"
              ? "bg-amber-500 scale-125"
              : voiceState === "thinking"
              ? "bg-purple-500 scale-110"
              : "bg-zinc-700 scale-100"
          }`}
        />

        {/* Central Morphing ChatGPT Voice Orb */}
        <div className="relative flex items-center justify-center my-auto cursor-pointer" onClick={toggleListening}>
          {/* Orb Outer Ripple Rings */}
          <div
            className={`absolute rounded-full transition-all duration-700 pointer-events-none ${
              voiceState === "listening"
                ? "w-64 h-64 border-2 border-cyan-400/40 animate-ping"
                : voiceState === "speaking"
                ? "w-64 h-64 border-2 border-amber-400/40 animate-pulse"
                : "w-52 h-52 border border-zinc-800"
            }`}
          />

          <div
            className={`absolute rounded-full transition-all duration-500 pointer-events-none ${
              voiceState === "listening"
                ? "w-56 h-56 bg-cyan-500/10 border border-cyan-500/30 scale-110"
                : voiceState === "speaking"
                ? "w-56 h-56 bg-amber-500/10 border border-amber-500/30 scale-110"
                : "w-48 h-48 bg-zinc-900/40 border border-zinc-800/60"
            }`}
          />

          {/* The Physical Core Orb */}
          <div
            className={`w-44 h-44 rounded-full flex items-center justify-center shadow-2xl transition-all duration-500 relative z-20 ${
              voiceState === "listening"
                ? "bg-gradient-to-tr from-cyan-600 via-sky-500 to-white text-zinc-950 scale-105 shadow-cyan-500/50"
                : voiceState === "speaking"
                ? "bg-gradient-to-tr from-amber-600 via-amber-400 to-yellow-100 text-zinc-950 scale-105 shadow-amber-500/50"
                : voiceState === "thinking"
                ? "bg-gradient-to-tr from-purple-800 via-zinc-800 to-zinc-700 text-white animate-spin shadow-purple-500/30"
                : "bg-gradient-to-b from-zinc-800 to-zinc-900 text-zinc-300 hover:scale-105 shadow-black"
            }`}
          >
            {voiceState === "listening" ? (
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-8 bg-zinc-950 rounded-full animate-bounce"></span>
                <span className="w-1.5 h-12 bg-zinc-950 rounded-full animate-bounce delay-75"></span>
                <span className="w-1.5 h-10 bg-zinc-950 rounded-full animate-bounce delay-150"></span>
                <span className="w-1.5 h-6 bg-zinc-950 rounded-full animate-bounce delay-200"></span>
              </div>
            ) : voiceState === "speaking" ? (
              <Volume2 className="w-16 h-16 text-zinc-950 animate-pulse" />
            ) : voiceState === "thinking" ? (
              <RefreshCw className="w-12 h-12 text-white animate-spin" />
            ) : (
              <Mic className="w-14 h-14 text-zinc-200" />
            )}
          </div>
        </div>

        {/* Dynamic Voice State Label */}
        <div className="text-center space-y-3 mt-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-medium">
            <span
              className={`h-2 w-2 rounded-full ${
                voiceState === "listening"
                  ? "bg-cyan-400 animate-ping"
                  : voiceState === "speaking"
                  ? "bg-amber-400 animate-pulse"
                  : voiceState === "thinking"
                  ? "bg-purple-400 animate-spin"
                  : "bg-zinc-500"
              }`}
            />
            <span className="text-zinc-300">
              {voiceState === "listening"
                ? "Listening to you... (बोलिए)"
                : voiceState === "speaking"
                ? "Dukaandaar is speaking... (दुकानदार बोल रहा है)"
                : voiceState === "thinking"
                ? "Checking stock & calculating... (सोच रहा है)"
                : "Tap orb to speak (माइक चालू करने के लिए टैप करें)"}
            </span>
          </div>

          {/* Subtitle Dialogue Card */}
          <div className="max-w-xl mx-auto p-4 rounded-2xl bg-zinc-950/80 border border-zinc-800/80 backdrop-blur-md shadow-xl text-center space-y-2">
            {userTranscript && (
              <div className="text-xs text-zinc-400 flex items-center justify-center gap-1.5">
                <span className="font-semibold text-zinc-300">You said:</span>
                <span className="italic text-zinc-300">&ldquo;{userTranscript}&rdquo;</span>
              </div>
            )}
            <p className="text-base sm:text-lg font-medium text-white leading-relaxed">
              &ldquo;{dukaandaarReply}&rdquo;
            </p>
          </div>
        </div>

        {/* 1-Tap Dialogue Prompts Bar */}
        <div className="w-full max-w-2xl mt-8 flex flex-wrap items-center justify-center gap-2">
          {CONVERSATION_PROMPTS.map((prompt, idx) => (
            <button
              key={idx}
              onClick={() => handleSendMessage(prompt.speech)}
              className="px-3.5 py-2 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-left transition-all group hover:scale-[1.02]"
            >
              <div className="text-xs font-semibold text-zinc-200 group-hover:text-amber-400 flex items-center gap-1.5">
                <span>{prompt.speech}</span>
                <ChevronRight className="w-3 h-3 text-zinc-500 group-hover:text-amber-400" />
              </div>
              <div className="text-[10px] text-zinc-500 mt-0.5">{prompt.hint}</div>
            </button>
          ))}
        </div>
      </main>

      {/* Floating Notification */}
      {khataNotification && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 shadow-2xl backdrop-blur-md">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{khataNotification}</span>
        </div>
      )}

      {/* Slide-Over Live Cart Drawer */}
      {isCartOpen && (
        <div className="fixed inset-y-0 right-0 z-40 w-full sm:w-96 bg-zinc-950/95 border-l border-zinc-800 p-6 flex flex-col justify-between backdrop-blur-xl shadow-2xl">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white">Live Kirana Cart</h3>
              </div>
              <button onClick={() => setIsCartOpen(false)} className="p-1 text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="py-16 text-center text-zinc-500 text-xs">
                Your cart is empty.<br />Say something to add items!
              </div>
            ) : (
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {cart.map((item, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-zinc-100">{item.name}</div>
                      <div className="text-[11px] text-zinc-400">
                        ₹{item.price.toFixed(2)} × {item.qty} {item.unit}
                      </div>
                    </div>
                    <div className="font-bold text-amber-300 tabular-nums">
                      ₹{(item.price * item.qty).toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cart Footer & Quick Actions */}
          <div className="pt-4 border-t border-zinc-800 space-y-3">
            <div className="flex items-center justify-between text-sm font-bold text-white">
              <span>Total Bill (कुल)</span>
              <span className="text-amber-400 text-lg tabular-nums">₹{cartTotal.toFixed(2)}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleSendMessage("Bhaiya khate mein likh lo")}
                disabled={cart.length === 0}
                className="py-2.5 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>खाते में (Khata)</span>
              </button>

              <button
                onClick={() => handleSendMessage("Online pay karunga, QR dikhao")}
                disabled={cart.length === 0}
                className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 shadow-md shadow-amber-500/20"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>UPI Pay (Razorpay)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Razorpay Test Checkout Modal */}
      {isRazorpayOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 relative shadow-2xl">
            <button onClick={() => setIsRazorpayOpen(false)} className="absolute top-4 right-4 text-zinc-400 hover:text-white p-1">
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-zinc-800 pb-3">
              <div className="h-10 w-10 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  Razorpay Checkout <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 font-bold">Test</span>
                </div>
                <div className="text-xs text-zinc-400">Dukaan Saathi Kirana</div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-1">
              <div className="text-xs text-zinc-400">Amount to Pay</div>
              <div className="text-3xl font-extrabold text-white tabular-nums">₹{cartTotal.toFixed(2)}</div>
            </div>

            <button
              onClick={() => {
                setIsRazorpayOpen(false);
                setCart([]);
                const msg = `Paytm पर ${cartTotal.toFixed(0)} रुपये प्राप्त हुए! Razorpay UPI भुगतान सफल।`;
                setDukaandaarReply(msg);
                speakText(msg);
              }}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-2"
            >
              <span>Simulate Successful UPI Payment</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
