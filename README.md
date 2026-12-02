<div align="center">

<img src="frontend/public/dukaan-saathi-dp.png" alt="Dukaan Saathi" width="160" />

# Dukaan Saathi (दुकान साथी)

**Autonomous Indic Voice Counter, Telegram Ordering Bot & Deterministic Bahi-Khata Co-Pilot for Neighborhood Kirana Stores**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LiveKit](https://img.shields.io/badge/LiveKit-WebRTC-5B21B6)](https://livekit.io/)
[![PostgreSQL](https://img.shields.io/badge/Neon-PostgreSQL-00E599?logo=postgresql&logoColor=black)](https://neon.tech/)
[![Telegram](https://img.shields.io/badge/Telegram-@DukaanSaathi__Bot-26A5E4?logo=telegram&logoColor=white)](https://t.me/DukaanSaathi_Bot)

</div>

---

## The Problem

India has over **12 million neighborhood kirana stores**, and most still run on memory, scribbled paper *bahi-khata* notebooks, and manual phone calculator math during rush hour:

- **Lost credit (*udhaar*) & disputed bills:** Verbal orders during peak hours lead to forgotten entries, wrong totals, and awkward monthly follow-ups.
- **Software friction:** Traditional POS software forces shopkeepers to search English SKUs on a keyboard while five customers wait at the counter.
- **No hands-free remote ordering:** Regular customers want to send a quick voice note or text list from home, pick up their bag, and pay via UPI, Cash, or Khata without calling three times.

---

## Why I Built Dukaan Saathi

I wanted to design a system that feels like a real neighborhood *dukaandar* (**Raju**) rather than a rigid form or chatbot — while keeping every rupee mathematically airtight:

1. **Multilingual Indic Voice Counter + Universal English Telegram Bot**  
   In-store customers speak naturally in **any major Indian language or code-mixed Indian English** (Hindi, Kannada, Tamil, Telugu, Bengali, Marathi, Gujarati, Malayalam, Punjabi, and English) with automatic language detection — so regional grocery names and local quantities (*आधा किलो, ढाई सौ ग्राम, पाव, डेढ़ किलो*) feel completely natural. For remote ordering and Khata repayments, `@DukaanSaathi_Bot` offers a clean universal English menu that still understands text and voice notes across Indian languages and Hinglish.
2. **Zero-Hallucination Accounting**  
   LLMs are great at understanding natural speech, but terrible at money math. Every price lookup, stock deduction, credit-limit check, and Khata balance runs deterministically in Python `Decimal` on **Neon PostgreSQL**:
   $$\text{Khata Balance} = \sum \text{Approved Credits} - \sum \text{Recorded Payments}$$
3. **Kiosk-Safe Privacy by Default**  
   Customers never see another customer's Khata balance, lookup is fuzzy/phonetic with last-4-digit phone disambiguation, and the voice counter automatically resets back to **Guest** immediately after every payment.
4. **Cloud Multilingual Indic Voice + Offline Local Fallback**  
   Uses **Sarvam AI** (Saaras v3 STT + Bulbul v3 streaming TTS) for auto-detected multilingual Indian speech (`USE_SARVAM=true`), with a 100% offline Apple Silicon local mode (`mlx-whisper` `large-v3-turbo` + Piper ONNX when `USE_SARVAM=false`).
5. **Non-Blocking Multi-Agent Back Office**  
   Credit risk auditing (**Lyzr** with per-customer memory) and real-time multi-agent operations (**BAND** room) run asynchronously after checkout so customer voice latency stays unaffected.

---

## Architecture

```mermaid
flowchart LR
    subgraph Channels["Customer Channels"]
        VC["In-Store Voice Counter\n(Next.js + LiveKit WebRTC)"]
        TG["Remote Ordering & Dues\n(Telegram @DukaanSaathi_Bot)"]
    end

    subgraph VoiceAI["Real-Time Voice & NLU"]
        STT["MLX Whisper / Sarvam STT"]
        LLM["NVIDIA NIM Nemotron\n(Dual-Key Failover)"]
        TTS["Piper Hindi ONNX / Sarvam TTS"]
    end

    subgraph Core["Deterministic Core (FastAPI)"]
        LEDGER["Decimal Khata Ledger\n& Live Inventory Engine"]
        RZP["Razorpay Test Mode\nUPI & Card QR / Links"]
        SCHED["Monthly Auto-Reminder\nScheduler"]
    end

    subgraph BackOffice["Async Multi-Agent Back Office"]
        LYZR["Lyzr Merchant Co-Pilot\n(Risk & Customer Memory)"]
        BAND["BAND Operations Room\n(raju-voice-agent ↔ merchant-co-pilot)"]
    end

    DB[("Neon Serverless\nPostgreSQL")]
    DASH["Shopkeeper Dashboard\n(Orders · Khata · Inventory · Cash Counter)"]

    VC <--> STT --> LLM --> TTS --> VC
    TG <--> LLM
    LLM --> LEDGER
    LEDGER <--> DB
    LEDGER --> RZP
    LEDGER -. async 0ms .-> LYZR --> BAND
    SCHED --> TG
    DASH <--> LEDGER
```

---

## Key Features

### In-Store Voice Counter (`/`)
- **Multilingual Indic Conversation:** Supports Hindi, Kannada, Tamil, Telugu, Bengali, Marathi, Gujarati, Malayalam, Punjabi, and Indian English — understanding colloquial Indian quantities (*आधा किलो, ढाई सौ ग्राम, पाव, डेढ़ किलो*), phonetic STT typos, multi-item orders, cart edits, and removals.
- **Smart Out-of-Stock Substitution:** Automatically checks live Neon stock and suggests an in-stock alternative from the same category when an item is out of stock.
- **4-Way Checkout & Walk-In Khata Repayment:** Settle via **Cash**, **Razorpay UPI QR**, **Card**, or **Khata** — or walk up with an empty cart anytime to pay off existing Khata dues (full or partial) via UPI/Card QR.
- **Owner Escalation:** Requests outside counter scope (returns, refunds, home delivery, wholesale) are flagged live into the shopkeeper's BAND room.

### Telegram Bot (`@DukaanSaathi_Bot`)
- **One-Time Onboarding:** Captures customer name and 10-digit phone number (automatically linking to any existing Khata account to prevent duplicates).
- **2-Option Menu (`Order Items` & `Pay Khata`):** Send a full list in one message, multiple texts, or voice notes; NVIDIA NIM parses natural speech and asks clarifying questions when an item is ambiguous (e.g. multiple cooking oils).
- **Native Emoji Reactions:** Reacts with `👀` on voice notes, `👍` on item lists, `❤️` on thank-yous, and `🤝` on greetings.
- **Instant Payment Options:** Choose **Cash at pickup**, **UPI (Razorpay)**, or **Khata** right inside Telegram.

### Shopkeeper Dashboard (`/dashboard`)
- **Live Orders:** Real-time bills with human-readable Order Notes and SSE auto-refresh.
- **Customer Khata & Payment Reminders:** 1-click per-customer **Payment Reminder** sends a live Razorpay UPI link directly to Telegram, plus a configurable **Monthly Auto-Reminder** (choose any day `1–28` + `Send All Due Reminders` button).
- **Live Inventory:** Real-time stock `+/-` controls and add-item form backed by Neon DB.
- **Cash Counter:** Dedicated tab to tick off full or partial cash received at the counter (`Half` / `Full` / custom `₹` amount), updating Neon DB, sending a Telegram receipt, and logging to BAND.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, WebGPU Voice Orb |
| **Voice Pipeline** | LiveKit WebRTC + LiveKit Agents, Silero VAD, Sarvam AI (Saaras v3 STT + Bulbul v3 TTS across 10 Indian languages), plus local MLX Whisper (`large-v3-turbo`) + Piper ONNX fallback |
| **LLM & NLU** | NVIDIA NIM (`nemotron-3.5-super-vl-120b-a12b` + `nemotron-3-ultra-550b-a55b` dual-key failover) |
| **Backend & Ledger** | FastAPI, SQLAlchemy Async, Neon Serverless PostgreSQL (`asyncpg`), Python `Decimal` |
| **Payments & Messaging** | Razorpay Test Mode Payment Links & QR, Telegram Bot API (`@DukaanSaathi_Bot`) |
| **Multi-Agent Back Office** | BAND (`app.band.ai`) A2A Room, Lyzr Studio Merchant Co-Pilot (Memory + Risk Audit) |

---

## Project Structure

```text
dukaan-saathi/
├── backend/
│   ├── main.py                     # FastAPI app, lifespan DB seed, Telegram polling & reminder scheduler
│   ├── config.py                   # Pydantic Settings (.env loader)
│   ├── api/
│   │   ├── routes_conversational.py # LiveKit tokens, UPI/Khata settlement, Razorpay links
│   │   ├── routes_customers.py     # Khata balances, Cash Counter tick-off, monthly auto-reminders
│   │   ├── routes_orders.py        # Order history & merchant approval endpoints
│   │   ├── routes_catalog.py       # Live inventory CRUD
│   │   └── routes_events.py        # Server-Sent Events (SSE) live dashboard updates
│   ├── voice/
│   │   ├── livekit_agent.py        # Raju voice agent (STT, LLM failover, TTS, tools, state)
│   │   └── tts_engine.py           # Piper Hindi ONNX & Sarvam AI TTS engine
│   ├── db/
│   │   ├── models.py               # Customer, CatalogItem, Order, LedgerEntry, BandMessage
│   │   ├── ledger.py               # Deterministic Decimal accounting & BAND/Lyzr mirroring
│   │   └── seed.py                 # Kirana catalog seed
│   ├── agents/
│   │   ├── band_bus.py             # Live BAND multi-agent room publisher
│   │   └── merchant_agent.py       # Async Lyzr Merchant Co-Pilot risk & memory auditor
│   ├── integrations/
│   │   └── telegram_bot.py         # @DukaanSaathi_Bot interactive menu, voice/text NLU & reminders
│   └── payments/
│       └── razorpay_client.py      # Razorpay Test Mode payment links & QR generator
├── frontend/
│   └── src/app/
│       ├── page.tsx                # In-store Voice Counter + live Cart + UPI & Telegram QR modals
│       └── dashboard/page.tsx      # Orders, Customer Khata, Store Inventory & Cash Counter
└── tests/unit/                     # Unit tests for ledger, skills, and API endpoints
```

---

## Quick Start

### 1. Prerequisites
- Python 3.10+ & Node.js 18+
- [LiveKit Server](https://docs.livekit.io/home/self-hosting/local/) (`livekit-server --dev`)
- `ffmpeg` (for Telegram `.ogg` voice notes)

### 2. Configure Environment
```bash
git clone https://github.com/subhwastaken/dukaan-saathi.git
cd dukaan-saathi
cp .env.example .env
# Fill in DATABASE_URL (Neon), NVIDIA_API_KEY_*, RAZORPAY_KEY_*, TELEGRAM_BOT_TOKEN, BAND_*, LYZR_*
```

### 3. Install Dependencies
```bash
pip install -e .
cd frontend && npm install && cd ..
```

### 4. Run All 4 Services Locally
Open 4 terminals from the project root:

```bash
# Terminal 1 — FastAPI Backend + Telegram Bot + Auto-Reminder Scheduler (:8000)
python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8000

# Terminal 2 — Local LiveKit WebRTC Server (:7880)
livekit-server --dev

# Terminal 3 — LiveKit Voice Agent Worker (Raju)
python3 -m backend.voice.livekit_agent dev

# Terminal 4 — Next.js Frontend (:3000)
cd frontend && npm run dev
```

- **Voice Counter:** [http://localhost:3000](http://localhost:3000)
- **Shopkeeper Dashboard:** [http://localhost:3000/dashboard](http://localhost:3000/dashboard)
- **API Health:** [http://localhost:8000/health](http://localhost:8000/health)

---

## License

MIT
