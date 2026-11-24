# PRD: Dukaan Saathi (दुकान साथी)
**Autonomous Voice Ordering & Udhaar Assistant for Indian Kirana Stores**  
*Built for the Diwali Festiverse Agent-to-Agent Hackathon (Voice Track: Listen & Act)*  
**Status:** Approved v2 | **Team Size:** 1–2 | **Build Window:** Hackathon Sprint | **Target Deadline:** 24 Nov 2026, 10:00 PM IST

---

## 1. Summary
Dukaan Saathi turns spoken Indic voice notes into verified kirana orders, manages instant UPI payments via Razorpay (Test Mode), and maintains a mathematically deterministic udhaar (credit) ledger with zero manual bookkeeping.

The primary door is **Telegram**: a customer sends an Indic voice note ("भैया, 1 किलो चीनी, 500 ग्राम दाल और 1 लीटर तेल उधार पे लिख लो"). Three autonomous agents collaborate over **BAND**:
1. **Customer Voice Agent (Buyer Advocate):** Transcribes speech, extracts items/quantities, and negotiates terms or clarifies ambiguities.
2. **Merchant Agent (Shopkeeper Co-Pilot, powered by Lyzr):** Checks live catalog inventory, applies store policies, and evaluates udhaar credit risk using **Finch Skills**.
3. **Ledger & Settlement Agent:** Generates Razorpay test payment links/QR or records vendor-approved udhaar in a deterministic ledger.

The vendor approves high-risk actions (credit approvals, item substitutes) with one tap in their Telegram console or web dashboard.

**One-Line Pitch:** A customer sends a voice note in their native tongue; collaborative AI agents negotiate the order, check credit risk, generate Razorpay links, and update the udhaar book—leaving the shopkeeper in 100% control.

---

## 2. Problem and Hypothesis
Small Indian shopkeepers (kirana, dairy, general stores) spend 2+ hours daily decoding messy WhatsApp/Telegram messages, scribbling paper bills, and tracking credit in physical bahi-khatas (notebooks). Forgotten udhaar and disputed verbal totals cost vendors ₹10,000–₹25,000 every month.

### Hypotheses to Validate
1. **Customer Adoption:** Customers prefer sending a 10-second Telegram voice note over typing or installing a heavy proprietary app.
2. **Shopkeeper Pain Point:** Shopkeepers do not want an automated bot making unchecked credit commitments; they demand a 1-tap "Approve/Reject" safety gate.
3. **Agent Synergy:** Separating the Buyer's Advocate from the Merchant's Risk Guardian prevents hallucinated pricing and simulates real-world commerce bargaining.

---

## 3. Users & Personas
| User | Description | Core Need |
| :--- | :--- | :--- |
| **Kirana Vendor (Bhaiya)** | Speaks Hindi/Kannada, manages 150+ SKUs, tracks ₹50k+ in rolling udhaar. | Zero typing, no disputed accounts, instant payment alerts, 1-tap approval. |
| **Regular Customer** | Sends voice notes in Hinglish/regional dialects; prefers buying on weekly udhaar. | Fast voice ordering, transparent billing, easy balance check. |
| **Festive/Walk-in Buyer** | Purchases bulk items during rush hours (e.g., Diwali sweets/ration); pays via UPI. | Instant itemized total and quick UPI QR link via Telegram. |

---

## 4. Goals and Non-Goals
### Goals
- Process mixed-language Indic voice notes (Hindi, Hinglish, Kannada, English) into structured carts in $\le 3.5$ seconds.
- Demonstrate true bi-directional agent collaboration and negotiation over **BAND**.
- Eliminate manual calculation errors with a 100% deterministic ledger (zero LLM math).
- Support instant online checkout via **Razorpay Test Mode** and transparent udhaar book tracking.
- Win across all 5 hackathon sponsor categories (BAND, Lyzr, Finch, Agent37, AdaL).

### Non-Goals
- Real bank UPI fund transfers (Razorpay Test Mode is strictly used for the demo).
- Automatic debit or automated debt recovery without vendor permission.
- Native Android/iOS APK builds (Telegram Bot + responsive Web Console only).
- Multi-tenant marketplace routing (single-store deployment focus).

---

## 5. Success Metrics (Demo Target)
| Metric | Target | Verification Method |
| :--- | :--- | :--- |
| **End-to-End Latency** | $< 3.5$ seconds | Voice note receipt to customer confirmation & vendor approval prompt |
| **Catalog Match Accuracy** | $\ge 90\%$ | Benchmark against 20 test voice notes (clean, colloquial, noisy) |
| **Ledger Arithmetic Accuracy**| $100\%$ | Automated unit tests: `Balance == Sum(Approved Credits) - Sum(Payments)` |
| **Autonomous Safety Gates** | 0 unapproved credit actions | Zero balance modifications without explicit vendor authorization |
| **Multi-Agent Message Density**| $\ge 3$ agent exchanges per order | Verifiable message logs on BAND bus |

