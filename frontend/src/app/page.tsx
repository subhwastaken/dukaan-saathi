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
  Sparkles,
  ExternalLink,
  X,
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
  { code: "auto", name: "✨ Auto (All 9 Languages)" },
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

const LANGUAGE_LABELS: Record<string, string> = {
  hi: "हिन्दी (Hindi)",
  en: "English",
  kn: "ಕನ್ನಡ (Kannada)",
  ta: "தமிழ் (Tamil)",
  te: "తెలుగు (Telugu)",
  bn: "বাংলা (Bengali)",
  mr: "मराठी (Marathi)",
  gu: "ગુજરાતી (Gujarati)",
  ml: "മലയാളം (Malayalam)",
};

const formatDetectedLanguage = (code: string): string => {
  const short = code.toLowerCase().split("-")[0];
  return LANGUAGE_LABELS[short] || code;
};

const GREETINGS: Record<string, string> = {
  auto: "नमस्ते भैया! Welcome to Dukaan Saathi — आप किसी भी भारतीय भाषा में बोल सकते हैं। ऑर्ब दबाकर लाइव बात शुरू करें।",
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
  const [selectedLanguage, setSelectedLanguage] = useState("auto");
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<
    "idle" | "listening" | "thinking" | "speaking"
  >("idle");
  const [taskLabel, setTaskLabel] = useState("Generating");
  const [isLiveKitConnected, setIsLiveKitConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [dukaandaarReply, setDukaandaarReply] = useState(GREETINGS.auto);
  const [history, setHistory] = useState<MessageTurn[]>([
    { role: "dukaandaar", text: GREETINGS.auto },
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
  const [customerConfirmed, setCustomerConfirmed] = useState(false);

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
  const customerConfirmedRef = useRef(customerConfirmed);
  customerConfirmedRef.current = customerConfirmed;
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
      .catch(() => {});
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
      } catch {}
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
          customer_confirmed: customerConfirmedRef.current,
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
          audioPlayerRef.current.play().catch(() => {});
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
          } else if (msg.type === "language_detected" && msg.language) {
            setDetectedLanguage(String(msg.language));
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
            setCustomerConfirmed(true);
            customerConfirmedRef.current = true;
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
            const who =
              msg.ledger_update.customer_name || customerRef.current.name;
            setKhataNotification(
              `${who} का खाता स्वीकृत! Order #${msg.ledger_update.order_id} बही-खाते में दर्ज हो गया।`
            );
            setTimeout(() => setKhataNotification(null), 5000);
          } else if (msg.type === "open_razorpay") {
            openRazorpayCheckout(msg.razorpay_link || null);
          }
        } catch {}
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
      } catch {}
    }
  };

  // Send a 1-click scenario or action (routes through LiveKit if connected, else REST API)
  const sendVoiceMessage = async (text: string) => {
    if (!text.trim()) return;

    const lower = text.toLowerCase();
    if (
      lower.includes("remove") ||
      lower.includes("hata") ||
      lower.includes("हटा")
    ) {
      setTaskLabel("Removing Item");
    } else if (
      lower.includes("fortune") ||
      lower.includes("cheeni") ||
      lower.includes("दे दो")
    ) {
      setTaskLabel("Adding Item");
    } else if (lower.includes("khate") || lower.includes("खाते")) {
      setTaskLabel("Adding to Khata");
    } else if (
      lower.includes("upi") ||
      lower.includes("qr") ||
      lower.includes("पे")
    ) {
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
        if (
          Array.isArray(data.updated_cart) &&
          (data.updated_cart.length > 0 || data.khata_approved)
        ) {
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
          : updated.map((item, i) =>
              i === index ? { ...item, qty: newQty } : item
            );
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
  const projectedKhata = customer.currentKhata + cartTotal;
  const khataRatio = Math.min(100, (projectedKhata / customer.creditLimit) * 100);
  const isOverLimit = projectedKhata > customer.creditLimit;

  return (
    <div className="relative flex flex-col h-screen w-screen sarvam-canvas text-[#13121E] overflow-hidden font-sans select-none">
      {/* Ambient Sarvam-inspired Aurora Mesh Blobs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-28 -left-24 w-[34rem] h-[34rem] rounded-full bg-[#FDBA74]/30 blur-[120px]" />
        <div className="absolute -top-20 right-[-6rem] w-[36rem] h-[36rem] rounded-full bg-[#A5B4FC]/35 blur-[130px]" />
        <div className="absolute -bottom-32 left-1/4 w-[32rem] h-[32rem] rounded-full bg-[#7DD3FC]/30 blur-[120px]" />
        <div className="absolute bottom-8 right-1/4 w-[24rem] h-[24rem] rounded-full bg-[#BBF7D0]/20 blur-[110px]" />
      </div>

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

      {/* Floating Curved Frosted Glass Top Pill Bar */}
      <header className="px-5 pt-4 shrink-0 z-20">
        <div className="sarvam-glass-pill rounded-full px-4 py-2 flex items-center justify-between gap-3">
          {/* Brand + LiveKit Badge + Telegram Bot */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/85 border border-indigo-100/90 shadow-xs">
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                  isLiveKitConnected
                    ? "bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.65)]"
                    : "bg-[#4F46E5] animate-pulse"
                }`}
              />
              <span className="text-sm font-extrabold tracking-tight text-[#13121E]">
                दुकान साथी
              </span>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full flex items-center gap-1 font-semibold ${
                  isLiveKitConnected
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                    : "bg-indigo-50 text-indigo-700 border border-indigo-200/80"
                }`}
              >
                <Radio className="w-3 h-3" />
                {isLiveKitConnected ? "LiveKit WebRTC" : "Voice Mode"}
              </span>
            </div>

            <a
              href="https://t.me/DukaanSaathi_Bot"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden md:flex items-center gap-1.5 text-xs font-medium text-[#4B526E] hover:text-[#2563EB] px-3 py-1.5 rounded-full bg-white/70 hover:bg-white border border-slate-200/75 transition-all"
            >
              <Send className="w-3 h-3 text-[#2563EB]" />
              <span>@DukaanSaathi_Bot</span>
            </a>
          </div>

          {/* Customer Khata Switcher & Balance Pills */}
          <div className="hidden xl:flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/75 border border-slate-200/80 text-xs shadow-xs">
            <div className="flex items-center gap-1.5 text-[#13121E]">
              <UserCheck
                className={`w-3.5 h-3.5 shrink-0 ${
                  customerConfirmed ? "text-emerald-600" : "text-[#4F46E5]"
                }`}
              />
              {customersList.length > 0 ? (
                <select
                  value={customer.id}
                  onChange={(e) => {
                    const chosen = customersList.find(
                      (c) => c.id === Number(e.target.value)
                    );
                    if (chosen) {
                      setCustomer(chosen);
                      setCustomerConfirmed(true);
                      customerConfirmedRef.current = true;
                      publishLiveKitData({
                        type: "set_customer",
                        customer_id: chosen.id,
                        name: chosen.name,
                      });
                    }
                  }}
                  className="bg-transparent font-bold text-[#13121E] focus:outline-none cursor-pointer pr-1"
                >
                  {customersList.map((c) => (
                    <option
                      key={c.id}
                      value={c.id}
                      className="bg-white text-[#13121E]"
                    >
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-bold">{customer.name}</span>
              )}
            </div>
            <div className="h-3.5 w-px bg-slate-200" />
            <div className="text-slate-600">
              सीमा:{" "}
              <span className="tabular-nums font-bold text-[#13121E]">
                ₹{customer.creditLimit}
              </span>
            </div>
            <div className="h-3.5 w-px bg-slate-200" />
            <div className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 text-amber-800">
              खाता:{" "}
              <span className="tabular-nums font-bold text-orange-700">
                ₹{customer.currentKhata}
              </span>
            </div>
            <div className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700">
              शेष:{" "}
              <span className="tabular-nums font-bold">
                ₹{remainingHeadroom}
              </span>
            </div>
          </div>

          {/* Right Controls: Language Selector, Mute, Ledger Link */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 border border-slate-200/80 text-xs shadow-xs">
              <Globe className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" />
              <select
                value={selectedLanguage}
                onChange={(e) => {
                  const newLang = e.target.value;
                  setSelectedLanguage(newLang);
                  langRef.current = newLang;
                  if (newLang !== "auto") {
                    setDetectedLanguage(null);
                  }
                  publishLiveKitData({
                    type: "set_language",
                    language: newLang,
                  });
                  const greeting = GREETINGS[newLang] || GREETINGS.auto;
                  setDukaandaarReply(greeting);
                }}
                className="bg-transparent text-xs font-semibold text-[#13121E] focus:outline-none cursor-pointer max-w-[165px]"
              >
                {INDIAN_LANGUAGES.map((l) => (
                  <option
                    key={l.code}
                    value={l.code}
                    className="bg-white text-[#13121E]"
                  >
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setIsMuted(!isMuted)}
              className="p-2 rounded-full bg-white/80 hover:bg-white border border-slate-200/80 text-[#4B526E] hover:text-[#13121E] transition-all shadow-xs"
              title={isMuted ? "Unmute Voice" : "Mute Voice"}
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-rose-500" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#2563EB]" />
              )}
            </button>

            <Link
              href="/dashboard"
              className="px-4 py-1.5 rounded-full bg-[#13121E] hover:bg-[#232136] text-white text-xs font-semibold transition-all shadow-sm flex items-center gap-1.5"
            >
              <Receipt className="w-3.5 h-3.5 text-sky-300" />
              <span>खाता बही (Ledger)</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Spacious 2-Column Curved Frosted Glass Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 pt-4 overflow-hidden z-10 min-h-0">
        {/* Left / Center Panel: LiveKit Voice Stage (7 of 12 cols) */}
        <main className="lg:col-span-7 sarvam-glass rounded-[28px] flex flex-col items-center justify-between p-6 relative overflow-y-auto min-h-0">
          {/* Dynamic Soft Aura Behind Orb */}
          <div
            className={`absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] h-[26rem] rounded-full blur-[110px] pointer-events-none transition-all duration-700 ${
              voiceState === "listening"
                ? "bg-sky-300/45 scale-120"
                : voiceState === "speaking"
                  ? "bg-indigo-300/45 scale-120"
                  : voiceState === "thinking"
                    ? "bg-amber-300/35 scale-110"
                    : "bg-blue-200/35 scale-100"
            }`}
          />

          {/* Top Alerts Stack */}
          <div className="w-full max-w-xl space-y-2.5 z-10 shrink-0">
            {khataNotification && (
              <div className="w-full p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-2xl text-emerald-900 text-xs flex items-center gap-2.5 shadow-sm animate-in fade-in duration-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-semibold">{khataNotification}</span>
              </div>
            )}

            {substituteAlert && (
              <div className="w-full p-4 bg-gradient-to-br from-amber-50/95 via-white/95 to-orange-50/90 border border-amber-200/90 rounded-2xl text-xs space-y-2 animate-in fade-in duration-300 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
                    स्टॉक अलर्ट: {substituteAlert.original} समाप्त है
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold font-mono text-[11px]">
                    {substituteAlert.diff} बचत
                  </span>
                </div>
                <p className="text-[#4B526E] leading-relaxed">
                  दुकानदार की सिफारिश:{" "}
                  <span className="font-bold text-[#13121E]">
                    {substituteAlert.replacement}
                  </span>{" "}
                  (हल्का, शुद्ध एवं तत्काल उपलब्ध)।
                </p>
                <Button
                  size="sm"
                  onClick={() =>
                    sendVoiceMessage(`हाँ ${substituteAlert.replacement} दे दो`)
                  }
                  className="w-full mt-1 rounded-full bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#6366F1] hover:brightness-105 text-white font-semibold shadow-sm"
                >
                  ✓ यह विकल्प स्वीकार करें (Add {substituteAlert.replacement})
                </Button>
              </div>
            )}
          </div>

          {/* Center Stage: Component 1 (OrbBloop) + Component 2 (GeneratingOrb) */}
          <div
            className="relative flex flex-col items-center justify-center my-auto py-2 cursor-pointer z-10 shrink-0"
            onClick={toggleVoiceSession}
          >
            <div className="relative flex items-center justify-center h-[260px] w-[260px]">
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
                  className="drop-shadow-[0_18px_42px_rgba(37,99,235,0.32)] hover:scale-105 transition-transform duration-300"
                />
              </div>

              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${
                  voiceState === "thinking"
                    ? "opacity-100 scale-100"
                    : "opacity-0 scale-95 pointer-events-none"
                }`}
              >
                <div className="h-[250px] w-[250px] rounded-full flex items-center justify-center bg-gradient-to-br from-[#1e3a8a]/92 via-[#2563eb]/90 to-[#4f46e5]/88 shadow-[0_20px_50px_-12px_rgba(59,130,246,0.45)] ring-1 ring-white/40">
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
                    coreColor="#2563eb"
                    haloColorAlt="#fb923c"
                    coreColorAlt="#4f46e5"
                    textColor="#ffffff"
                    playback={voiceState === "thinking" ? "play" : "pause"}
                    className="drop-shadow-[0_0_32px_rgba(96,165,250,0.45)]"
                  />
                </div>
              </div>
            </div>

            {/* Live Status Pill + Subtle Auto-Detected Language Badge */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <div className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/85 border border-slate-200/85 text-xs font-semibold text-[#13121E] shadow-sm backdrop-blur-md">
                <span
                  className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                    voiceState === "listening"
                      ? "bg-emerald-500 animate-ping"
                      : voiceState === "speaking"
                        ? "bg-[#2563EB] animate-bounce"
                        : voiceState === "thinking"
                          ? "bg-orange-500 animate-pulse"
                          : "bg-slate-400"
                  }`}
                />
                <span>
                  {voiceState === "listening"
                    ? "👂 आप बोलिए, दुकानदार लाइव सुन रहा है (LiveKit WebRTC)..."
                    : voiceState === "speaking"
                      ? "🗣️ दुकानदार बोल रहा है (बोलकर बीच में रोक सकते हैं)..."
                      : voiceState === "thinking"
                        ? `⚡ ${taskLabel}...`
                        : "ऑर्ब या बटन दबाकर लाइव वॉइस शुरू करें (Start LiveKit Voice)"}
                </span>
              </div>

              {detectedLanguage && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-50/90 border border-indigo-200/80 text-[11px] font-semibold text-indigo-700 shadow-xs">
                  <Sparkles className="w-3 h-3 text-indigo-500" />
                  <span>Detected: {formatDetectedLanguage(detectedLanguage)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Transcripts / Subtitles */}
          <div className="w-full max-w-xl space-y-2.5 my-3 z-10 shrink-0">
            {userTranscript && (
              <div className="px-4 py-3 bg-white/80 border border-slate-200/80 rounded-2xl text-xs flex items-start gap-2.5 shadow-xs">
                <span className="font-bold text-[#4F46E5] uppercase tracking-wider text-[10px] shrink-0 pt-0.5 px-2 py-0.5 rounded-full bg-indigo-50">
                  YOU
                </span>
                <p className="text-[#13121E] leading-relaxed font-medium">
                  {userTranscript}
                </p>
              </div>
            )}

            <div className="px-4 py-3.5 bg-gradient-to-r from-white/95 via-indigo-50/55 to-sky-50/75 border border-indigo-200/75 rounded-2xl text-xs flex items-start gap-3 shadow-sm">
              <span className="font-bold text-white uppercase tracking-wider text-[10px] shrink-0 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#2563EB] to-[#4F46E5]">
                DUKAANDAAR
              </span>
              <p className="text-[#13121E] font-medium leading-relaxed">
                {dukaandaarReply}
              </p>
            </div>
          </div>

          {/* Quick Scenarios */}
          <div className="w-full max-w-xl space-y-2 mt-1 z-10 shrink-0">
            <div className="flex items-center justify-between text-[11px] text-slate-500 uppercase tracking-wider font-semibold px-1">
              <span>त्वरित आवाज परीक्षण (Quick Voice Scenarios)</span>
              <span>1-क्लिक परीक्षण</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {TEST_SCENARIOS.map((sc, idx) => (
                <button
                  key={idx}
                  onClick={() => sendVoiceMessage(sc.speech)}
                  className="p-3 rounded-2xl bg-white/75 hover:bg-white border border-slate-200/80 hover:border-indigo-300/80 text-left transition-all hover-lift group"
                >
                  <div className="text-[11px] font-bold text-[#2563EB] group-hover:text-[#4F46E5]">
                    {sc.title}
                  </div>
                  <div className="text-[11px] text-[#4B526E] truncate mt-0.5 font-medium">
                    &ldquo;{sc.speech}&rdquo;
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* LiveKit Connect / Disconnect Primary Pill CTA */}
          <div className="mt-4 flex items-center gap-3 z-10 shrink-0">
            <button
              disabled={isConnecting}
              onClick={toggleVoiceSession}
              className={`flex items-center gap-2.5 px-7 py-3 rounded-full font-bold text-xs transition-all shadow-lg disabled:opacity-60 cursor-pointer ${
                isLiveKitConnected
                  ? "bg-gradient-to-r from-rose-500 to-red-500 hover:brightness-105 text-white shadow-rose-500/25"
                  : "bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#6366F1] hover:brightness-105 text-white shadow-indigo-500/30"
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

        {/* Right Panel: Persistent Live Kirana Cart + Soundbox (5 of 12 cols) */}
        <aside className="lg:col-span-5 sarvam-glass rounded-[28px] flex flex-col justify-between p-6 overflow-hidden min-h-0">
          <div className="flex flex-col min-h-0 flex-1">
            {/* Cart Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-200/80 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#6366F1] text-white shadow-sm">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#13121E] leading-tight">
                    दुकान की टोकरी (Live Cart)
                  </h2>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Real-time voice &amp; inventory sync
                  </p>
                </div>
              </div>
              <span className="text-xs px-3 py-1 rounded-full bg-indigo-50 text-[#4F46E5] font-mono font-bold border border-indigo-200/75">
                {cart.length} वस्तुएँ
              </span>
            </div>

            {/* Crafted Anatomy-Asset Isometric Counter Terminal */}
            <div className="mt-3.5 p-3 rounded-2xl bg-gradient-to-br from-white/90 via-indigo-50/40 to-sky-50/60 border border-indigo-100/90 flex items-center gap-3.5 shadow-xs shrink-0">
              <div className="w-18 h-18 shrink-0 rounded-xl bg-[#13121E] p-1 border border-slate-200/80 shadow-sm flex items-center justify-center">
                <img
                  src="/assets/kirana-soundbox.svg"
                  alt="Kirana Voice Soundbox and Khata Ledger"
                  className="w-full h-full object-contain rounded-lg"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#2563EB] font-bold">
                    LiveKit + Khata Synced
                  </span>
                </div>
                <p className="text-xs font-bold text-[#13121E] leading-snug">
                  Full-Duplex Deterministic Billing
                </p>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Silero VAD + real-time DB Khata ledger &amp; live catalog stock
                  deduction.
                </p>
              </div>
            </div>

            {/* Scrollable Cart Items */}
            <div className="mt-3.5 flex-1 min-h-0 overflow-y-auto pr-1 space-y-2.5">
              {cart.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs flex flex-col items-center justify-center h-full">
                  <div className="w-24 h-24 rounded-2xl bg-[#13121E]/95 p-2 mb-3 shadow-md">
                    <img
                      src="/assets/kirana-soundbox.svg"
                      alt="Empty Kirana Counter"
                      className="w-full h-full object-contain opacity-95"
                    />
                  </div>
                  <p className="text-[#13121E] font-bold text-sm">
                    आपकी टोकरी खाली है।
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    माइक पर बोलें: &ldquo;1 किलो चीनी और तेल दे दो&rdquo;
                  </p>
                </div>
              ) : (
                cart.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-white/80 hover:bg-white border border-slate-200/80 hover:border-indigo-300/70 rounded-2xl flex items-center justify-between transition-all shadow-xs"
                  >
                    <div className="flex-1 min-w-0 pr-3">
                      <div className="text-xs font-bold text-[#13121E] truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        ₹{item.price.toFixed(2)} / {item.unit}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="flex items-center gap-1 bg-slate-100/90 rounded-full p-0.5 border border-slate-200/90">
                        <button
                          onClick={() => updateItemQty(idx, -1)}
                          className="p-1 rounded-full text-slate-600 hover:bg-white hover:text-[#13121E] transition-colors cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold tabular-nums text-[#13121E]">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => updateItemQty(idx, 1)}
                          className="p-1 rounded-full text-slate-600 hover:bg-white hover:text-[#13121E] transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="w-16 text-right font-extrabold text-xs tabular-nums text-[#2563EB]">
                        ₹{(item.price * item.qty).toFixed(2)}
                      </div>

                      <button
                        onClick={() => removeItem(idx)}
                        className="text-slate-400 hover:text-rose-500 transition-colors p-1 rounded-full hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Totals, Khata Limit Bar & Settlement CTAs */}
          <div className="pt-4 mt-3 border-t border-slate-200/80 space-y-3.5 shrink-0">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>सामान का मूल्य (Subtotal):</span>
                <span className="tabular-nums font-mono font-semibold text-[#13121E]">
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>दुकान छूट (Kirana Discount):</span>
                <span className="tabular-nums font-mono font-semibold text-emerald-600">
                  -₹0.00
                </span>
              </div>
              <div className="h-px bg-slate-200/80 my-1" />
              <div className="flex justify-between items-baseline pt-0.5">
                <span className="text-sm font-bold text-[#13121E]">
                  कुल देय राशि (Total Payable):
                </span>
                <span className="text-xl font-extrabold text-[#2563EB] tabular-nums">
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Khata Usage Meter */}
            <div className="p-3.5 bg-white/80 rounded-2xl border border-slate-200/80 text-xs space-y-2 shadow-xs">
              <div className="flex justify-between items-center text-[11px] gap-2">
                <span className="text-slate-600 font-medium truncate">
                  {customer.name} • खाता सीमा उपयोग
                </span>
                <span
                  className={`font-bold tabular-nums shrink-0 ${
                    isOverLimit ? "text-rose-600" : "text-[#13121E]"
                  }`}
                >
                  ₹{projectedKhata.toFixed(0)} / ₹{customer.creditLimit}
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 rounded-full ${
                    isOverLimit
                      ? "bg-gradient-to-r from-rose-500 to-red-500"
                      : "bg-gradient-to-r from-amber-500 to-orange-500"
                  }`}
                  style={{ width: `${khataRatio}%` }}
                />
              </div>
            </div>

            {/* Checkout Action Pills */}
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="outline"
                disabled={cart.length === 0}
                onClick={() => sendVoiceMessage("भैया खाते में लिख लो")}
                className="w-full bg-gradient-to-r from-amber-50 to-orange-50 hover:from-amber-100 hover:to-orange-100 border border-amber-300/90 text-amber-950 font-bold text-xs py-5 rounded-full flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-orange-600" />
                <span>खाते में लिखें (Khata)</span>
              </Button>

              <Button
                disabled={cart.length === 0}
                onClick={() => openRazorpayCheckout(null)}
                className="w-full bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#6366F1] hover:brightness-105 text-white font-bold text-xs py-5 rounded-full flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/25 cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>UPI से पे करें (Pay QR)</span>
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* Light Curved-Glass Razorpay Live Test UPI Checkout Modal */}
      {isRazorpayOpen && (
        <div className="fixed inset-0 bg-[#13121E]/35 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="sarvam-glass bg-white/92 rounded-[28px] p-6 max-w-sm w-full space-y-4 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-3.5">
              <div className="flex items-center gap-2">
                <div className="px-2.5 py-1 bg-gradient-to-r from-[#2563EB] to-[#4F46E5] rounded-full text-white font-bold text-[11px] shadow-xs">
                  Razorpay
                </div>
                <span className="text-sm font-extrabold text-[#13121E]">
                  Live Test UPI Checkout
                </span>
              </div>
              <button
                onClick={() => {
                  setIsRazorpayOpen(false);
                  setRazorpayLink(null);
                }}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-[#13121E] transition-colors cursor-pointer"
                aria-label="Close Checkout"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center space-y-1.5">
              <div className="text-xs font-semibold text-[#4B526E]">
                दुकान साथी • {customer.name}
              </div>
              <div className="text-3xl font-extrabold text-[#13121E] tabular-nums tracking-tight">
                ₹{(razorpayLink?.amount ?? cartTotal).toFixed(2)}
              </div>
              {razorpayLink?.live && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/90 text-[11px] font-mono font-semibold text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
                  Listening for Razorpay payment...
                </div>
              )}
            </div>

            <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 flex flex-col items-center justify-center mx-auto w-56 h-56 shadow-md">
              {razorpayLoading || !razorpayLink?.qr_data_url ? (
                <div className="text-xs text-slate-500 font-semibold animate-pulse">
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

            <p className="text-[11px] text-center text-[#4B526E] leading-relaxed">
              फोन कैमरे से स्कैन करें → Razorpay में{" "}
              <span className="text-[#2563EB] font-mono font-semibold">
                UPI / success@razorpay
              </span>{" "}
              चुनें। भुगतान होते ही यहाँ अपने-आप कन्फर्म हो जाएगा।
            </p>

            {razorpayLink?.short_url && razorpayLink.live && (
              <a
                href={razorpayLink.short_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 w-full text-center py-2.5 rounded-full bg-[#13121E] hover:bg-[#232136] text-white font-semibold text-xs transition-all shadow-sm"
              >
                <span>Open Razorpay Checkout in Browser</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            <Button
              onClick={() => completeUpiSettlement(razorpayLink?.link_id)}
              className="w-full bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#6366F1] hover:brightness-105 text-white font-bold text-xs py-5 rounded-full shadow-md shadow-indigo-500/25 cursor-pointer"
            >
              ✓ भुगतान पूर्ण करें (Instant Test Confirm)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
