"""Conservative syntax checks for screening. These do not establish legal validity."""
from __future__ import annotations

import re
from datetime import date
from decimal import Decimal

# Include both Indian and international thousands grouping. Limit the size
# before conversion and never accept a prefix of a malformed number.
AMOUNT = r"(?:[0-9]{1,2}(?:,[0-9]{2}){1,3},[0-9]{3}|[0-9]{1,3}(?:,[0-9]{3}){1,3}|[0-9]{1,12})(?:\.[0-9]{1,2})?"
PRICE = re.compile(
    r"\b(?:MRP|maximum\s+retail\s+price)\b\s*[:\-]?\s*"
    r"(?:\(?\s*incl(?:usive)?\.?\s+of\s+(?:all\s+)?taxes\s*\)?\s*[:\-]?\s*)?"
    r"(?:₹\s*)?(" + AMOUNT + r")"
    r"(?![\w.,]|\s*(?:/[\s\d]|-\s*\d|\d|%|(?:kg|g|mg|ml|l|cl|pcs?|pieces?)\b))", re.I)
QUANTITY = re.compile(r"([0-9]{1,10}(?:\.[0-9]{1,6})?)\s*(kg|g|mg|l|ml|cl|pcs?|pieces?)", re.I)
PLACEHOLDER = re.compile(r"(?:n\s*[/.-]?\s*a|none|null|nil|unknown|not (?:available|applicable)|[-.]+)", re.I)


# Only convert within a physical dimension. Multipacks and bonus quantities
# without one explicit total need a human interpretation.
UNITS = {
    "mg": ("mass", 1), "g": ("mass", 1000), "kg": ("mass", 1000000),
    "ml": ("volume", 1), "cl": ("volume", 10), "l": ("volume", 1000),
    **{unit: ("count", 1) for unit in ("pc", "pcs", "piece", "pieces")},
}


def normalized_quantity(text):
    match = QUANTITY.fullmatch(text.casefold())
    if not match:
        return None
    dimension, factor = UNITS[match[2]]
    value = Decimal(match[1]) * factor
    if value <= 0 or (dimension == "count" and value != value.to_integral_value()):
        return None
    return dimension, value


def normalized_date(text: str):
    """Preserve month-only precision when comparing printed dates."""
    match = re.fullmatch(r"(?:(\d{1,2})[/-])?(\d{1,2})[/-](\d{4}|\d{2})", text)
    if match:
        day, month, year = match.groups()
    else:
        match = re.fullmatch(r"(\d{4})[/-](\d{1,2})", text)
        if not match:
            return None
        year, month = match.groups()
        day = None
    try:
        parsed = date(int(year) + (2000 if len(year) == 2 else 0), int(month), int(day or 1))
    except ValueError:
        return None
    return parsed.isoformat() if day else parsed.isoformat()[:7]


def valid_date(text: str) -> bool:
    return normalized_date(text) is not None


def invalid_reason(key: str, value) -> str | None:
    text = str(value if value is not None else "").strip()
    if not text or PLACEHOLDER.fullmatch(text):
        return "Provide a declaration instead of a blank or placeholder."
    if key == "mrp" and (not re.fullmatch(AMOUNT, text) or float(text.replace(",", "")) <= 0):
        return "Check the printed MRP and currency grouping."
    if key == "net_quantity":
        match = QUANTITY.fullmatch(text)
        if not match or float(match[1]) <= 0:
            return "Check the positive quantity and printed unit."
    if key == "date" and not valid_date(text):
        return "Check the calendar date. Use MM/YYYY, YYYY/MM or DD/MM/YYYY."
    if key == "consumer_care":
        phone = re.search(r"(?<!\d)(?:\d[ ().+-]*){6,14}\d(?!\d)", text)
        email = re.search(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}", text, re.I)
        if not (phone or email):
            return "Verify the consumer care number or email on the label."
    return None