---

## 6. Scope Tiers

### P0 (Must Have for Demo Submission)
- **Telegram Bot Voice Ingestion:** Ingest `.oga` voice notes, convert audio, transcribe via Groq Whisper / Deepgram.
- **Finch Skill (`indic-kirana-matcher`):** Phonetic and colloquial SKU matching ("cheeni" $\to$ Sugar, "tel" $\to$ Mustard Oil).
- **BAND Agent-to-Agent Bus:** Customer Voice Agent and Merchant Agent negotiate cart items, substitutions, and payment terms.
- **Lyzr-Powered Merchant Co-Pilot:** Guardrails for inventory validation and udhaar credit risk assessment.
- **Razorpay Test Mode Integration:** Generate standard Razorpay payment links / mock checkout for "Pay Now" orders.
- **Deterministic Udhaar Ledger:** Neon Serverless Postgres double-entry records with 1-tap Telegram inline keyboard approval for the vendor.
- **Next.js Web Console & Landing Page:** Live modern vendor dashboard (Next.js App Router + shadcn/ui) connecting directly to Neon Postgres.

### P1 (Should Have)
- **Audio Soundbox Confirmation:** Spoken announcement ("₹240 प्राप्त हुए") using browser TTS or ElevenLabs Indic voice.
- **Vendor Web Console:** Live dashboard hosted on **Agent37** displaying order queues, customer balances, and BAND telemetry.
- **Automated Clarification Flow:** Bot asks quick audio/text clarification when confidence $< 0.8$ instead of guessing.

### P2 (Stretch / Post-Hackathon)
- **Polite Udhaar Reminder Drafts:** Merchant Agent drafts gentle festive reminders on WhatsApp/Telegram; sent only on vendor approval.
- **Counter Mic Door:** Browser WebRTC microphone input for in-store walk-in customers.

---

## 7. Functional Requirements

### 7.1 Voice Ingestion & Translation
- **FR-1:** Receive voice notes from Telegram Bot API (`getUpdates` / Webhook).
- **FR-2:** Transcribe audio with Indic language identification (Hindi, Kannada, Hinglish).
- **FR-3:** Parse entities: item name, quantity, unit (kg, g, litre, packet), and payment preference (cash, UPI, udhaar).

### 7.2 Multi-Agent Negotiation & Finch Skills
- **FR-4:** **Finch Skill: `indic-kirana-matcher`** maps spoken names to canonical catalog IDs and unit prices. Prices are read-only; agents cannot fabricate pricing.
- **FR-5:** If quantity or variant is ambiguous, the Customer Agent prompts the user with inline choices.
- **FR-6:** **Finch Skill: `udhaar-risk-calculator`** checks the customer's outstanding balance:
  - If `balance + order_total <= credit_limit`: Pre-approve for vendor confirmation.
  - If `balance + order_total > credit_limit`: Merchant Agent initiates counter-offer over BAND (*"Existing udhaar is ₹600. Max new credit allowed is ₹300. Pay ₹200 now on UPI?"*).

### 7.3 Payment & Settlement
- **FR-7 (Pay Now):** Customer Agent triggers Ledger Agent to generate a **Razorpay Test Mode Order & Payment Link**. Customer receives clickable link in Telegram; webhook marks order paid on test success.
- **FR-8 (Pay Later / Udhaar):** Creates `state = pending_vendor_approval`. Vendor receives an interactive Telegram card with `[Approve]`, `[Edit]`, `[Reject]` buttons.
- **FR-9 (Deterministic Balance):** Balances are computed in pure Python/SQL: `Balance = SUM(Credits) - SUM(Payments)`. The LLM is strictly prohibited from computing numbers.

---

## 8. Multi-Agent Architecture (BAND + Lyzr + Finch)

Rather than a static sequential pipeline, Dukaan Saathi employs an autonomous **cooperative-negotiation architecture**:

```
 [ Telegram Customer Voice Note ]
               │
               ▼
   [ Customer Voice Agent ]  <──(BAND Bus)──>  [ Merchant Co-Pilot Agent ]
   - Voice intent & entities                   - Powered by Lyzr Agent Framework
   - Buyer advocate & budget                   - Finch: indic-kirana-matcher
   - Bargaining & clarifications               - Finch: udhaar-risk-calculator
               │                                       │
               └───────────────┬───────────────────────┘
                               ▼ (BAND Bus)
                    [ Ledger & Audit Agent ]
                    - Razorpay Test Checkout
                    - Neon Postgres Deterministic Book
                    - Vendor Telegram Approval Gate
```

