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
  MicrophoneStage,
  MicrophoneSlash,
  SpeakerHigh,
  SpeakerSlash,
  Basket,
  Plus,
  Minus,
  TrashSimple,
  BookBookmark,
  CheckCircle,
  QrCode,
  CreditCard,
  PaperPlaneTilt,
  WarningDiamond,
  Notebook,
  UserCircleCheck,
  GlobeHemisphereEast,
  Broadcast,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import OrbBloop from "@/components/ui/orb-bloop";
import GeneratingOrb from "@/components/ui/generating-orb";
import { BloopState } from "@/components/ui/orb-bloop-utils/types";
import {
  BLOOP_PALETTES,
  BloopPaletteName,
} from "@/components/ui/orb-bloop-utils/palettes";
import { ShinyButton } from "@/components/ui/shiny-button";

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
  { code: "auto", name: "Auto (All 9 Languages)" },
  { code: "en", name: "English (Indian)" },
  { code: "hi", name: "Hindi" },
  { code: "kn", name: "Kannada" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "bn", name: "Bengali" },
  { code: "mr", name: "Marathi" },
  { code: "gu", name: "Gujarati" },
  { code: "ml", name: "Malayalam" },
];

const LANGUAGE_LABELS: Record<string, string> = {
  hi: "Hindi",
  en: "English",
  kn: "Kannada",
  ta: "Tamil",
  te: "Telugu",
  bn: "Bengali",
  mr: "Marathi",
  gu: "Gujarati",
  ml: "Malayalam",
};

const formatDetectedLanguage = (code: string): string => {
  const short = code.toLowerCase().split("-")[0];
  return LANGUAGE_LABELS[short] || code;
};

const INITIAL_GREETING =
  "Welcome! Tap the orb and tell me what groceries you need — in English, Hindi, or any Indian language.";

