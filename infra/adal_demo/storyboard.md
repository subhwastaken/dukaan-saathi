# Dukaan Saathi — 2-Minute Demo Video Screenplay (AdaL Host)
**Track:** Voice (Listen & Act) | **Theme:** Diwali Festiverse Agent-to-Agent Showdown  
**Format:** 120 Seconds Max (High-voltage, fast-paced live demo)

---

### [0:00 - 0:20] Scene 1: The Problem & The Diwali Kirana Rush
- **Visual:** AdaL AI Host appears in a split frame with live bustling Bengaluru kirana store footage.
- **AdaL Host (Voiceover):**  
  *"It's Diwali evening in Bengaluru. Kirana stores are packed with crowds, mixed Hindi, Kannada, and Hinglish dialects, and endless disputes over bahi-khata credit. Small shopkeepers lose up to ₹25,000 every single month in forgotten udhaar. Meet Dukaan Saathi: the autonomous agentic co-pilot where AI doesn't just assist—agents collaborate, negotiate, and settle."*

---

### [0:20 - 0:45] Scene 2: Indic Spoken Voice Note to Customer Agent
- **Visual:** Screen switches to Telegram chat on a mobile device. Customer taps voice record.
- **Customer Voice (Hindi):**  
  *"भैया, 2 किलो बेसन, 1 किलो देसी घी और दिवाली के लिए 1 किलो काजू उधार पे भेज देना।"*  
  *(Bhaiya, send 2kg besan, 1kg desi ghee, and 1kg cashews for Diwali on credit.)*
- **Visual:** Groq Whisper transcribes the audio in sub-second time. Customer Voice Agent parses the entities and broadcasts the `ORDER_PROPOSAL` directly to the BAND multi-agent room.

---

### [0:45 - 1:15] Scene 3: The Showdown — Multi-Agent Negotiation over BAND
- **Visual:** Split screen: Telegram on the left, live BAND Multi-Agent Terminal on the right.
- **BAND Event Stream:**
  1. `Customer Voice Agent`: *"Order proposal for 3 items. Requested payment: Udhaar."*
  2. `Merchant Co-Pilot Agent (Lyzr)` invokes `Finch: indic-kirana-matcher`: Maps colloquial items to catalog prices (Besan: ₹95/kg, Ghee: ₹620/kg, Kaju: ₹920/kg. Total: ₹1,730).
  3. `Merchant Co-Pilot Agent (Lyzr)` invokes `Finch: udhaar-risk-calculator`: Customer existing balance is ₹650. Credit ceiling is ₹1,500. New total ₹1,730 would exceed limit by ₹880!
  4. **The Counter-Offer:** Merchant Agent refuses blind debt: *"Counter-offer: Approve Besan and Ghee (₹810) on Udhaar. Cashews (₹920) require instant UPI payment."*
- **AdaL Host:**  
  *"Notice what just happened: instead of a dumb linear bot hallucinating credit, the Lyzr Merchant Agent protects the shopkeeper, initiating an autonomous split-payment counter-offer over BAND."*

---

### [1:15 - 1:40] Scene 4: 1-Tap Vendor Gate & Razorpay Test Settlement
- **Visual:** Customer taps `[Accept Counter-Offer]`. Vendor's Telegram phone and Next.js Live Console simultaneously light up with the approval card.
- **Action:** Bhaiya taps `[Approve]` with one finger.
- **Visual:** Customer receives the Razorpay Test Payment link on Telegram and taps pay. Instant payment confirmation triggers the Soundbox:
- **Audio Soundbox:** *"Razorpay par ₹920 प्राप्त हुए। ₹810 उधारी खाते में जोड़े गए।"*

---

### [1:40 - 2:00] Scene 5: Deterministic Bahi-Khata Ledger & 5-Sponsor Architecture
- **Visual:** Next.js Dashboard displays the customer's Bahi-Khata ledger updating with 100% mathematical precision (zero LLM calculations).
- **Visual:** Fast tech stack architectural diagram highlighting all 5 sponsors:
  - **BAND:** Multi-agent negotiation bus
  - **Lyzr:** Merchant Co-pilot guardrails
  - **Finch:** Reusable Indic matcher & risk skills
  - **Agent37:** Cloud sandboxed hosting
  - **AdaL:** 2-minute video presentation
- **AdaL Host:**  
  *"Zero typing. Zero forgotten credit. Autonomous agents trading, collaborating, and settling for India's 12 million kiranas. Built for the Diwali Festiverse. Check out the public repo link below!"*
