"""Strict, anchored reads for printed labels with offset ink-stamped values."""
import re

from .extractor import make_field
from .normalizer import normalize_for_match
from .spatial import MONTHS, evidence
from .validation import AMOUNT, QUANTITY, invalid_reason, normalized_date

LABELS = {
    "mrp": re.compile(r"(?:MRP|max(?:imum)?\.?\s*retail\s*price)\s*[.:\-]?\s*₹?\s*", re.I),
    "net_quantity": re.compile(r"(?:net\s*(?:quantity|weight|contents?|vol(?:ume)?|qty|wt)|n\.\s*qty)"
                               r"\s*\.?\s*[:\-]?\s*", re.I),
    "date": re.compile(r"(?:(?:mfd|mfg|pkd)\.?\s*(?:date|on)?|manufacturing date|packed on|"
                       r"packing date|date of (?:packing|manufacture))\s*[:\-]?\s*", re.I),
}
EXPIRY = re.compile(r"\b(?:exp(?:iry|ires)?|best\s*before|use\s*by)(?:\s*date)?\b", re.I)
COMPETING = {
    "date": EXPIRY,
    "mrp": re.compile(r"\b(?:unit\s*(?:sale\s*)?price|usp|batch|lot|sale\s*price)\b", re.I),
    "net_quantity": re.compile(r"\b(?:per|serving|sugars?|protein|fat|sodium)\b", re.I),
}
PAIR = re.compile(r"(?:MFD|MFG|PKD)\.?\s*[-&/]\s*(?:USE\s*BY|EXP(?:IRY)?)\s*:?", re.I)
TAXES = r"\(?\s*incl(?:usive)?\.?\s*of\s*(?:all\s*)?taxes\s*\)?"
PRICE = re.compile(rf"(?:{TAXES}\s*:?\s*)?₹?\s*({AMOUNT})\s*(?:/-)?\s*(?:{TAXES})?", re.I)
NAMED = re.compile(r"(\d{1,2})?[\s./-]*([A-Z]{3})[\s./-]*(\d{2}|\d{4})")
PRINTED_DATE = re.compile(r"(?<![\d./-])(?:\d{1,2}[./-])?\d{1,2}[./-](?:\d{4}|\d{2})(?![\d./-])")


def competing_dates(field):
    """Preserve both printed dates if a prior pass grouped them in one reading."""
    if not field["detected"] or field.get("officer_verified"):
        return []
    values = {}
    for token in PRINTED_DATE.findall(field.get("source_text") or ""):
        normalized = normalized_date(_date(token))
        if normalized:
            values.setdefault(normalized, token)
    return list(values.values()) if len(values) > 1 else []


def _date(text):
    named = NAMED.fullmatch(text.upper())
    if named and named[2] in MONTHS:
        day = (named[1].zfill(2) + "/") if named[1] else ""
        year = named[3] if len(named[3]) == 4 else "20" + named[3]
        return f"{day}{MONTHS.index(named[2])+1:02d}/{year}"
    return re.sub(r"\s*([./-])\s*", "/", text)


def _value(key, text):
    if key == "date":
        value = _date(text)
    elif key == "net_quantity":
        metric = re.sub(r"\s*\(\d+(?:\.\d+)?\s*fl\.?\s*(?:o|0)z\)$", "", text, flags=re.I)
        match = QUANTITY.fullmatch(metric)
        value = f"{match[1]} {match[2].lower()}" if match else None
    else:
        match = PRICE.fullmatch(text)
        value = match[1].replace(",", "") if match else None
    if not invalid_reason(key, value):
        return value


def _near(label, other):
    """Allow slanted rows and a value immediately below an aligned heading."""
    x, y, r, b = label.bbox
    left, top, right, bottom = other.bbox
    h = b - y
    if not .4*h <= bottom-top <= 2.5*h:
        return False
    offset = abs(top + bottom - y - b) / 2
    if -.15*h <= left-r <= 8*h and offset <= 1.2*h:
        return True
    return (-.25*h <= top-b <= 1.2*h
            and min(r, right) - max(x, left) >= .5 * min(r-x, right-left))


def _distance(label, other):
    # Offset columns can put an expiry date closer to the wrong heading.
    return abs(sum(label.bbox[1::2]) - sum(other.bbox[1::2]))


def _paired_date(text):
    parts = re.split(r"\s*&\s*", text)
    if len(parts) == 2:
        first, last = map(_date, parts)
        start, end = normalized_date(first), normalized_date(last)
        if start and end and len(start) == len(end) and start < end:
            return first


def candidates(boxes, keys):
    """Never join fragments across passes. Never infer a date from ordering alone."""
    lines = [(box, normalize_for_match(box.text)) for box in boxes]
    rivals = {
        key: [box for box, text in lines if COMPETING[key].search(text) and not re.search(r"\d", text)]
        for key in keys
    }
    for label, text in lines:
        if label.confidence < .75:
            continue
        for key in keys:
            hit = LABELS[key].match(text)
            if not hit:
                continue
            paired = key == "date" and PAIR.fullmatch(text)
            tail = text[hit.end():]
            if tail and not paired:
                # A currency glyph often becomes a single digit attached to MRP.
                if key == "mrp" and re.fullmatch(r"M\.?R\.?P\.?\d", label.text, re.I):
                    continue
                value = _value(key, tail)
                if value:
                    yield key, _reading(key, value, [label])
                continue
            for other, token in lines:
                if (other is label or other.image_id != label.image_id
                        or other.confidence < .75 or not _near(label, other)):
                    continue
                if paired:
                    value = _paired_date(token)
                    if value:
                        yield key, _reading(key, value, [label, other])
                    continue
                # Bare integers in separate boxes can be batch numbers.
                if key == "mrp" and not re.search(r"₹|\.\d{2}|/-", token):
                    continue
                value = _value(key, token)
                if value and not any(_near(rival, other) and _distance(rival, other) <= _distance(label, other)
                                     for rival in rivals[key]):
                    yield key, _reading(key, value, [label, other])


def _reading(key, value, parts):
    return make_field(value, evidence(parts), .85, float(value) if key == "mrp" else None)