export default function DukaanSaathiVoicePage() {
  const [selectedLanguage, setSelectedLanguage] = useState("auto");
  const [useSarvam, setUseSarvam] = useState(true);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<
    "idle" | "listening" | "thinking" | "speaking"
  >("idle");
  const [taskLabel, setTaskLabel] = useState("Generating");
  const [isLiveKitConnected, setIsLiveKitConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [dukaandaarReply, setDukaandaarReply] = useState(INITIAL_GREETING);
  const [history, setHistory] = useState<MessageTurn[]>([
    { role: "dukaandaar", text: INITIAL_GREETING },
  ]);

  const [substituteAlert, setSubstituteAlert] = useState<{
    original: string;
    replacement: string;
    diff: string;
  } | null>(null);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [customersList, setCustomersList] = useState<CustomerProfile[]>([]);
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);

  const [isMuted, setIsMuted] = useState(false);
  const [isTelegramQrOpen, setIsTelegramQrOpen] = useState(false);
  const [isRazorpayOpen, setIsRazorpayOpen] = useState(false);
  const [razorpayMode, setRazorpayMode] = useState<"upi" | "card">("upi");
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
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const langRef = useRef(selectedLanguage);
  langRef.current = selectedLanguage;
  const customerRef = useRef<CustomerProfile | null>(customer);
  customerRef.current = customer;
  const customerConfirmedRef = useRef(customerConfirmed);
  customerConfirmedRef.current = customerConfirmed;
  const razorpayModeRef = useRef<"upi" | "card">(razorpayMode);
  razorpayModeRef.current = razorpayMode;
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
          if (customerRef.current) {
            const active = mapped.find((c) => c.id === customerRef.current!.id);
            if (active) setCustomer(active);
          }
        }
      })
      .catch(() => { });
  };

  // Hydrate customer Khata accounts + active voice language capabilities on mount
  useEffect(() => {
    refreshCustomers();
    fetch(`${BACKEND_URL}/api/voice/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg && typeof cfg.use_sarvam === "boolean") {
          setUseSarvam(cfg.use_sarvam);
          if (!cfg.use_sarvam) {
            setSelectedLanguage("hi");
            langRef.current = "hi";
            setDetectedLanguage(null);
          }
        }
      })
      .catch(() => { });
    return () => {
      if (roomRef.current) {
        roomRef.current.disconnect();
        roomRef.current = null;
      }
    };
  }, []);

  const openRazorpayCheckout = async (
    preloaded?: RazorpayLinkInfo | null,
    mode: "upi" | "card" = "upi"
  ) => {
    const amount = cartRef.current.reduce(
      (acc, item) => acc + item.price * item.qty,
      0
    );
    settlingUpiRef.current = false;
    setRazorpayMode(mode);
    razorpayModeRef.current = mode;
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
          customer_id: customerRef.current?.id ?? null,
          amount: Math.max(1, amount),
          description: `Dukaan Saathi (${customerRef.current?.name || "Walk-in Customer"})`,
          mode,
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
    const activeMode = razorpayModeRef.current;
    const paymentMethod =
      activeMode === "card" ? "razorpay_card" : "razorpay_upi";
    const snapshot = [...cartRef.current];
    const isKhataRepayment = snapshot.length === 0 && (razorpayLink?.amount ?? 0) > 0;
    const paidTotal = isKhataRepayment
      ? Number(razorpayLink?.amount ?? 0)
      : snapshot.reduce((acc, i) => acc + i.price * i.qty, 0);
    setIsRazorpayOpen(false);
    setRazorpayLink(null);
    let updatedBalance: number | undefined = undefined;
    try {
      const res = await fetch(`${BACKEND_URL}/api/voice/settle-upi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerRef.current?.id ?? null,
          cart: snapshot,
          language: langRef.current,
          reference_id: referenceId || undefined,
          payment_method: paymentMethod,
          khata_payment_amount: isKhataRepayment ? paidTotal : undefined,
        }),
      });
      if (res.ok) {
        const info = await res.json();
        updatedBalance = typeof info.new_balance === "number" ? info.new_balance : undefined;
        setCustomer((prev) =>
          prev
            ? {
              ...prev,
              currentKhata: info.new_balance ?? prev.currentKhata,
            }
            : prev
        );
        setKhataNotification(
          isKhataRepayment
            ? `Khata repayment of ₹${paidTotal.toFixed(0)} confirmed! Remaining balance: ₹${(info.new_balance ?? 0).toFixed(0)}.`
            : `Razorpay ${activeMode === "card" ? "Card" : "UPI"} payment confirmed! Order #${info.order_id} (₹${paidTotal.toFixed(0)}) recorded.`
        );
        setTimeout(() => setKhataNotification(null), 6000);
        refreshCustomers();
      }
    } catch { }
    if (!isKhataRepayment) {
      setCart([]);
      publishLiveKitData({ type: "sync_cart", cart: [] });
    }
    publishLiveKitData({
      type: "upi_paid",
      amount: paidTotal,
      payment_mode: activeMode,
      khata_repayment: isKhataRepayment,
      new_balance: updatedBalance,
    });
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
      } catch { }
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
          customer_id: customerRef.current?.id ?? null,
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
          audioPlayerRef.current.play().catch(() => { });
        }
      });

      let agentReady = false;
      const markAgentReady = () => {
        if (!agentReady) {
          agentReady = true;
          setIsConnecting(false);
          setTaskLabel("Thinking");
          setVoiceState("listening");
        }
      };

      room.on(RoomEvent.DataReceived, (bytes: Uint8Array) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(bytes));
          if (msg.type === "agent_ready") {
            markAgentReady();
          } else if (msg.type === "agent_state") {
            if (!agentReady) {
              agentReady = true;
              setIsConnecting(false);
            }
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
              `Khata active: ${updated.name} (Due ₹${updated.currentKhata.toFixed(0)} / Limit ₹${updated.creditLimit})`
            );
            setTimeout(() => setKhataNotification(null), 4000);
          } else if (msg.type === "customer_updated" && !msg.customer) {
            setCustomer(null);
            setCustomerConfirmed(false);
            customerConfirmedRef.current = false;
            refreshCustomers();
          } else if (msg.type === "khata_settled" && msg.ledger_update) {
            setCart([]);
            setCustomer((prev) =>
              prev
                ? {
                  ...prev,
                  currentKhata: msg.ledger_update.new_balance,
                }
                : prev
            );
            refreshCustomers();
            const who =
              msg.ledger_update.customer_name ||
              customerRef.current?.name ||
              "Customer";
            setKhataNotification(
              `${who}'s Khata approved! Order #${msg.ledger_update.order_id} recorded in ledger.`
            );
            setTimeout(() => setKhataNotification(null), 5000);
          } else if (msg.type === "cash_settled") {
            const orderId = msg.order_id ?? msg.ledger_update?.order_id ?? "";
            const cashTotal = Number(
              msg.total ?? msg.amount ?? msg.ledger_update?.total ?? 0
            );
            setCart([]);
            refreshCustomers();
            setKhataNotification(
              `Cash order #${orderId} confirmed! Please hand ₹${cashTotal.toFixed(0)} cash to Raju at the counter.`
            );
            setTimeout(() => setKhataNotification(null), 6000);
          } else if (msg.type === "session_reset") {
            setCustomer(null);
            setCustomerConfirmed(false);
            customerConfirmedRef.current = false;
            setCart([]);
            setSubstituteAlert(null);
            if (msg.clear_history) {
              setKhataNotification(null);
              setHistory((prev) => {
                const last = prev[prev.length - 1];
                return last && last.role === "user" ? [last] : [];
              });
            }
          } else if (msg.type === "open_razorpay") {
            const mode: "upi" | "card" =
              msg.payment_mode === "card" ? "card" : "upi";
            openRazorpayCheckout(msg.razorpay_link || null, mode);
          }
        } catch { }
      });

      room.on(RoomEvent.Disconnected, () => {
        setIsLiveKitConnected(false);
        setMicStream(null);
        setVoiceState("idle");
        setTaskLabel("Thinking");
        roomRef.current = null;
      });

      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      const micTrack = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
      if (micTrack) setMicStream(new MediaStream([micTrack]));
      roomRef.current = room;
      setIsLiveKitConnected(true);
      // Stay in "Connecting" state until the prewarmed voice agent joins and sends `agent_ready`
      setTimeout(() => {
        if (!agentReady && roomRef.current === room) {
          markAgentReady();
        }
      }, 10000);
    } catch (err) {
      console.error("LiveKit connect error:", err);
      setKhataNotification(
        "Voice server not reachable. Make sure the LiveKit server & voice worker are running."
      );
      setTimeout(() => setKhataNotification(null), 5000);
      setVoiceState("idle");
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
    if (lower.includes("remove") || lower.includes("hata")) {
      setTaskLabel("Removing Item");
    } else if (
      lower.includes("add") ||
      lower.includes("fortune") ||
      lower.includes("sugar") ||
      lower.includes("cheeni")
    ) {
      setTaskLabel("Adding Item");
    } else if (lower.includes("khata") || lower.includes("khate")) {
      setTaskLabel("Adding to Khata");
    } else if (
      lower.includes("upi") ||
      lower.includes("qr") ||
      lower.includes("pay")
    ) {
      setTaskLabel("Creating UPI QR");
    } else if (lower.includes("saffola") || lower.includes("have")) {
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
          customer_id: customerRef.current?.id ?? null,
          language: langRef.current,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const reply =
          data.dukaandaar_spoken_reply || "Got it, updated your order.";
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
          setCustomer((prev) =>
            prev
              ? {
                ...prev,
                currentKhata: data.ledger_update.new_balance,
              }
              : prev
          );
          setKhataNotification(
            `Khata approved! Order #${data.ledger_update.order_id} recorded in ledger.`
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
  const remainingHeadroom = customer
    ? Math.max(0, customer.creditLimit - customer.currentKhata)
    : 0;
  const projectedKhata = customer ? customer.currentKhata + cartTotal : 0;
  const khataRatio = customer
    ? Math.min(100, (projectedKhata / customer.creditLimit) * 100)
    : 0;
  const isOverLimit = customer ? projectedKhata > customer.creditLimit : false;

  return (
    <div className="relative flex flex-col h-screen w-screen sarvam-canvas text-[#13121E] overflow-hidden font-sans select-none">
      {/* Ambient Sarvam-inspired Aurora Mesh Blobs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="aurora-drift-a absolute -top-28 -left-24 w-[34rem] h-[34rem] rounded-full bg-[#FDBA74]/30 blur-[120px]" />
        <div className="aurora-drift-b absolute -top-20 right-[-6rem] w-[36rem] h-[36rem] rounded-full bg-[#A5B4FC]/35 blur-[130px]" />
        <div className="aurora-drift-a absolute -bottom-32 left-1/4 w-[32rem] h-[32rem] rounded-full bg-[#7DD3FC]/30 blur-[120px]" />
        <div className="aurora-drift-b absolute bottom-8 right-1/4 w-[24rem] h-[24rem] rounded-full bg-[#BBF7D0]/20 blur-[110px]" />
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
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${isLiveKitConnected
                  ? "bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.65)]"
                  : "bg-[#4F46E5] animate-pulse"
                  }`}
              />
              <img
                src="/dukaan-saathi-dp.png"
                alt="Dukaan Saathi"
                className="w-7 h-7 rounded-full object-cover shrink-0"
              />
              <span className="text-sm font-extrabold tracking-tight text-[#13121E]">
                Dukaan Saathi
              </span>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full flex items-center gap-1 font-semibold ${isLiveKitConnected
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                  : "bg-indigo-50 text-indigo-700 border border-indigo-200/80"
                  }`}
              >
                <Broadcast weight="duotone" className="w-3.5 h-3.5" />
                {isLiveKitConnected ? "Live Voice" : "Voice Counter"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsTelegramQrOpen(true)}
              className="hidden md:flex items-center gap-1.5 text-xs font-medium text-[#4B526E] hover:text-[#2563EB] px-3 py-1.5 rounded-full bg-white/70 hover:bg-white border border-slate-200/75 transition-all cursor-pointer"
            >
              <PaperPlaneTilt weight="duotone" className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>@DukaanSaathi_Bot</span>
            </button>
          </div>

          {/* Customer Khata Switcher & Balance Pills */}
          <div className="hidden xl:flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/75 border border-slate-200/80 text-xs shadow-xs">
            <div className="flex items-center gap-1.5 text-[#13121E]">
              <UserCircleCheck
                weight="duotone"
                className={`w-4 h-4 shrink-0 ${customer && customerConfirmed
                  ? "text-emerald-600"
                  : "text-[#4F46E5]"
                  }`}
              />
              <select
                value={customer ? String(customer.id) : ""}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setCustomer(null);
                    setCustomerConfirmed(false);
                    customerConfirmedRef.current = false;
                    publishLiveKitData({
                      type: "set_customer",
                      customer_id: null,
                    });
                    return;
                  }
                  const chosen = customersList.find(
                    (c) => c.id === Number(val)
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
                <option value="" className="bg-white text-[#13121E]">
                  Guest (Walk-in)
                </option>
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
            </div>
            <div className="h-3.5 w-px bg-slate-200" />
            {customer === null ? (
              <div className="px-2.5 py-0.5 rounded-full bg-slate-100/90 border border-slate-200/80 text-slate-600 font-medium">
                Walk-in · Name asked on Khata
              </div>
            ) : (
              <>
                <div className="text-slate-600">
                  Limit:{" "}
                  <span className="tabular-nums font-bold text-[#13121E]">
                    ₹{customer.creditLimit}
                  </span>
                </div>
                <div className="h-3.5 w-px bg-slate-200" />
                <div className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 text-amber-800">
                  Khata:{" "}
                  <span className="tabular-nums font-bold text-orange-700">
                    ₹{customer.currentKhata}
                  </span>
                </div>
                <div className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700">
                  Available:{" "}
                  <span className="tabular-nums font-bold">
                    ₹{remainingHeadroom}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Right Controls: Language Selector, Mute, Ledger Link */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 border border-slate-200/80 text-xs shadow-xs">
              <GlobeHemisphereEast weight="duotone" className="w-4 h-4 text-[#4F46E5] shrink-0" />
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
                  setDukaandaarReply(
                    newLang === "auto"
                      ? INITIAL_GREETING
                      : `Language set to ${LANGUAGE_LABELS[newLang] || newLang}. Tap the orb to start live voice.`
                  );
                }}
                className="bg-transparent text-xs font-semibold text-[#13121E] focus:outline-none cursor-pointer max-w-[165px]"
              >
                {INDIAN_LANGUAGES.map((l) => {
                  const isDisabled = !useSarvam && l.code !== "hi";
                  const label =
                    !useSarvam && l.code === "hi"
                      ? "Hindi (Local)"
                      : isDisabled
                        ? `${l.name} (Sarvam only)`
                        : l.name;
                  return (
                    <option
                      key={l.code}
                      value={l.code}
                      disabled={isDisabled}
                      className={
                        isDisabled
                          ? "bg-slate-50 text-slate-400"
                          : "bg-white text-[#13121E]"
                      }
                    >
                      {label}
                    </option>
                  );
                })}
              </select>
            </div>

            <button
              onClick={() => setIsMuted(!isMuted)}
              className="p-2 rounded-full bg-white/80 hover:bg-white border border-slate-200/80 text-[#4B526E] hover:text-[#13121E] transition-all duration-200 hover:scale-105 active:scale-90 shadow-xs cursor-pointer"
              title={isMuted ? "Unmute Voice" : "Mute Voice"}
            >
              {isMuted ? (
                <SpeakerSlash weight="duotone" className="w-4 h-4 text-rose-500" />
              ) : (
                <SpeakerHigh weight="duotone" className="w-4 h-4 text-[#2563EB]" />
              )}
            </button>

            <Link href="/dashboard">
              <ShinyButton variant="indigo" size="sm">
                <BookBookmark weight="duotone" className="w-4 h-4 text-indigo-300" />
                <span>Khata Ledger</span>
              </ShinyButton>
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
            className={`absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] h-[26rem] rounded-full blur-[110px] pointer-events-none transition-all duration-700 ${voiceState === "listening"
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
                <CheckCircle weight="duotone" className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-semibold">{khataNotification}</span>
              </div>
            )}

            {substituteAlert && (
              <div className="w-full p-4 bg-gradient-to-br from-amber-50/95 via-white/95 to-orange-50/90 border border-amber-200/90 rounded-2xl text-xs space-y-2 animate-in fade-in duration-300 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold text-amber-900">
                    <WarningDiamond weight="duotone" className="w-4 h-4 text-orange-500 shrink-0" />
                    Out of Stock: {substituteAlert.original}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold font-mono text-[11px]">
                    {substituteAlert.diff} saved
                  </span>
                </div>
                <p className="text-[#4B526E] leading-relaxed">
                  Suggested Alternative:{" "}
                  <span className="font-bold text-[#13121E]">
                    {substituteAlert.replacement}
                  </span>{" "}
                  (in stock and ready now).
                </p>
                <ShinyButton
                  variant="indigo"
                  size="sm"
                  onClick={() =>
                    sendVoiceMessage(`Add ${substituteAlert.replacement}`)
                  }
                  className="w-full mt-1"
                >
                  Add {substituteAlert.replacement}
                </ShinyButton>
              </div>
            )}
          </div>

          {/* Center Stage: Component 1 (OrbBloop) + Component 2 (GeneratingOrb) */}
          <div
            className="relative flex flex-col items-center justify-center my-auto py-2 cursor-pointer z-10 shrink-0 group"
            onClick={toggleVoiceSession}
          >
            <div className="relative flex items-center justify-center h-[260px] w-[260px]">
              {(voiceState === "listening" || voiceState === "speaking") && (
                <>
                  <span
                    className={`orb-ripple pointer-events-none absolute inset-1 rounded-full border-2 ${voiceState === "listening"
                      ? "border-sky-400/50"
                      : "border-indigo-400/55"
                      }`}
                  />
                  <span
                    className={`orb-ripple-delay pointer-events-none absolute inset-1 rounded-full border ${voiceState === "listening"
                      ? "border-emerald-400/40"
                      : "border-blue-400/45"
                      }`}
                  />
                </>
              )}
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
                  micStream={micStream}
                  bloopColorMain={orbColors.main}
                  bloopColorLow={orbColors.low}
                  bloopColorMid={orbColors.mid}
                  bloopColorHigh={orbColors.high}
                  watercolorStrength={0.65}
                  watercolorAnimated={true}
                  className="drop-shadow-[0_18px_42px_rgba(37,99,235,0.32)] hover:scale-105 transition-transform duration-300"
                />
              </div>

              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${voiceState === "thinking"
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
                  className={`h-2.5 w-2.5 rounded-full shrink-0 ${voiceState === "listening"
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
                    ? "Listening live..."
                    : voiceState === "speaking"
                      ? "Raju is speaking (interrupt anytime)..."
                      : voiceState === "thinking"
                        ? `${taskLabel}...`
                        : "Tap the orb or button to start live voice"}
                </span>
              </div>

              {detectedLanguage && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-50/90 border border-indigo-200/80 text-[11px] font-semibold text-indigo-700 shadow-xs">
                  <Sparkle weight="duotone" className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Detected: {formatDetectedLanguage(detectedLanguage)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Transcripts / Subtitles */}
          <div className="w-full max-w-xl space-y-2.5 my-3 z-10 shrink-0">
            {userTranscript && (
              <div
                key={`u-${userTranscript}`}
                className="msg-enter glass-sheen px-4 py-3 bg-white/85 border border-white/95 ring-1 ring-slate-200/70 rounded-[20px] shadow-[0_8px_24px_-12px_rgba(30,32,51,0.08)] space-y-1"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <UserCircleCheck weight="duotone" className="w-3.5 h-3.5 text-[#4F46E5]" />
                  <span>You</span>
                </div>
                <p className="text-[13px] text-[#13121E] leading-relaxed font-medium">
                  {userTranscript}
                </p>
              </div>
            )}

            <div
              key={`a-${dukaandaarReply}`}
              className="msg-enter glass-sheen px-4 py-3.5 bg-white/90 border border-white/95 ring-1 ring-indigo-200/70 rounded-[22px] shadow-[0_12px_30px_-14px_rgba(79,70,229,0.16)] space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#4F46E5]">
                <Sparkle weight="duotone" className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Raju</span>
              </div>
              <p className="text-[13px] text-[#13121E] font-medium leading-relaxed">
                {dukaandaarReply}
              </p>
            </div>
          </div>

          {/* LiveKit Connect / Disconnect Primary Shiny CTA */}
          <div className="mt-4 flex items-center gap-3 z-10 shrink-0">
            <ShinyButton
              variant={isLiveKitConnected ? "rose" : "blue"}
              size="lg"
              disabled={isConnecting}
              onClick={toggleVoiceSession}
            >
              {isLiveKitConnected ? (
                <>
                  <MicrophoneSlash weight="duotone" className="w-4 h-4 text-rose-300" />
                  <span>End Live Voice</span>
                </>
              ) : (
                <>
                  <MicrophoneStage weight="duotone" className="w-4 h-4 text-sky-300" />
                  <span>
                    {isConnecting ? "Connecting..." : "Start Live Voice"}
                  </span>
                </>
              )}
            </ShinyButton>
          </div>
        </main>

        {/* Right Panel: Persistent Live Kirana Cart + Soundbox (5 of 12 cols) */}
        <aside className="lg:col-span-5 sarvam-glass rounded-[28px] flex flex-col justify-between p-6 overflow-hidden min-h-0">
          <div className="flex flex-col min-h-0 flex-1">
            {/* Cart Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-200/80 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-gradient-to-br from-amber-50 via-white to-indigo-50 text-[#4F46E5] border border-indigo-200/80 shadow-[0_6px_16px_-6px_rgba(79,70,229,0.28),inset_0_1px_0_rgba(255,255,255,0.95)]">
                  <Basket weight="duotone" className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#13121E] leading-tight">
                    Live Cart
                  </h2>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Real-time voice &amp; inventory sync
                  </p>
                </div>
              </div>
              <span
                key={`cnt-${cart.length}`}
                className="num-pop text-xs px-3 py-1 rounded-full bg-indigo-50 text-[#4F46E5] font-mono font-bold border border-indigo-200/75"
              >
                {cart.length} {cart.length === 1 ? "item" : "items"}
              </span>
            </div>

            {/* Crafted Anatomy-Asset Isometric Counter Terminal */}
            <div className="glass-sheen hover-lift mt-3.5 p-3 rounded-2xl bg-gradient-to-br from-white/90 via-indigo-50/40 to-sky-50/60 border border-indigo-100/90 flex items-center gap-3.5 shadow-xs shrink-0">
              <div className="w-18 h-18 shrink-0 rounded-xl bg-[#FAFBFD] p-1 border border-slate-200/80 shadow-xs flex items-center justify-center">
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
                    Live Synced Counter
                  </span>
                </div>
                <p className="text-xs font-bold text-[#13121E] leading-snug">
                  Raju&apos;s Smart Kirana Counter
                </p>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Real-time inventory tracking, Khata ledger &amp; instant Cash,
                  UPI or Card checkout.
                </p>
              </div>
            </div>

            {/* Scrollable Cart Items */}
            <div className="mt-3.5 flex-1 min-h-0 overflow-y-auto pr-1 space-y-2.5">
              {cart.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs flex flex-col items-center justify-center h-full">
                  <img
                    src="/assets/kirana-soundbox.svg"
                    alt="Empty Kirana Counter"
                    className="w-32 h-32 object-contain mb-2 select-none pointer-events-none"
                  />
                  <p className="text-[#13121E] font-bold text-sm">
                    Your cart is empty
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Try saying: &ldquo;Add 1L sunflower oil and 2 kg sugar&rdquo;
                  </p>
                </div>
              ) : (
                cart.map((item, idx) => (
                  <div
                    key={item.name}
                    className="cart-item-in glass-sheen p-3 bg-white/80 hover:bg-white border border-slate-200/80 hover:border-indigo-300/70 rounded-2xl flex items-center justify-between transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md shadow-xs"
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
                          className="p-1 rounded-full text-slate-600 hover:bg-white hover:text-[#13121E] active:scale-85 transition-all cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span
                          key={`${item.name}-${item.qty}`}
                          className="num-pop w-6 text-center text-xs font-bold tabular-nums text-[#13121E]"
                        >
                          {item.qty}
                        </span>
                        <button
                          onClick={() => updateItemQty(idx, 1)}
                          className="p-1 rounded-full text-slate-600 hover:bg-white hover:text-[#13121E] active:scale-85 transition-all cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="w-16 text-right font-extrabold text-xs tabular-nums text-[#2563EB]">
                        ₹{(item.price * item.qty).toFixed(2)}
                      </div>

                      <button
                        onClick={() => removeItem(idx)}
                        className="text-slate-400 hover:text-rose-500 hover:rotate-6 active:scale-85 transition-all p-1 rounded-full hover:bg-rose-50 cursor-pointer"
                      >
                        <TrashSimple weight="duotone" className="w-4 h-4" />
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
                <span>Subtotal</span>
                <span className="tabular-nums font-mono font-semibold text-[#13121E]">
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Store Discount</span>
                <span className="tabular-nums font-mono font-semibold text-emerald-600">
                  -₹0.00
                </span>
              </div>
              <div className="h-px bg-slate-200/80 my-1" />
              <div className="flex justify-between items-baseline pt-0.5">
                <span className="text-sm font-bold text-[#13121E]">
                  Total Payable
                </span>
                <span
                  key={`tot-${cartTotal.toFixed(2)}`}
                  className="num-pop text-xl font-extrabold text-[#2563EB] tabular-nums"
                >
                  ₹{cartTotal.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Khata Usage Meter */}
            <div className="p-3.5 bg-white/80 rounded-2xl border border-slate-200/80 text-xs space-y-2 shadow-xs">
              {customer ? (
                <>
                  <div className="flex justify-between items-center text-[11px] gap-2">
                    <span className="text-slate-600 font-medium truncate">
                      {customer.name}&apos;s Khata Usage
                    </span>
                    <span
                      className={`font-bold tabular-nums shrink-0 ${isOverLimit ? "text-rose-600" : "text-[#13121E]"
                        }`}
                    >
                      ₹{projectedKhata.toFixed(0)} / ₹{customer.creditLimit}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 rounded-full ${isOverLimit
                        ? "bg-gradient-to-r from-rose-500 to-red-500"
                        : "bg-gradient-to-r from-amber-500 to-orange-500"
                        }`}
                      style={{ width: `${khataRatio}%` }}
                    />
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                  Khata profile will load or be created when you share your
                  name.
                </p>
              )}
            </div>

            {/* Checkout Action Shiny CTAs */}
            <div className="grid grid-cols-2 gap-2.5">
              <ShinyButton
                variant="saffron"
                size="md"
                disabled={cart.length === 0}
                onClick={() => sendVoiceMessage("Put this on my Khata")}
                className="w-full"
              >
                <Notebook weight="duotone" className="w-4 h-4 text-orange-300" />
                <span>Add to Khata</span>
              </ShinyButton>

              <ShinyButton
                variant="emerald"
                size="md"
                disabled={cart.length === 0}
                onClick={() => openRazorpayCheckout(null)}
                className="w-full"
              >
                <QrCode weight="duotone" className="w-4 h-4 text-emerald-300" />
                <span>Pay via UPI QR</span>
              </ShinyButton>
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
                <div className="w-7 h-7 bg-gradient-to-r from-[#2563EB] to-[#4F46E5] rounded-full text-white flex items-center justify-center shadow-xs">
                  {razorpayMode === "card" ? (
                    <CreditCard weight="duotone" className="w-4 h-4" />
                  ) : (
                    <QrCode weight="duotone" className="w-4 h-4" />
                  )}
                </div>
                <span className="text-sm font-extrabold text-[#13121E]">
                  {razorpayMode === "card"
                    ? "Razorpay Card Checkout"
                    : "Razorpay UPI Checkout"}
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
                Dukaan Saathi • {customer?.name || "Walk-in Customer"}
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
              {razorpayMode === "card" ? (
                <>
                  Open Razorpay Card Checkout below or scan on your phone (use
                  test card{" "}
                  <span className="text-[#2563EB] font-mono font-semibold">
                    4111 1111 1111 1111
                  </span>
                  ) — confirms here automatically.
                </>
              ) : (
                <>
                  Scan with your phone camera → choose{" "}
                  <span className="text-[#2563EB] font-mono font-semibold">
                    UPI / success@razorpay
                  </span>
                  . Payment confirms here automatically.
                </>
              )}
            </p>

            {razorpayLink?.short_url && razorpayLink.live && (
              <a
                href={razorpayLink.short_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 w-full text-center py-2.5 rounded-full bg-[#13121E] hover:bg-[#232136] text-white font-semibold text-xs transition-all shadow-sm"
              >
                <span>
                  {razorpayMode === "card"
                    ? "Open Razorpay Card Checkout ↗"
                    : "Open Razorpay Checkout in Browser ↗"}
                </span>
              </a>
            )}

            <ShinyButton
              variant="emerald"
              size="md"
              onClick={() => completeUpiSettlement(razorpayLink?.link_id)}
              className="w-full"
            >
              <CheckCircle weight="duotone" className="w-4 h-4 text-emerald-300" />
              <span>Confirm Payment (Test)</span>
            </ShinyButton>
          </div>
        </div>
      )}

      {/* Telegram Bot QR Modal */}
      {isTelegramQrOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-md p-4"
          onClick={() => setIsTelegramQrOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white border border-slate-200/90 shadow-2xl p-6 space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#13121E]">
                <img
                  src="/dukaan-saathi-dp.png"
                  alt="Dukaan Saathi Bot"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
                <span>@DukaanSaathi_Bot</span>
              </div>
              <button
                type="button"
                onClick={() => setIsTelegramQrOpen(false)}
                className="text-xs font-medium text-[#69708C] hover:text-[#13121E] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-[#69708C]">
              Scan with your phone camera to order Kirana items or pay Khata on Telegram.
            </p>

            <div className="flex justify-center py-2">
              <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                <img
                  src="/telegram-bot-qr.png"
                  alt="Scan to open @DukaanSaathi_Bot on Telegram"
                  className="w-52 h-52 object-contain"
                />
              </div>
            </div>

            <a
              href="https://t.me/DukaanSaathi_Bot"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 w-full text-center py-2.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-xs transition-all shadow-sm"
            >
              <PaperPlaneTilt weight="duotone" className="w-3.5 h-3.5" />
              <span>Open in Telegram ↗</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
