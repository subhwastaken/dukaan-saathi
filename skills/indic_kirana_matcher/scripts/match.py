"""
Deterministic matching script for Finch Skill: indic-kirana-matcher.
Resolves spoken Indic grocery items to canonical catalog items with unit scaling and strict pricing.
"""
import re
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Dict, Any

def normalize_text(text: str) -> str:
    """Lowercases, strips punctuation, and normalizes spacing."""
    text = text.lower().strip()
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text)

def parse_indic_quantity(raw_qty: Any, raw_unit: str, target_unit: str) -> Decimal:
    """
    Normalizes colloquial quantities.
    e.g. 500 grams with target unit 'kg' -> 0.500
    1 aadha / half -> 0.5
    """
    qty_dec = Decimal(str(raw_qty or 1.0))
    raw_unit_norm = (raw_unit or "").lower().strip()

    if raw_unit_norm in ["g", "gm", "gram", "grams"] and target_unit == "kg":
        return (qty_dec / Decimal("1000.0")).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    if raw_unit_norm in ["ml", "milli", "millilitre"] and target_unit in ["litre", "l"]:
        return (qty_dec / Decimal("1000.0")).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    if "aadha" in raw_unit_norm or "half" in raw_unit_norm:
        return Decimal("0.500")

    return qty_dec.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)

def match_catalog_item(query_text: str, catalog: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Finds the best matching catalog item by exact alias, token match, or substring.
    """
    norm_query = normalize_text(query_text)
    best_match = None
    highest_score = 0.0

    for item in catalog:
        item_name_norm = normalize_text(item.get("name", ""))
        raw_aliases = item.get("aliases_json") or item.get("aliases") or []
        aliases = [normalize_text(a) for a in raw_aliases]

        # 1. Exact alias match -> 1.0
        if norm_query in aliases or norm_query == item_name_norm:
            return {"item": item, "confidence": 1.0, "reason": "exact_alias"}

        # 2. Check if any alias is contained as a distinct word in the query
        query_words = set(norm_query.split())
        for alias in aliases:
            alias_words = set(alias.split())
            if alias_words.issubset(query_words):
                return {"item": item, "confidence": 0.95, "reason": "alias_in_query"}

        # 3. Check token intersection
        for alias in aliases:
            alias_words = set(alias.split())
            if query_words and alias_words:
                overlap = len(query_words.intersection(alias_words))
                score = overlap / len(alias_words)
                if score > highest_score:
                    highest_score = score
                    best_match = item

        # 4. Substring check
        if norm_query in item_name_norm or any(a in norm_query for a in aliases):
            if highest_score < 0.85:
                highest_score = 0.85
                best_match = item

    if best_match and highest_score >= 0.5:
        return {"item": best_match, "confidence": round(highest_score, 2), "reason": "token_match"}

    return {"item": None, "confidence": 0.0, "reason": "no_match"}

def match_order_items(query_items: List[Dict[str, Any]], catalog: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Main Finch skill entrypoint.
    Takes parsed voice items and matches them against catalog with exact math.
    """
    matched_items = []
    total_conf = 0.0

    for q in query_items:
        raw_text = q.get("raw_text") or q.get("name") or ""
        raw_qty = q.get("qty") or 1.0
        raw_unit = q.get("unit") or ""

        match_res = match_catalog_item(raw_text, catalog)
        matched_item = match_res["item"]
        confidence = match_res["confidence"]
        total_conf += confidence

        if matched_item:
            target_unit = matched_item.get("unit", "packet")
            normalized_qty = parse_indic_quantity(raw_qty, raw_unit, target_unit)
            unit_price = Decimal(str(matched_item.get("unit_price", 0)))
            line_total = (normalized_qty * unit_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            matched_items.append({
                "raw_text": raw_text,
                "catalog_item_id": matched_item.get("id"),
                "sku_code": matched_item.get("sku_code"),
                "name": matched_item.get("name"),
                "unit": target_unit,
                "unit_price": float(unit_price),
                "qty": float(normalized_qty),
                "line_total": float(line_total),
                "confidence": confidence,
                "needs_clarification": confidence < 0.8
            })
        else:
            matched_items.append({
                "raw_text": raw_text,
                "catalog_item_id": None,
                "sku_code": None,
                "name": raw_text,
                "unit": raw_unit or "item",
                "unit_price": 0.0,
                "qty": float(raw_qty),
                "line_total": 0.0,
                "confidence": 0.0,
                "needs_clarification": True
            })

    avg_conf = round(total_conf / max(len(query_items), 1), 2)
    return {
        "matches": matched_items,
        "overall_confidence": avg_conf
    }
