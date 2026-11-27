"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
} from "livekit-client";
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
  Radio,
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

interface CustomerProfile {
  id: number;
  name: string;
  creditLimit: number;
  currentKhata: number;
}

interface RazorpayLinkInfo {
  link_id: string;
  short_url: string;
  qr_data_url: string;
  amount: number;
  status: string;
  live: boolean;
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

const INDIAN_LANGUAGES = [
  { code: "hi", name: "हिन्दी (Hindi)" },
  { code: "en", name: "English (Indian)" },
  { code: "kn", name: "ಕನ್ನಡ (Kannada)" },
  { code: "ta", name: "தமிழ் (Tamil)" },
  { code: "te", name: "తెలుగు (Telugu)" },
  { code: "bn", name: "বাংলা (Bengali)" },
  { code: "mr", name: "मराठी (Marathi)" },
  { code: "gu", name: "ગુજરાતી (Gujarati)" },
  { code: "ml", name: "മലയാളം (Malayalam)" },
];

const GREETINGS: Record<string, string> = {
  hi: "नमस्ते भैया! दुकान साथी में स्वागत है। ऑर्ब दबाकर लाइव बात शुरू करें।",
  en: "Hello bhaiya! Welcome to Dukaan Saathi. Tap the orb to start live voice.",
  kn: "ನಮಸ್ಕಾರ ಸರ್! ಅಂಗಡಿ ಸಾಥಿಗೆ ಸ್ವಾಗತ. ಲೈವ್ ಧ್ವನಿ ಪ್ರಾರಂಭಿಸಲು ಆರ್ಬ್ ಒತ್ತಿರಿ.",
  ta: "வணக்கம் ஐயா! கடை சாதிக்கு வரவேற்கிறோம். பேச ஆர்பை அழுத்தவும்.",
  te: "నమస్కారం అండి! దుకాణ్ సాథీకి స్వాగతం. మాట్లాడటానికి ఆర్బ్ నొక్కండి.",
  bn: "নমস্কার দাদা! দোকান সাথীতে স্বাগত। লাইভ ভয়েস শুরু করতে অর্ব ট্যাপ করুন।",
  mr: "नमस्कार भाऊ! दुकान साथीमध्ये स्वागत आहे. बोलण्यासाठी ऑर्ब टॅप करा.",
  gu: "નમસ્તે ભાઈ! દુકાન સાથીમાં સ્વાગત છે. બોલવા માટે ઓર્બ દબાવો.",
  ml: "നമസ്കാരം ചേട്ടാ! കടയിലേക്ക് സ്വാഗതം. സംസാരിക്കാൻ ഓർബ് അമർത്തുക.",
};

const TEST_SCENARIOS = [
  {
    title: "1. Out-of-Stock Oil Check",
    speech: "भैया Saffola oil hai kya?",
  },
  {
    title: "2. Confirm Substitute + Sugar",
    speech: "हाँ Fortune दे दो और 2 किलो चीनी भी",
  },
  {
    title: "3. Settle on Kirana Khata",
    speech: "भैया खाते में लिख लो",
  },
  {
    title: "4. Pay via Razorpay UPI",
    speech: "ऑनलाइन UPI से पे करूँगा",
  },
];

export default function DukaanSaathiVoicePage() {
  const [selectedLanguage, setSelectedLanguage] = useState("hi");
  const [voiceState, setVoiceState] = useState<
    "idle" | "listening" | "thinking" | "speaking"
  >("idle");
  const [taskLabel, setTaskLabel] = useState("Generating");
  const [isLiveKitConnected, setIsLiveKitConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [dukaandaarReply, setDukaandaarReply] = useState(GREETINGS.hi);
  const [history, setHistory] = useState<MessageTurn[]>([
    { role: "dukaandaar", text: GREETINGS.hi },
  ]);

  const [substituteAlert, setSubstituteAlert] = useState<{
    original: string;
    replacement: string;
    diff: string;
  } | null>(null);

  const [cart, setCart] = useState<CartItem[]>([
    { name: "Tata Salt Iodized", qty: 1, unit: "packet", price: 28 },
  ]);
  const [customersList, setCustomersList] = useState<CustomerProfile[]>([]);
  const [customer, setCustomer] = useState<CustomerProfile>({
    id: 1,
    name: "Ramesh Kumar",
    creditLimit: 2000,
    currentKhata: 340,
  });

  const [isMuted, setIsMuted] = useState(false);
  const [isRazorpayOpen, setIsRazorpayOpen] = useState(false);
  const [razorpayLink, setRazorpayLink] = useState<RazorpayLinkInfo | null>(
    null
  );
  const [razorpayLoading, setRazorpayLoading] = useState(false);
  const [khataNotification, setKhataNotification] = useState<string | null>(
    null
  );

  // Refs
  const roomRef = useRef<Room | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const langRef = useRef(selectedLanguage);
  langRef.current = selectedLanguage;
  const customerRef = useRef<CustomerProfile>(customer);
  customerRef.current = customer;
  const settlingUpiRef = useRef(false);

  const refreshCustomers = () => {
    fetch(`${BACKEND_URL}/api/customers`)
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          const mapped: CustomerProfile[] = list.map(
            (c: Record<string, unknown>) => ({
              id: Number(c.id),
              name: String(c.name || "Customer"),
              creditLimit: Number(c.credit_limit) || 2000,
              currentKhata: Number(c.current_balance) || 0,
            })
          );
          setCustomersList(mapped);
          const active =
            mapped.find((c) => c.id === customerRef.current.id) || mapped[0];
          if (active) setCustomer(active);
        }
      })
      .catch(() => { });
  };

  // Hydrate all customer Khata accounts from DB on mount
  useEffect(() => {
    refreshCustomers();
    return () => {
      if (roomRef.current) {
        roomRef.current.disconnect();
        roomRef.current = null;
      }
    };
  }, []);

  const openRazorpayCheckout = async (preloaded?: RazorpayLinkInfo | null) => {
    const amount = cartRef.current.reduce(
      (acc, item) => acc + item.price * item.qty,
      0
    );
    settlingUpiRef.current = false;
    setIsRazorpayOpen(true);
    if (preloaded && preloaded.qr_data_url) {
      setRazorpayLink(preloaded);
      setRazorpayLoading(false);
      return;
    }
    setRazorpayLink(null);
    setRazorpayLoading(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/voice/razorpay-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerRef.current.id,
          amount: Math.max(1, amount),
          description: `Dukaan Saathi (${customerRef.current.name})`,
        }),
      });
      if (res.ok) {
        setRazorpayLink(await res.json());
      }
    } catch {
    } finally {
      setRazorpayLoading(false);
    }
  };

  const completeUpiSettlement = async (referenceId?: string) => {
    if (settlingUpiRef.current) return;
    settlingUpiRef.current = true;
    const snapshot = [...cartRef.current];
    const paidTotal = snapshot.reduce((acc, i) => acc + i.price * i.qty, 0);
    setIsRazorpayOpen(false);
    setRazorpayLink(null);
    try {
      const res = await fetch(`${BACKEND_URL}/api/voice/settle-upi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerRef.current.id,
          cart: snapshot,
          language: langRef.current,
          reference_id: referenceId || undefined,
        }),
      });
      if (res.ok) {
        const info = await res.json();
        setCustomer((prev) => ({
          ...prev,
          currentKhata: info.new_balance ?? prev.currentKhata,
        }));
        setKhataNotification(
          `Razorpay UPI भुगतान सफल! Order #${info.order_id} (₹${paidTotal.toFixed(0)}) दर्ज हो गया।`
        );
        setTimeout(() => setKhataNotification(null), 6000);
        refreshCustomers();
      }
    } catch {}
    setCart([]);
    publishLiveKitData({ type: "sync_cart", cart: [] });
    publishLiveKitData({ type: "upi_paid", amount: paidTotal });
    settlingUpiRef.current = false;
  };

  // Auto-poll live Razorpay Test Mode Payment Link every 2s while modal is open
  useEffect(() => {
    if (!isRazorpayOpen || !razorpayLink?.live || !razorpayLink.link_id) return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const r = await fetch(
          `${BACKEND_URL}/api/voice/razorpay-link/${encodeURIComponent(
            razorpayLink.link_id
          )}/status`
        );
        if (!r.ok || !active) return;
        const statusData = await r.json();
        if (statusData?.paid) {
          clearInterval(timer);
          await completeUpiSettlement(razorpayLink.link_id);
        }
      } catch {}
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isRazorpayOpen, razorpayLink?.link_id, razorpayLink?.live]);

  // Mute / unmute agent audio element
  useEffect(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const currentBloopState: BloopState =
    voiceState === "listening"
      ? BloopState.listen
      : voiceState === "thinking"
        ? BloopState.think
        : voiceState === "speaking"
          ? BloopState.speak
          : BloopState.idle;

  const orbColors = BLOOP_PALETTES[BloopPaletteName.blue];

  const publishLiveKitData = (payload: Record<string, unknown>) => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return false;
    try {
      room.localParticipant.publishData(
        new TextEncoder().encode(JSON.stringify(payload)),
        { reliable: true }
      );
      return true;
    } catch {
      return false;
    }
  };

  // Connect or disconnect full-duplex LiveKit WebRTC Voice Session
  const toggleVoiceSession = async () => {
    if (isLiveKitConnected || roomRef.current) {
      try {
        await roomRef.current?.disconnect();
      } catch { }
      roomRef.current = null;
      setIsLiveKitConnected(false);
      setVoiceState("idle");
      return;
    }

    setIsConnecting(true);
    setTaskLabel("Connecting");
    setVoiceState("thinking");

    try {
      const tokenRes = await fetch(`${BACKEND_URL}/api/voice/livekit-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerRef.current.id,
          language: langRef.current,
          cart: cartRef.current,
        }),
      });
      if (!tokenRes.ok) throw new Error("Failed to mint LiveKit token");
      const { url, token } = await tokenRes.json();

      const room = new Room({ adaptiveStream: true, dynacast: true });

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio && audioPlayerRef.current) {
          track.attach(audioPlayerRef.current);
          audioPlayerRef.current.muted = isMuted;
          audioPlayerRef.current.play().catch(() => { });
        }
      });

      room.on(RoomEvent.DataReceived, (bytes: Uint8Array) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(bytes));
          if (msg.type === "agent_state") {
            const st = String(msg.state || "");
            if (st.includes("speak")) {
              setVoiceState("speaking");
              setTaskLabel("Thinking");
            } else if (st.includes("think")) {
              setTaskLabel((prev) =>
                prev === "Connecting" ? "Thinking" : prev
              );
              setVoiceState("thinking");
            } else {
              setVoiceState("listening");
              setTaskLabel("Thinking");
            }
          } else if (msg.type === "task_status" && msg.label) {
            setTaskLabel(msg.label);
            setVoiceState("thinking");
          } else if (msg.type === "user_transcript" && msg.text) {
            setUserTranscript(msg.text);
            setHistory((prev) => [...prev, { role: "user", text: msg.text }]);
          } else if (msg.type === "agent_transcript" && msg.text) {
            setDukaandaarReply(msg.text);
            setHistory((prev) => [
              ...prev,
              { role: "dukaandaar", text: msg.text },
            ]);
          } else if (msg.type === "cart_update" && Array.isArray(msg.cart)) {
            setCart(msg.cart);
            if (msg.substitute === null) setSubstituteAlert(null);
          } else if (msg.type === "substitute_alert" && msg.substitute) {
            setSubstituteAlert(msg.substitute);
          } else if (msg.type === "customer_updated" && msg.customer) {
            const c = msg.customer;
            const updated: CustomerProfile = {
              id: Number(c.id),
              name: String(c.name),
              creditLimit: Number(c.credit_limit) || 2000,
              currentKhata: Number(c.current_balance) || 0,
            };
            setCustomer(updated);
            refreshCustomers();
            setKhataNotification(
              `खाता सक्रिय: ${updated.name} (बकाया ₹${updated.currentKhata.toFixed(0)} / सीमा ₹${updated.creditLimit})`
            );
            setTimeout(() => setKhataNotification(null), 4000);
          } else if (msg.type === "khata_settled" && msg.ledger_update) {
            setCart([]);
            setCustomer((prev) => ({
              ...prev,
              currentKhata: msg.ledger_update.new_balance,
            }));
            refreshCustomers();
            const who = msg.ledger_update.customer_name || customerRef.current.name;
            setKhataNotification(
              `${who} का खाता स्वीकृत! Order #${msg.ledger_update.order_id} बही-खाते में दर्ज हो गया।`
            );
            setTimeout(() => setKhataNotification(null), 5000);
          } else if (msg.type === "open_razorpay") {
            openRazorpayCheckout(msg.razorpay_link || null);
          }
        } catch { }
      });

      room.on(RoomEvent.Disconnected, () => {
        setIsLiveKitConnected(false);
        setVoiceState("idle");
        setTaskLabel("Thinking");
        roomRef.current = null;
      });

      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      roomRef.current = room;
      setIsLiveKitConnected(true);
      setTaskLabel("Thinking");
      setVoiceState("listening");
    } catch (err) {
      console.error("LiveKit connect error:", err);
      setKhataNotification(
        "LiveKit server not reachable. Make sure livekit-server & livekit_agent are running."
      );
      setTimeout(() => setKhataNotification(null), 5000);
      setVoiceState("idle");
    } finally {
      setIsConnecting(false);
    }
  };

  // Fallback audio player only when clicking quick buttons outside an active LiveKit session
  const playRestAudio = async (
    text: string,
    inlineAudio?: { b64: string; mime: string }
  ) => {
    if (isMuted || isLiveKitConnected) return;
    const srcUrl = inlineAudio?.b64
      ? `data:${inlineAudio.mime || "audio/ogg"};base64,${inlineAudio.b64}`
      : `${BACKEND_URL}/api/voice/tts?text=${encodeURIComponent(
        text
      )}&lang=${langRef.current}`;
    const el = audioPlayerRef.current;
    if (el) {
      try {
        el.pause();
        el.src = srcUrl;
        el.load();
        await el.play();
      } catch { }
    }
  };

  // Send a 1-click scenario or action (routes through LiveKit if connected, else REST API)
  const sendVoiceMessage = async (text: string) => {
    if (!text.trim()) return;

    const lower = text.toLowerCase();
    if (lower.includes("remove") || lower.includes("hata") || lower.includes("हटा")) {
      setTaskLabel("Removing Item");
    } else if (lower.includes("fortune") || lower.includes("cheeni") || lower.includes("दे दो")) {
      setTaskLabel("Adding Item");
    } else if (lower.includes("khate") || lower.includes("खाते")) {
      setTaskLabel("Adding to Khata");
    } else if (lower.includes("upi") || lower.includes("qr") || lower.includes("पे")) {
      setTaskLabel("Creating UPI QR");
    } else if (lower.includes("saffola") || lower.includes("सफोला")) {
      setTaskLabel("Checking Stock");
    } else {
      setTaskLabel("Thinking");
    }

    setVoiceState("thinking");
    setUserTranscript(text);

    // Prefer live LiveKit session Data Channel
    if (publishLiveKitData({ type: "user_text", text })) {
      return;
    }

    // Direct REST turn if user clicked a quick button before connecting LiveKit
    const updatedHistory = [...history, { role: "user" as const, text }];
    setHistory(updatedHistory);

    try {
      const res = await fetch(`${BACKEND_URL}/api/voice/dukaandaar-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: updatedHistory.slice(-4),
          cart: cartRef.current,
          customer_id: customerRef.current.id,
          language: langRef.current,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const reply = data.dukaandaar_spoken_reply || "जी भैया, लिख लिया है।";
        setDukaandaarReply(reply);
        setHistory((prev) => [...prev, { role: "dukaandaar", text: reply }]);
        setSubstituteAlert(data.suggested_substitute || null);
        if (Array.isArray(data.updated_cart) && (data.updated_cart.length > 0 || data.khata_approved)) {
          setCart(data.updated_cart);
        }
        if (data.razorpay_requested) openRazorpayCheckout(null);
        if (data.khata_approved && data.ledger_update) {
          setCustomer((prev) => ({
            ...prev,
            currentKhata: data.ledger_update.new_balance,
          }));
          setKhataNotification(
            `खाता स्वीकृत! Order #${data.ledger_update.order_id} बही-खाते में दर्ज हो गया।`
          );
          setTimeout(() => setKhataNotification(null), 5000);
        }
        await playRestAudio(
          reply,
          data.audio_b64 && data.audio_mime
            ? { b64: data.audio_b64, mime: data.audio_mime }
            : undefined
        );
      }
    } catch {
      setVoiceState("idle");
    }
  };

  const updateItemQty = (index: number, delta: number) => {
    setCart((prev) => {
      const updated = [...prev];
      const newQty = updated[index].qty + delta;
      const next =
        newQty <= 0
          ? updated.filter((_, i) => i !== index)
          : updated.map((item, i) => (i === index ? { ...item, qty: newQty } : item));
      publishLiveKitData({ type: "sync_cart", cart: next });
      return next;
    });
  };

  const removeItem = (index: number) => {
    setCart((prev) => {
      const next = prev.filter((_, i) => i !== index);
      publishLiveKitData({ type: "sync_cart", cart: next });
      return next;
    });
  };

  const cartTotal = cart.reduce((acc, item) => acc + item.price * item.qty, 0);
  const remainingHeadroom = Math.max(
    0,
    customer.creditLimit - customer.currentKhata
  );

  return (
    <div className="flex flex-col h-screen w-screen bg-[#05070e] text-slate-100 overflow-hidden font-sans select-none">
      {/* Audio Element attached to LiveKit Remote Audio Track (or REST fallback) */}
      <audio
        ref={audioPlayerRef}
        autoPlay
        crossOrigin="anonymous"
        onPlay={() => {
          if (!isLiveKitConnected) setVoiceState("speaking");
        }}
        onEnded={() => {
          if (!isLiveKitConnected) setVoiceState("idle");
        }}
        className="hidden"
      />

      {/* Top Header */}
      <header className="h-16 border-b border-slate-800/80 px-6 flex items-center justify-between bg-[#070b14]/80 backdrop-blur-md z-20 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-sky-500/30">
            <span
              className={`h-2 w-2 rounded-full ${isLiveKitConnected
                ? "bg-emerald-400 animate-pulse"
                : "bg-sky-400 animate-pulse"
                }`}
            />
            <span className="text-sm font-bold tracking-tight text-sky-300">
              दुकान साथी
            </span>
            <span className="text-[11px] font-mono uppercase bg-blue-500/20 text-sky-200 px-1.5 py-0.5 rounded flex items-center gap-1">
              <Radio className="w-3 h-3" />
              {isLiveKitConnected ? "LiveKit WebRTC" : "Voice Mode"}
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
            <UserCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            {customersList.length > 0 ? (
              <select
                value={customer.id}
                onChange={(e) => {
                  const chosen = customersList.find(
                    (c) => c.id === Number(e.target.value)
                  );
                  if (chosen) {
                    setCustomer(chosen);
                    publishLiveKitData({
                      type: "set_customer",
                      customer_id: chosen.id,
                      name: chosen.name,
                    });
                  }
                }}
                className="bg-transparent font-semibold text-slate-100 focus:outline-none cursor-pointer"
              >
                {customersList.map((c) => (
                  <option
                    key={c.id}
                    value={c.id}
                    className="bg-slate-950 text-slate-100"
                  >
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-medium">{customer.name}</span>
            )}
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
                publishLiveKitData({ type: "set_language", language: newLang });
                const greeting = GREETINGS[newLang] || GREETINGS.hi;
                setDukaandaarReply(greeting);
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
        {/* Left / Center Column: LiveKit Voice Stage (7 of 12 cols) */}
        <main className="lg:col-span-7 flex flex-col items-center justify-between p-6 relative overflow-y-auto">
          <div
            className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full blur-[140px] pointer-events-none transition-all duration-700 ${voiceState === "listening"
              ? "bg-sky-500/30 scale-125"
              : voiceState === "speaking"
                ? "bg-blue-500/35 scale-125"
                : voiceState === "thinking"
                  ? "bg-indigo-500/35 scale-115"
                  : "bg-blue-600/20 scale-100"
              }`}
          />

          {khataNotification && (
            <div className="w-full max-w-lg mb-2 p-3 bg-emerald-950/70 border border-emerald-500/40 rounded-xl text-emerald-300 text-xs flex items-center gap-2.5 animate-in fade-in duration-300 z-10">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-medium">{khataNotification}</span>
            </div>
          )}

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

          {/* Center Stage: Component 1 (OrbBloop) + Component 2 (GeneratingOrb) — UNTOUCHED */}
          <div
            className="relative flex flex-col items-center justify-center my-auto cursor-pointer z-10"
            onClick={toggleVoiceSession}
          >
            <div className="relative flex items-center justify-center h-[260px] w-[260px]">
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${voiceState === "thinking"
                  ? "opacity-0 scale-90 pointer-events-none"
                  : "opacity-100 scale-100"
                  }`}
              >
                <OrbBloop
                  size={250}
                  state={currentBloopState}
                  audioMode={
                    voiceState === "listening"
                      ? "mic"
                      : voiceState === "speaking"
                        ? "file"
                        : "ambient"
                  }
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

              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${voiceState === "thinking"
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

            <div className="mt-5 flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-900/90 border border-slate-800 text-xs font-medium backdrop-blur-md">
              <span
                className={`h-2.5 w-2.5 rounded-full ${voiceState === "listening"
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
                  ? "👂 आप बोलिए, दुकानदार लाइव सुन रहा है (LiveKit WebRTC)..."
                  : voiceState === "speaking"
                  ? "🗣️ दुकानदार बोल रहा है (बोलकर बीच में रोक सकते हैं)..."
                  : voiceState === "thinking"
                  ? `⚡ ${taskLabel}...`
                  : "ऑर्ब या बटन दबाकर लाइव वॉइस शुरू करें (Start LiveKit Voice)"}
              </span>
            </div>
          </div>

          {/* Subtitles */}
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

          {/* Quick Scenarios */}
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

          {/* LiveKit Connect / Disconnect Button */}
          <div className="mt-4 flex items-center gap-3 z-10">
            <button
              disabled={isConnecting}
              onClick={toggleVoiceSession}
              className={`flex items-center gap-2.5 px-6 py-2.5 rounded-full font-bold text-xs transition-all shadow-lg disabled:opacity-60 ${isLiveKitConnected
                ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30"
                : "bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white shadow-blue-500/30"
                }`}
            >
              {isLiveKitConnected ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>कॉल समाप्त करें (End LiveKit Voice)</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>
                    {isConnecting
                      ? "कनेक्ट हो रहा है..."
                      : "लाइव बात शुरू करें (Start LiveKit Voice)"}
                  </span>
                </>
              )}
            </button>
          </div>
        </main>

        {/* Right Column: Persistent Live Kirana Cart + Anatomy-Asset Soundbox */}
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

            {/* Crafted Anatomy-Asset Isometric Counter Terminal */}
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
                    LiveKit + Khata Synced
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-100 leading-snug">
                  Full-Duplex Deterministic Billing
                </p>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Silero VAD + real-time DB Khata ledger &amp; live catalog stock deduction.
                </p>
              </div>
            </div>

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
                  className={`h-full transition-all duration-500 rounded-full ${customer.currentKhata + cartTotal > customer.creditLimit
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
                onClick={() => openRazorpayCheckout(null)}
                className="w-full bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-bold text-xs py-5 rounded-xl flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/25"
              >
                <QrCode className="w-4 h-4" />
                <span>UPI से पे करें (Pay QR)</span>
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* Live Razorpay Test Mode UPI Checkout Modal */}
      {isRazorpayOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-500/15 rounded-lg text-sky-400 font-bold text-xs">
                  Razorpay
                </div>
                <span className="text-sm font-bold text-white">
                  Live Test UPI Checkout
                </span>
              </div>
              <button
                onClick={() => {
                  setIsRazorpayOpen(false);
                  setRazorpayLink(null);
                }}
                className="text-slate-500 hover:text-white text-xs px-2 py-1"
              >
                ✕
              </button>
            </div>

            <div className="text-center space-y-1">
              <div className="text-xs text-slate-400">
                दुकान साथी • {customer.name}
              </div>
              <div className="text-2xl font-black text-sky-400 tabular-nums">
                ₹{(razorpayLink?.amount ?? cartTotal).toFixed(2)}
              </div>
              {razorpayLink?.live && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-500/40 text-[10px] font-mono text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
                  Listening for Razorpay payment...
                </div>
              )}
            </div>

            <div className="bg-white p-3 rounded-xl flex flex-col items-center justify-center mx-auto w-56 h-56 shadow-inner">
              {razorpayLoading || !razorpayLink?.qr_data_url ? (
                <div className="text-xs text-slate-500 font-medium animate-pulse">
                  Creating Razorpay QR...
                </div>
              ) : (
                <img
                  src={razorpayLink.qr_data_url}
                  alt="Scan to open Razorpay Test UPI Checkout"
                  className="w-48 h-48 object-contain"
                />
              )}
            </div>

            <p className="text-[11px] text-center text-slate-400 leading-relaxed">
              फोन कैमरे से स्कैन करें → Razorpay में{" "}
              <span className="text-sky-300 font-mono">UPI / success@razorpay</span>{" "}
              चुनें। भुगतान होते ही यहाँ अपने-आप कन्फर्म हो जाएगा।
            </p>

            {razorpayLink?.short_url && razorpayLink.live && (
              <a
                href={razorpayLink.short_url}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full text-center py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-semibold text-xs transition-colors"
              >
                Open Razorpay Checkout in Browser ↗
              </a>
            )}

            <Button
              onClick={() => completeUpiSettlement(razorpayLink?.link_id)}
              className="w-full bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-bold text-xs py-3 rounded-xl"
            >
              ✓ भुगतान पूर्ण करें (Instant Test Confirm)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
