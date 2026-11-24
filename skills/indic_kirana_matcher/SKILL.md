---
name: indic-kirana-matcher
description: >
  Finch skill for matching colloquial Indic spoken grocery queries (Hindi, Hinglish, Kannada, English)
  to canonical Kirana store catalog SKUs. Enforces read-only database pricing and deterministic line-item math.
version: 1.0.0
---

# Finch Skill: Indic Kirana Matcher

## Capabilities
1. Normalizes colloquial Indic names ("cheeni", "shakkar", "sakre" -> Sugar; "tel", "sarson" -> Oil).
2. Handles unit scaling (e.g. "aadha kilo" / "500g" -> 0.5 kg).
3. Enforces read-only catalog prices from database records.
4. Generates confidence scores and ambiguity flags for low-confidence spans (<0.8).