### Agent Responsibilities & Protocols
| Agent | Core Technology | Primary Responsibility | Input / Output over BAND |
| :--- | :--- | :--- | :--- |
| **Customer Voice Agent** | Groq Whisper + **NVIDIA NIM** (`meta/llama-3.3-70b-instruct`) | Buyer advocate. Transcribes voice, extracts cart intent, negotiates on customer's behalf. | In: Audio file<br>Out: `ORDER_PROPOSAL {items, payment_type}` |
| **Merchant Co-Pilot Agent** | **Lyzr Framework** + **Finch Skills** | Protects store inventory and credit margin. Enforces catalog rules and credit thresholds. | In: `ORDER_PROPOSAL`<br>Out: `ORDER_AGREED` or `COUNTER_OFFER` |
| **Ledger & Settlement Agent** | Pure Python + **Razorpay Test SDK** + **Neon Postgres** | Calculates totals deterministically, issues test payment links, and locks ledger entries on vendor approval. | In: `FINALIZED_ORDER`<br>Out: `PAYMENT_LINK` / `LEDGER_CONFIRMATION` |

---

## 9. Data Model (Neon Serverless Postgres Deterministic Ledger)

```sql
-- Store catalog with phonetic aliases
CREATE TABLE catalog_item (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    aliases_json JSONB NOT NULL, -- e.g. ["cheeni", "shakkar", "sugar", "sakre"]
    unit VARCHAR(50) NOT NULL,   -- kg, litre, packet
    unit_price NUMERIC(10, 2) NOT NULL,
    stock_qty NUMERIC(10, 2) NOT NULL
);

-- Customer profile and credit limits
CREATE TABLE customer (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    telegram_id BIGINT UNIQUE,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    credit_limit NUMERIC(10, 2) DEFAULT 1500.00,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Individual orders
CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES customer(id) ON DELETE CASCADE,
    items_json JSONB NOT NULL,
    total_amount NUMERIC(10, 2) NOT NULL,
    status VARCHAR(50) NOT NULL, -- pending_negotiation, awaiting_approval, paid, on_credit, rejected
    payment_method VARCHAR(50) NOT NULL, -- razorpay_test, udhaar, cash
    razorpay_order_id VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Immutable financial ledger (zero LLM updates)
CREATE TABLE ledger_entry (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES customer(id) ON DELETE CASCADE,
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    entry_type VARCHAR(20) NOT NULL, -- 'CREDIT' (adds debt) or 'PAYMENT' (clears debt)
    amount NUMERIC(10, 2) NOT NULL,
    approved_by_vendor BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

*Formula:*  
$$\text{Customer Balance} = \sum \text{Approved Credits} - \sum \text{Payments}$$

---

## 10. Sponsor Stack Integration Matrix (Winning Strategy)

To maximize score and qualify for every sponsor category prize:

| Sponsor | Prize Category | Exact Implementation in Dukaan Saathi |
| :--- | :--- | :--- |
| **BAND** | **$250 Cash Pool** | Orchestrates bi-directional task delegation and real-time state synchronization between Customer Voice Agent and Merchant Co-Pilot. |
| **Lyzr** | **$250 Cash + $250 Credits** | Powers the Merchant Co-Pilot using the Lyzr Agent SDK to enforce vendor business rules, inventory constraints, and safety governance. |
| **Finch** | **Best Use of Finch Stack** | Implements two reusable agent skills: `indic-kirana-matcher` (phonetic catalog lookup) and `udhaar-risk-calculator`. |
| **Agent37**| **$200 Cash + $1,500 Credits**| Packages and deploys the backend multi-agent service (FastAPI, BAND bus worker, Telegram listener) inside an Agent37 isolated cloud sandbox. |
| **AdaL** | **AdaL Pro + $500 Credits** | Serves as the AI host/narrator and automated generator for the 2-minute demo presentation video. |
| *(Stack Core)* | *(Ecosystem)* | **Neon Postgres** for serverless shared DB; **NVIDIA NIM** for high-throughput Indic reasoning; **Next.js on Vercel** for live dashboard. |

---

## 11. Payment Gateway: Razorpay Test Mode Setup
1. **Credentials:** Use public test keys (`rzp_test_...` and Test Secret) available immediately in Razorpay Dashboard (no business verification or KYC required).
2. **Payment Flow:**
   - Ledger Agent calls `razorpay_client.order.create({"amount": total * 100, "currency": "INR"})`.
   - Bot sends the generated payment link or renders Razorpay Test Checkout inline.
   - Test payment success triggers Razorpay webhook `payment.captured` or client-side mock callback, marking order as `PAID`.
   - Audio trigger announces: *"Razorpay test payment of ₹X received."*

---

## 12. 19-Hour Sprint Implementation Plan

| Sprint Hour | Core Deliverable | Output / Verification Check |
| :--- | :--- | :--- |
| **00:00 – 02:00** | Environment setup: Telegram Bot token, Razorpay test keys, Neon Postgres connection string, NVIDIA NIM API key, BAND & Lyzr SDKs. | Telegram bot echoes voice notes; Neon DB connected; NVIDIA NIM inference verified. |
| **02:00 – 05:00** | Audio transcription (Groq Whisper) + Finch `indic-kirana-matcher` skill using NVIDIA NIM. | 15 test voice notes accurately mapped to catalog SKUs ($\ge 90\%$). |
| **05:00 – 09:00** | BAND message bus setup + Lyzr Merchant Agent with `udhaar-risk-calculator`. | Buyer Agent and Merchant Agent negotiate cart and credit over BAND. |
| **09:00 – 13:00** | Razorpay Test link generation + Neon Postgres deterministic ledger + Telegram inline vendor approval card. | 1-tap Telegram approval updates ledger balance with $100\%$ mathematical accuracy. |
| **13:00 – 16:00** | Deploy backend on **Agent37** sandbox + deploy **Next.js** vendor dashboard on Vercel connecting to Neon. | Live public URL running stably on Agent37 cloud; Next.js dashboard updating live. |
| **16:00 – 18:30** | Video production using **AdaL** ($\le 2$ minutes) + high-res screenshots. | MP4 demo video rendered with AdaL avatar narrator. |
| **18:30 – 19:00** | GitHub repo README polish, sponsor tag verification, final submission. | Public repo link submitted before 10:00 PM IST deadline. |

---

## 13. Winning 2-Minute Demo Script (Designed for AdaL)

- **0:00 – 0:25 | The Hook (Diwali Kirana Rush):**
  - *AdaL Narrator:* "It's Diwali evening in Bengaluru. Kirana stores face chaotic crowds, mixed dialects, and chaotic credit books. Meet Dukaan Saathi—where autonomous agents collaborate to take orders and manage udhaar."
- **0:25 – 0:50 | The Customer Voice Note (Telegram):**
  - Live demo: A user sends an Indic voice note on Telegram: *"भैया, 2 किलो बेसन, 1 किलो घी और ड्राई फ्रूट्स उधार पे भेज देना।"*
  - Fast transcription ($< 2.5$s) appears with items mapped to catalog.
- **0:50 – 1:20 | Real-Time Agent Negotiation over BAND:**
  - Split screen showing live BAND message board:
    - **Customer Agent:** *"Customer requests 3 items on credit."*
    - **Merchant Agent (Lyzr + Finch):** *"Customer existing balance is ₹750. Credit limit is ₹1000. Besan and Ghee approved on credit; Dry fruits require immediate payment."*
    - **Customer Agent:** Returns counter-offer to buyer; customer selects `[Pay ₹350 via Razorpay, rest on Udhaar]`.
- **1:20 – 1:40 | Razorpay Test Payment & Vendor 1-Tap Approval:**
  - Customer taps Razorpay test payment link $\to$ Instant simulated success.
  - Shopkeeper's Telegram pings with approval card $\to$ Bhaiya taps `[Approve]`.
  - Soundbox audio alert: *"₹350 received on Razorpay. ₹420 added to Udhaar."*
- **1:40 – 2:00 | Mathematical Ledger & Sponsor Architecture:**
  - Screen flashes customer's updated bahi-khata ledger (100% arithmetically verified).
  - Summary slide showing **BAND + Lyzr + Finch + Agent37 + AdaL** running harmoniously.
  - Closing CTA: Public GitHub repo link displayed.

---

## 14. Hackathon Submission Verification Checklist
- [ ] Team of 1–2 registered on event platform.
- [ ] Track selected: **Voice (Listen & Act)**.
- [ ] All 5 sponsors utilized and credited in README:
  - [ ] **BAND:** Agent-to-agent collaboration and negotiation bus.
  - [ ] **Lyzr:** Merchant co-pilot agent and governance guardrails.
  - [ ] **Finch:** Reusable skills (`indic-kirana-matcher`, `udhaar-risk-calculator`).
  - [ ] **Agent37:** Cloud sandbox hosting and persistent storage.
  - [ ] **AdaL:** 2-minute demo video creation.
- [ ] Working Telegram bot with audio ingestion.
- [ ] Razorpay Test Mode checkout link functional.
- [ ] Public GitHub repository with clear setup instructions.
- [ ] Demo video $\le 2$ minutes uploaded.
