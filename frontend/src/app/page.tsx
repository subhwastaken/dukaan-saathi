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
  ShieldCheck,
  CheckCircle2,
  QrCode,
  Send,
  AlertTriangle,
  Receipt,
  UserCheck,
  Globe,
} from "lucide-react";
import OrbBloop from "@/components/ui/orb-bloop";
import GeneratingOrb from "@/components/ui/generating-orb";
import { BloopState } from "@/components/ui/orb-bloop-utils/types";
import {
  BLOOP_PALETTES,
  BloopPaletteName,
} from "@/components/ui/orb-bloop-utils/palettes";
import { Button } from "@/components/ui/button";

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

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
const WS_URL = BACKEND_URL.replace(/^http/, "ws") + "/api/voice/ws";

const INDIAN_LANGUAGES = [
  { code: "hi", name: "हिन्दी (Hindi)", recCode: "hi-IN" },
  { code: "en", name: "English (Indian)", recCode: "en-IN" },
  { code: "kn", name: "ಕನ್ನಡ (Kannada)", recCode: "kn-IN" },
  { code: "ta", name: "தமிழ் (Tamil)", recCode: "ta-IN" },
  { code: "te", name: "తెలుగు (Telugu)", recCode: "te-IN" },
  { code: "bn", name: "বাংলা (Bengali)", recCode: "bn-IN" },
  { code: "mr", name: "मराठी (Marathi)", recCode: "mr-IN" },
  { code: "gu", name: "ગુજરાતી (Gujarati)", recCode: "gu-IN" },
  { code: "ml", name: "മലയാളം (Malayalam)", recCode: "ml-IN" },
];

const GREETINGS: Record<string, string> = {
  hi: "नमस्ते भैया! दुकान साथी में स्वागत है। चीनी, तेल, आटा सब ताजा है, क्या चाहिए बताइए?",
  en: "Hello bhaiya! Welcome to Dukaan Saathi. Oil, sugar, atta, tea are all fresh in stock, what do you need?",
  kn: "ನಮಸ್ಕಾರ ಸರ್! ಅಂಗಡಿ ಸಾಥಿಗೆ ಸ್ವಾಗತ. ಎಣ್ಣೆ, ಸಕ್ಕರೆ, ಅಕ್ಕಿ ಎಲ್ಲಾ ಇದೆ, ಏನು ಬೇಕು ಹೇಳಿ?",
  ta: "வணக்கம் ஐயா! கடை சாதிக்கு வரவேற்கிறோம். சர்க்கரை, எண்ணெய், கோதுமை எல்லாம் இருக்கு, என்ன வேணும்?",
  te: "నమస్కారం అండి! దుకాణ్ సాథీకి స్వాగతం. నూనె, చక్కెర, పిండి అన్నీ ఉన్నాయి, ఏమి కావాలి?",
  bn: "নমস্কার দাদা! দোকান সাথীতে স্বাগত। চিনি, তেল, আটা সব ভালো আছে, কি কি লাগবে বলুন?",
  mr: "नमस्कार भाऊ! दुकान साथीमध्ये स्वागत आहे. तेल, साखर, गहू सर्व ताजे आहे, काय पाहिजे सांगा?",
  gu: "નમસ્તે ભાઈ! દુકાન સાથીમાં સ્વાગત છે. તેલ, ખાંડ, લોટ બધું તાજું છે, શું જોઈએ છે બોલો?",
  ml: "നമസ്കാരം ചേട്ടാ! കടയിലേക്ക് സ്വാഗതം. എണ്ണ, പഞ്ചസാര, അരി എല്ലാം ഉണ്ട്, എന്താണ് വേണ്ടത്?",
};

const TEST_SCENARIOS = [
  {
    title: "1. Out-of-Stock Oil Check",
    speech: "भैया Saffola oil hai kya?",
    hint: "Smart Substitution: Saffola out -> Fortune recommended (-₹30 cheaper)",
  },
  {
    title: "2. Confirm Substitute + Sugar",
    speech: "हाँ Fortune दे दो और 2 किलो चीनी भी",
    hint: "Live Cart adds Fortune Sunflower Oil + Madhur Sugar",
  },
  {
    title: "3. Settle on Kirana Khata",
    speech: "भैया खाते में लिख लो",
    hint: "Validates against ₹2,000 credit headroom & updates ledger",
  },
  {
    title: "4. Pay via Razorpay UPI",
    speech: "ऑनलाइन UPI से पे करूँगा",
    hint: "Opens Razorpay QR payment with Soundbox confirmation",
  },
];

