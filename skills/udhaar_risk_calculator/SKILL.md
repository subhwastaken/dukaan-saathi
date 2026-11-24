---
name: udhaar-risk-calculator
description: >
  Finch skill for calculating Kirana credit risk, available udhaar limit, and automated
  split-payment counter-offers (e.g. pay X upfront on Razorpay, put remaining Y on Udhaar).
version: 1.0.0
---

# Finch Skill: Udhaar Risk Calculator

## Rules
1. Never allows unapproved credit beyond the customer's credit limit.
2. If `current_balance + order_total <= credit_limit`: Decision is `APPROVE_UDHAAR`.
3. If `current_balance + order_total > credit_limit`:
   - Calculates available headroom: `available = max(0, credit_limit - current_balance)`.
   - Recommends split-payment: `recommended_udhaar = available`, `recommended_upfront_razorpay = order_total - available`.
   - Decision is `COUNTER_OFFER`.