export default function DukaanSaathiVoicePage() {
  // Voice & Conversation States
  const [selectedLanguage, setSelectedLanguage] = useState("hi");
  const [voiceState, setVoiceState] = useState<
    "idle" | "listening" | "thinking" | "speaking"
  >("idle");
  const [taskLabel, setTaskLabel] = useState("Generating");
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [dukaandaarReply, setDukaandaarReply] = useState(GREETINGS.hi);
  const [history, setHistory] = useState<MessageTurn[]>([
    { role: "dukaandaar", text: GREETINGS.hi },
  ]);

  // Smart Substitution Alert State
  const [substituteAlert, setSubstituteAlert] = useState<{
    original: string;
    replacement: string;
    diff: string;
  } | null>(null);

  // Cart & Customer State
  const [cart, setCart] = useState<CartItem[]>([
    { name: "Tata Salt Vacuum Evaporated", qty: 1, unit: "kg", price: 28 },
  ]);
  const [customer, setCustomer] = useState({
    name: "रमेश कुमार (Ramesh Kumar)",
    creditLimit: 2000,
    currentKhata: 340,
  });

  // Audio & Modals
  const [isMuted, setIsMuted] = useState(false);
  const [isRazorpayOpen, setIsRazorpayOpen] = useState(false);
  const [khataNotification, setKhataNotification] = useState<string | null>(
    null
  );

  // Refs
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const langRef = useRef(selectedLanguage);
  langRef.current = selectedLanguage;

  // Hydrate real customer Khata balance from DB on mount
  useEffect(() => {
    fetch(`${BACKEND_URL}/api/customers/1/ledger`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.customer) {
          setCustomer({
            name: `${data.customer.name}`,
            creditLimit: Number(data.customer.credit_limit) || 2000,
            currentKhata: Number(data.customer.outstanding_balance) || 0,
          });
        }
      })
      .catch(() => {});
  }, []);

  // Initialize WebSocket connection
  useEffect(() => {
    let ws: WebSocket;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    const connectWS = () => {
      try {
        ws = new WebSocket(WS_URL);
        ws.onopen = () => console.log("🎙️ Live Voice WebSocket connected");
        ws.onmessage = (event) => {
          try {
            const res = JSON.parse(event.data);
            if (res.type === "turn_text" && res.data) {
              handleIncomingTurnData(res.data, false);
            } else if (res.type === "turn_audio" && res.audio_b64) {
              playDukaandaarVoice(res.text || "", undefined, {
                b64: res.audio_b64,
                mime: res.audio_mime || "audio/ogg",
              });
            } else if (res.type === "turn_response" && res.data) {
              handleIncomingTurnData(res.data, true);
            }
          } catch (e) {
            console.error("WS parse error:", e);
          }
        };
        ws.onclose = () => {
          reconnectTimer = setTimeout(connectWS, 2500);
        };
        wsRef.current = ws;
      } catch (e) {
        console.error("WS connect failed:", e);
      }
    };

    connectWS();
    return () => {
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  const currentBloopState: BloopState =
    voiceState === "listening"
      ? BloopState.listen
      : voiceState === "thinking"
      ? BloopState.think
      : voiceState === "speaking"
      ? BloopState.speak
      : BloopState.idle;

  const orbColors = BLOOP_PALETTES[BloopPaletteName.blue];

  const playDukaandaarVoice = async (
    text: string,
    langOverride?: string,
    inlineAudio?: { b64: string; mime: string }
  ) => {
    if (isMuted) {
      setVoiceState("idle");
      return;
    }

    const lang = langOverride || langRef.current;
    const srcUrl = inlineAudio?.b64
      ? `data:${inlineAudio.mime || "audio/ogg"};base64,${inlineAudio.b64}`
      : `${BACKEND_URL}/api/voice/tts?text=${encodeURIComponent(
          text
        )}&lang=${lang}`;

    const el = audioPlayerRef.current;
    if (el) {
      try {
        el.pause();
        el.src = srcUrl;
        el.load();
        await el.play();
        return;
      } catch (err) {
        console.warn("Neural TTS playback blocked or interrupted:", err);
      }
    }
    setVoiceState(isSessionActive ? "listening" : "idle");
  };

  const handleIncomingTurnData = (data: any, autoPlayAudio = true) => {
    const reply = data.dukaandaar_spoken_reply || "जी भैया, लिख लिया है।";
    setDukaandaarReply(reply);
    setHistory((prev) => [...prev, { role: "dukaandaar", text: reply }]);

    if (data.suggested_substitute) {
      setSubstituteAlert(data.suggested_substitute);
    } else {
      setSubstituteAlert(null);
    }

    if (Array.isArray(data.updated_cart)) {
      if (data.updated_cart.length > 0 || data.khata_approved) {
        setCart(data.updated_cart);
      }
    }

    if (data.razorpay_requested) {
      setIsRazorpayOpen(true);
    }
    if (data.khata_approved) {
      if (data.ledger_update && typeof data.ledger_update.new_balance === "number") {
        setCustomer((prev) => ({
          ...prev,
          currentKhata: data.ledger_update.new_balance,
        }));
      }
      setKhataNotification(
        data.ledger_update?.order_id
          ? `खाता स्वीकृत! Order #${data.ledger_update.order_id} बही-खाते में दर्ज हो गया।`
          : "खाता स्वीकृत! हिसाब तुरंत बही-खाते में दर्ज हो गया।"
      );
      setTimeout(() => setKhataNotification(null), 5000);
    }

    if (autoPlayAudio) {
      const inlineAudio =
        data.audio_b64 && data.audio_mime
          ? { b64: data.audio_b64, mime: data.audio_mime }
          : undefined;
      playDukaandaarVoice(reply, undefined, inlineAudio);
    }
  };

  const startContinuousRecognition = () => {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }

      const recognition = new SpeechRec();
      const currentLangObj =
        INDIAN_LANGUAGES.find((l) => l.code === langRef.current) ||
        INDIAN_LANGUAGES[0];
      recognition.lang = currentLangObj.recCode;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => setVoiceState("listening");

      recognition.onresult = (event: any) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }

        if (transcript.trim()) {
          setUserTranscript(transcript);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            if (transcript.trim().length > 1) {
              try {
                recognition.stop();
              } catch {}
              sendVoiceMessage(transcript);
            }
          }, 1100);
        }
      };

      recognition.onerror = (e: any) => {
        if (e.error !== "no-speech") {
          console.error("Speech rec error:", e);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (e) {
      console.error("Recognition start exception:", e);
    }
  };

  const toggleVoiceSession = () => {
    if (isSessionActive) {
      setIsSessionActive(false);
      setVoiceState("idle");
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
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

  const sendVoiceMessage = async (text: string) => {
    if (!text.trim()) return;

    const lower = text.toLowerCase();
    if (
      lower.includes("fortune") ||
      lower.includes("cheeni") ||
      lower.includes("चीनी") ||
      lower.includes("add") ||
      lower.includes("दे दो")
    ) {
      setTaskLabel("Adding Item");
    } else if (lower.includes("khate") || lower.includes("खाते")) {
      setTaskLabel("Updating Khata");
    } else if (lower.includes("upi") || lower.includes("qr") || lower.includes("online") || lower.includes("पे")) {
      setTaskLabel("Generating QR");
    } else {
      setTaskLabel("Generating");
    }

    setVoiceState("thinking");
    setUserTranscript(text);

    const updatedHistory = [...history, { role: "user" as const, text }];
    setHistory(updatedHistory);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          message: text,
          history: updatedHistory.slice(-4),
          cart: cartRef.current,
          customer_id: 1,
          language: langRef.current,
        })
      );
      return;
    }

    try {
      const res = await fetch(`${BACKEND_URL}/api/voice/dukaandaar-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: updatedHistory.slice(-4),
          cart: cartRef.current,
          customer_id: 1,
          language: langRef.current,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        handleIncomingTurnData(data);
      } else {
        fallbackHeuristicReply(text);
      }
    } catch {
      fallbackHeuristicReply(text);
    }
  };

  const fallbackHeuristicReply = (text: string) => {
    const lower = text.toLowerCase();
    let reply = "हाँजी भैया, और क्या सामान चाहिए?";

    if (lower.includes("saffola")) {
      reply =
        "भैया, सफोला तेल तो अभी खत्म है। फॉर्च्यून सनफ्लावर ले लो—₹135 का है, ₹30 सस्ता भी है और बहुत बढ़िया भी है, वो दे दूं?";
      setSubstituteAlert({
        original: "Saffola Gold Oil",
        replacement: "Fortune Sunlite Sunflower Oil",
        diff: "-₹30",
      });
    } else if (
      lower.includes("fortune") ||
      lower.includes("tel") ||
      lower.includes("cheeni") ||
      lower.includes("chini")
    ) {
      reply =
        "जी भैया, 1 फॉर्च्यून तेल और 2 किलो चीनी कार्ट में जोड़ दी है। कुल ₹227 हुआ। खाते में लिखूं या UPI करेंगे?";
      setCart([
        {
          name: "Fortune Sunlite Sunflower Oil",
          qty: 1,
          unit: "litre",
          price: 135,
        },
        { name: "Madhur Pure Sugar", qty: 2, unit: "kg", price: 46 },
      ]);
      setSubstituteAlert(null);
    } else if (lower.includes("khate") || lower.includes("udhaar")) {
      reply =
        "रमेश जी, आपका सामान खाते में लिख लिया है! पुराना बकाया ₹340 था, नया बिल ₹227, कुल ₹567 हिसाब में दर्ज हो गया है।";
      setCustomer((prev) => ({ ...prev, currentKhata: 567 }));
      setKhataNotification("खाता स्वीकृत! हिसाब तुरंत बही-खाते में दर्ज हो गया।");
      setTimeout(() => setKhataNotification(null), 5000);
    } else if (
      lower.includes("online") ||
      lower.includes("upi") ||
      lower.includes("pay")
    ) {
      reply =
        "जी बिल्कुल, स्क्रीन पर Razorpay UPI का QR कोड आ गया है, स्कैन करके पे कर दीजिए।";
      setIsRazorpayOpen(true);
    }

    setDukaandaarReply(reply);
    setHistory((prev) => [...prev, { role: "dukaandaar", text: reply }]);
    playDukaandaarVoice(reply);
  };

  const updateItemQty = (index: number, delta: number) => {
    setCart((prev) => {
      const updated = [...prev];
      const newQty = updated[index].qty + delta;
      if (newQty <= 0) {
        return updated.filter((_, i) => i !== index);
      }
      updated[index] = { ...updated[index], qty: newQty };
      return updated;
    });
  };

  const removeItem = (index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  };

  const cartTotal = cart.reduce((acc, item) => acc + item.price * item.qty, 0);
  const remainingHeadroom = Math.max(
    0,
    customer.creditLimit - customer.currentKhata
  );

  return (
    <div className="flex flex-col h-screen w-screen bg-[#05070e] text-slate-100 overflow-hidden font-sans select-none">
      {/* Hidden HTML5 Audio Element for Real Dukaandaar Voice */}
      <audio
        ref={audioPlayerRef}
        crossOrigin="anonymous"
        onPlay={() => setVoiceState("speaking")}
        onEnded={() => {
          if (isSessionActive) {
            setVoiceState("listening");
            startContinuousRecognition();
          } else {
            setVoiceState("idle");
          }
        }}
        onError={() => {
          console.warn("Audio tag error");
          setVoiceState("idle");
        }}
        className="hidden"
      />

      {/* Top Header */}
      <header className="h-16 border-b border-slate-800/80 px-6 flex items-center justify-between bg-[#070b14]/80 backdrop-blur-md z-20 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-sky-500/30">
            <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
            <span className="text-sm font-bold tracking-tight text-sky-300">
              दुकान साथी
            </span>
            <span className="text-[11px] font-mono uppercase bg-blue-500/20 text-sky-200 px-1.5 py-0.5 rounded">
              Voice Mode
            </span>
          </div>

          <a
            href="https://t.me/DukaanSaathi_Bot"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300 px-3 py-1 rounded-full bg-sky-950/40 border border-sky-800/50 transition-colors"
          >
            <Send className="w-3 h-3" />
            <span>@DukaanSaathi_Bot</span>
          </a>
        </div>

        {/* Customer Khata Balance Bar */}
        <div className="hidden xl:flex items-center gap-4 px-4 py-1.5 rounded-full bg-slate-900/70 border border-slate-800 text-xs">
          <div className="flex items-center gap-1.5 text-slate-200">
            <UserCheck className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-medium">{customer.name}</span>
          </div>
          <div className="h-3 w-px bg-slate-700" />
          <div className="text-slate-400">
            उधार सीमा:{" "}
            <span className="tabular-nums font-semibold text-slate-200">
              ₹{customer.creditLimit}
            </span>
          </div>
          <div className="h-3 w-px bg-slate-700" />
          <div className="text-slate-400">
            खाता:{" "}
            <span className="tabular-nums font-semibold text-sky-400">
              ₹{customer.currentKhata}
            </span>
          </div>
          <div className="h-3 w-px bg-slate-700" />
          <div className="text-slate-400">
            शेष:{" "}
            <span className="tabular-nums font-bold text-emerald-400">
              ₹{remainingHeadroom}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Indic Language Selector */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs">
            <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <select
              value={selectedLanguage}
              onChange={(e) => {
                const newLang = e.target.value;
                setSelectedLanguage(newLang);
                langRef.current = newLang;
                const greeting = GREETINGS[newLang] || GREETINGS.hi;
                setDukaandaarReply(greeting);
                playDukaandaarVoice(greeting, newLang);
              }}
              className="bg-transparent text-xs font-semibold text-slate-200 focus:outline-none cursor-pointer"
            >
              {INDIAN_LANGUAGES.map((l) => (
                <option
                  key={l.code}
                  value={l.code}
                  className="bg-slate-950 text-slate-100"
                >
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => setIsMuted(!isMuted)}
            className="p-2 rounded-lg bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-white transition-colors"
            title={isMuted ? "Unmute Voice" : "Mute Voice"}
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-sky-400" />
            )}
          </button>

          <Link
            href="/dashboard"
            className="px-3.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <Receipt className="w-3.5 h-3.5 text-sky-400" />
            <span>खाता बही (Ledger)</span>
          </Link>
        </div>
      </header>

      {/* Main Screen: 2-Column Grid */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left / Center Column: Voice Mode Stage (7 of 12 cols) */}
        <main className="lg:col-span-7 flex flex-col items-center justify-between p-6 relative overflow-y-auto">
          {/* Ambient Sky/Blue Aura */}
          <div
            className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full blur-[140px] pointer-events-none transition-all duration-700 ${
              voiceState === "listening"
                ? "bg-sky-500/30 scale-125"
                : voiceState === "speaking"
                ? "bg-blue-500/35 scale-125"
                : voiceState === "thinking"
                ? "bg-indigo-500/35 scale-115"
                : "bg-blue-600/20 scale-100"
            }`}
          />

          {/* Khata Approved Banner */}
          {khataNotification && (
            <div className="w-full max-w-lg mb-2 p-3 bg-emerald-950/70 border border-emerald-500/40 rounded-xl text-emerald-300 text-xs flex items-center gap-2.5 animate-in fade-in duration-300 z-10">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-medium">{khataNotification}</span>
            </div>
          )}

          {/* Smart Substitution Banner */}
          {substituteAlert && (
            <div className="w-full max-w-lg mb-4 p-3.5 bg-blue-950/60 border border-sky-500/50 rounded-xl text-xs space-y-1.5 animate-in fade-in duration-300 shadow-lg shadow-blue-950/50 z-10 backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-sky-300">
                  <AlertTriangle className="w-4 h-4 text-sky-400" />
                  स्टॉक अलर्ट: {substituteAlert.original} समाप्त है
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/40 text-emerald-300 font-bold font-mono">
                  {substituteAlert.diff} बचत
                </span>
              </div>
              <p className="text-slate-300">
                दुकानदार की सिफारिश:{" "}
                <span className="font-semibold text-white">
                  {substituteAlert.replacement}
                </span>{" "}
                (हल्का, शुद्ध एवं तत्काल उपलब्ध)।
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  sendVoiceMessage(`हाँ ${substituteAlert.replacement} दे दो`)
                }
                className="w-full mt-1 bg-blue-500/15 border-sky-400/40 hover:bg-blue-500/25 text-sky-200 font-semibold"
              >
                ✓ यह विकल्प स्वीकार करें (Add {substituteAlert.replacement})
              </Button>
            </div>
          )}

          {/* Center Stage: Component 1 (OrbBloop) when idle/listening/speaking, Component 2 (GeneratingOrb) when performing a task */}
          <div
            className="relative flex flex-col items-center justify-center my-auto cursor-pointer z-10"
            onClick={toggleVoiceSession}
          >
            <div className="relative flex items-center justify-center h-[260px] w-[260px]">
              {/* Component 1: OrbBloop — active on idle, listening & speaking (kept mounted for zero WebGPU re-init lag) */}
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${
                  voiceState === "thinking"
                    ? "opacity-0 scale-90 pointer-events-none"
                    : "opacity-100 scale-100"
                }`}
              >
                <OrbBloop
                  size={250}
                  state={currentBloopState}
                  audioMode={voiceState === "speaking" ? "file" : "ambient"}
                  audioElement={audioPlayerRef}
                  bloopColorMain={orbColors.main}
                  bloopColorLow={orbColors.low}
                  bloopColorMid={orbColors.mid}
                  bloopColorHigh={orbColors.high}
                  watercolorStrength={0.5}
                  watercolorAnimated={false}
                  className="drop-shadow-[0_0_55px_rgba(26,128,255,0.35)] hover:scale-105 transition-transform duration-300"
                />
              </div>

              {/* Component 2: GeneratingOrb — active while performing a task (checking stock, adding items, updating Khata, generating QR) */}
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${
                  voiceState === "thinking"
                    ? "opacity-100 scale-100"
                    : "opacity-0 scale-95 pointer-events-none"
                }`}
              >
                <GeneratingOrb
                  renderer="css"
                  size={250}
                  depth={1.0}
                  speed={2.0}
                  duration={2000}
                  stagger={100}
                  pop={1.15}
                  restOpacity={0.4}
                  textSize={1.2}
                  tracking={0}
                  text={taskLabel}
                  showText={true}
                  highlightColor="#ffffff"
                  haloColor="#60a5fa"
                  coreColor="#1a80ff"
                  haloColorAlt="#818cf8"
                  coreColorAlt="#1a33cc"
                  textColor="#ffffff"
                  playback={voiceState === "thinking" ? "play" : "pause"}
                  className="drop-shadow-[0_0_45px_rgba(26,128,255,0.4)]"
                />
              </div>
            </div>

            {/* Dynamic Status Pill */}
            <div className="mt-5 flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-900/90 border border-slate-800 text-xs font-medium backdrop-blur-md">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  voiceState === "listening"
                    ? "bg-sky-400 animate-ping"
                    : voiceState === "speaking"
                    ? "bg-blue-400 animate-bounce"
                    : voiceState === "thinking"
                    ? "bg-indigo-400 animate-pulse"
                    : "bg-slate-500"
                }`}
              />
              <span className="text-slate-200">
                {voiceState === "listening"
                  ? "👂 आप बोलिए, दुकानदार सुन रहा है..."
                  : voiceState === "speaking"
                  ? "🗣️ दुकानदार बोल रहा है..."
                  : voiceState === "thinking"
                  ? "⚡ स्टॉक व खाते की जांच हो रही है..."
                  : "ऑर्ब या माइक दबाकर बात शुरू करें (Tap to speak)"}
              </span>
            </div>
          </div>

          {/* Subtitles & Spoken Dialogue Box */}
          <div className="w-full max-w-xl space-y-2.5 my-3 z-10">
            {userTranscript && (
              <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl text-xs flex items-start gap-2.5 backdrop-blur-md">
                <span className="font-bold text-sky-400 uppercase tracking-wider text-[10px] shrink-0 pt-0.5">
                  YOU
                </span>
                <p className="text-slate-200">{userTranscript}</p>
              </div>
            )}

            <div className="p-3.5 bg-gradient-to-r from-slate-900/90 via-slate-900/90 to-blue-950/40 border border-sky-500/30 rounded-xl text-xs flex items-start gap-3 shadow-lg backdrop-blur-md">
              <span className="font-bold text-sky-400 uppercase tracking-wider text-[10px] shrink-0 pt-0.5">
                DUKAANDAAR
              </span>
              <p className="text-slate-100 font-medium leading-relaxed">
                {dukaandaarReply}
              </p>
            </div>
          </div>

          {/* Quick Voice Scenarios Pills */}
          <div className="w-full max-w-xl space-y-2 mt-2 z-10">
            <div className="flex items-center justify-between text-[11px] text-slate-500 uppercase tracking-wider font-semibold">
              <span>त्वरित आवाज परीक्षण (Quick Voice Scenarios)</span>
              <span>1-क्लिक परीक्षण</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {TEST_SCENARIOS.map((sc, idx) => (
                <button
                  key={idx}
                  onClick={() => sendVoiceMessage(sc.speech)}
                  className="p-2.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800 hover:border-sky-500/40 text-left transition-all group"
                >
                  <div className="text-[11px] font-bold text-sky-400 group-hover:text-sky-300">
                    {sc.title}
                  </div>
                  <div className="text-[11px] text-slate-300 truncate mt-0.5 font-sans">
                    &ldquo;{sc.speech}&rdquo;
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Hands-Free Mic Button */}
          <div className="mt-4 flex items-center gap-3 z-10">
            <button
              onClick={toggleVoiceSession}
              className={`flex items-center gap-2.5 px-6 py-2.5 rounded-full font-bold text-xs transition-all shadow-lg ${
                isSessionActive
                  ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30"
                  : "bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white shadow-blue-500/30"
              }`}
            >
              {isSessionActive ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>आवाज बंद करें (Stop Voice)</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>बोलना शुरू करें (Start Hands-Free Voice)</span>
                </>
              )}
            </button>
          </div>
        </main>

        {/* Right Column: Persistent Live Kirana Cart (5 of 12 cols) */}
        <aside className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-slate-800/80 bg-[#070b14]/80 flex flex-col justify-between p-6 overflow-hidden">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-sky-400" />
                <h2 className="text-base font-bold text-slate-100">
                  दुकान की टोकरी (Live Cart)
                </h2>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-900 text-sky-300 font-mono border border-slate-800">
                {cart.length} वस्तुएँ (Items)
              </span>
            </div>

            {/* Crafted Anatomy-Asset Isometric Counter Terminal & Soundbox Header */}
            <div className="mt-3 p-3 rounded-xl bg-gradient-to-br from-slate-900/90 via-[#080d1a] to-blue-950/30 border border-slate-800/90 flex items-center gap-3.5">
              <img
                src="/assets/kirana-soundbox.svg"
                alt="Kirana Voice Soundbox and Khata Ledger"
                className="w-20 h-20 shrink-0 rounded-lg border border-slate-800/80 bg-[#05070e]"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
                  <span className="text-[10px] font-mono uppercase tracking-wider text-sky-400 font-semibold">
                    Soundbox + Khata Synced
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-100 leading-snug">
                  Live Deterministic Billing
                </p>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Every voice order writes to Postgres Khata &amp; deducts live catalog stock.
                </p>
              </div>
            </div>

            {/* Cart Items List */}
            <div className="mt-3 space-y-2.5 max-h-[34vh] overflow-y-auto pr-1">
              {cart.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs flex flex-col items-center">
                  <img
                    src="/assets/kirana-soundbox.svg"
                    alt="Empty Kirana Counter"
                    className="w-28 h-28 opacity-85 mb-2"
                  />
                  <p className="text-slate-300 font-medium">आपकी टोकरी खाली है।</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    माइक पर बोलें: &ldquo;1 किलो चीनी और तेल दे दो&rdquo;
                  </p>
                </div>
              ) : (
                cart.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-900/70 border border-slate-800/90 rounded-xl flex items-center justify-between hover:border-sky-500/30 transition-colors"
                  >
                    <div className="flex-1 min-w-0 pr-3">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        ₹{item.price.toFixed(2)} per {item.unit}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="flex items-center gap-1.5 bg-slate-800/90 rounded-lg p-0.5 border border-slate-700">
                        <button
                          onClick={() => updateItemQty(idx, -1)}
                          className="p-1 rounded text-slate-400 hover:text-white transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold tabular-nums text-slate-100">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => updateItemQty(idx, 1)}
                          className="p-1 rounded text-slate-400 hover:text-white transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="w-16 text-right font-bold text-xs tabular-nums text-sky-400">
                        ₹{(item.price * item.qty).toFixed(2)}
                      </div>

                      <button
                        onClick={() => removeItem(idx)}
                        className="text-slate-600 hover:text-rose-400 transition-colors p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Cart Bottom Summary & Checkout Actions */}
          <div className="pt-4 border-t border-slate-800 space-y-4">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>सामान का मूल्य (Subtotal):</span>
                <span className="tabular-nums font-mono text-slate-200">
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>दुकान छूट (Kirana Discount):</span>
                <span className="tabular-nums font-mono text-emerald-400">
                  -₹0.00
                </span>
              </div>
              <div className="h-px bg-slate-800 my-1" />
              <div className="flex justify-between items-baseline pt-1">
                <span className="text-sm font-bold text-slate-200">
                  कुल देय राशि (Total Payable):
                </span>
                <span className="text-xl font-extrabold text-sky-400 tabular-nums">
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Khata Credit Headroom Progress */}
            <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 text-xs space-y-2">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">
                  खाता सीमा उपयोग (Khata Usage):
                </span>
                <span className="font-semibold text-slate-200">
                  ₹{(customer.currentKhata + cartTotal).toFixed(0)} / ₹
                  {customer.creditLimit}
                </span>
              </div>
              <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 rounded-full ${
                    customer.currentKhata + cartTotal > customer.creditLimit
                      ? "bg-rose-500"
                      : "bg-gradient-to-r from-blue-600 to-sky-400"
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      ((customer.currentKhata + cartTotal) /
                        customer.creditLimit) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>

            {/* Settle Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="outline"
                disabled={cart.length === 0}
                onClick={() => sendVoiceMessage("भैया खाते में लिख लो")}
                className="w-full bg-slate-900 border-slate-700 hover:bg-slate-800 hover:border-sky-500/50 text-sky-300 font-bold text-xs py-5 rounded-xl flex items-center justify-center gap-1.5 shadow"
              >
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                <span>खाते में लिखें (Add Khata)</span>
              </Button>

              <Button
                disabled={cart.length === 0}
                onClick={() => sendVoiceMessage("ऑनलाइन UPI से पे करूँगा")}
                className="w-full bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-bold text-xs py-5 rounded-xl flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/25"
              >
                <QrCode className="w-4 h-4" />
                <span>UPI से पे करें (Pay QR)</span>
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* Simulated Razorpay UPI Payment Modal */}
      {isRazorpayOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-sm w-full space-y-5 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-500/15 rounded-lg text-sky-400 font-bold text-xs">
                  Razorpay
                </div>
                <span className="text-sm font-bold text-white">
                  Instant UPI Checkout
                </span>
              </div>
              <button
                onClick={() => setIsRazorpayOpen(false)}
                className="text-slate-500 hover:text-white text-xs px-2 py-1"
              >
                ✕
              </button>
            </div>

            <div className="text-center space-y-1">
              <div className="text-xs text-slate-400">
                दुकान साथी मर्चेंट भुगतान
              </div>
              <div className="text-2xl font-black text-sky-400 tabular-nums">
                ₹{cartTotal.toFixed(2)}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl flex flex-col items-center justify-center mx-auto w-48 h-48 shadow-inner">
              <QrCode className="w-36 h-36 text-slate-950" />
              <div className="text-[10px] text-slate-600 font-mono mt-1 font-bold">
                dukaansaathi@razorpay
              </div>
            </div>

            <p className="text-[11px] text-center text-slate-400">
              किसी भी UPI ऐप (GPay, PhonePe, Paytm) से स्कैन करके भुगतान करें
            </p>

            <Button
              onClick={async () => {
                const paidTotal = cartTotal;
                const snapshot = [...cart];
                setIsRazorpayOpen(false);
                try {
                  const res = await fetch(`${BACKEND_URL}/api/voice/settle-upi`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      customer_id: 1,
                      cart: snapshot,
                      language: langRef.current,
                    }),
                  });
                  if (res.ok) {
                    const info = await res.json();
                    setCustomer((prev) => ({
                      ...prev,
                      currentKhata: info.new_balance ?? prev.currentKhata,
                    }));
                    setKhataNotification(
                      `UPI भुगतान सफल! Order #${info.order_id} (₹${paidTotal.toFixed(0)}) दर्ज हो गया।`
                    );
                    setTimeout(() => setKhataNotification(null), 5000);
                  }
                } catch {}
                setCart([]);
                playDukaandaarVoice(
                  "धन्यवाद भैया! ₹" +
                    paidTotal.toFixed(0) +
                    " का भुगतान प्राप्त हो गया है।"
                );
              }}
              className="w-full bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-bold text-xs py-3 rounded-xl"
            >
              ✓ भुगतान पूर्ण करें (Simulate Success)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
