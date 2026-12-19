from __future__ import annotations
import re
from ..ocr import OCRBox
from .date_roles import classify
from .validation import PRICE, normalized_date
from .identity import IDENTITY_KEYS, recognize_identity
from .spatial import evidence, make_field, nearby_quantity, named_month, possible_quantity
from .normalizer import normalize, normalize_for_match

# Window-join guards: lines farther apart than this are never one declaration.
MAX_WINDOW_GAP = 120
MAX_VALUE_GAP = 140
MIN_WINDOW_CONFIDENCE = 0.35
MAX_WINDOW_WIDTH = 3


def _lines(boxes: list[OCRBox]) -> list[list[OCRBox]]:
    """Row-aware line grouping: bucket by centre height, sort left-to-right."""
    groups: list[list[OCRBox]] = []
    for box in sorted(boxes, key=lambda b: (b.bbox[1], b.bbox[0])):
        cy = (box.bbox[1] + box.bbox[3]) / 2
        for group in groups:
            gy = sum((b.bbox[1]+b.bbox[3])/2 for b in group)/len(group)
            if abs(cy-gy) <= max(14, (box.bbox[3]-box.bbox[1])*.8): group.append(box); break
        else: groups.append([box])
    # Row-major order fixes inverted reads such as a value box above its label.
    ordered = [sorted(g, key=lambda b: b.bbox[0]) for g in groups]
    ordered.sort(key=lambda g: ((g[0].bbox[1]+g[0].bbox[3])//2, g[0].bbox[0]))
    return ordered


def _line_text(line: list[OCRBox]) -> str:
    return " ".join(b.normalized_text or b.text for b in line)


def _line_conf(line: list[OCRBox]) -> float:
    return sum(b.confidence for b in line) / len(line) if line else 0.0


def _gap(prev: list[OCRBox], nxt: list[OCRBox]) -> float:
    return nxt[0].bbox[1] - prev[-1].bbox[3]


def _union_box(boxes: list[OCRBox]) -> list[int]:
    return [min(b.bbox[0] for b in boxes), min(b.bbox[1] for b in boxes),
            max(b.bbox[2] for b in boxes), max(b.bbox[3] for b in boxes)]


def _match_windows(entries: list[tuple[str, OCRBox]], pattern: str) -> tuple[str | None, OCRBox | None]:
    """Try 1-3 consecutive lines so split declarations ("MRP" / "Rs 120") join.

    Windows with a low-confidence line or a large vertical gap are rejected;
    wider windows pay a small penalty so single-line hits win ties.
    """
    best: tuple[float, str, OCRBox] | None = None
    for i in range(len(entries)):
        window_boxes: list[OCRBox] = []
        for width in range(1, MAX_WINDOW_WIDTH + 1):
            if i + width > len(entries): break
            text, box = entries[i + width - 1]
            window_boxes.append(box)
            if box.confidence < MIN_WINDOW_CONFIDENCE: break
            if width > 1 and _gap([entries[i + width - 2][1]], [box]) > MAX_WINDOW_GAP: break
            joined = " ".join(entries[i + k][0] for k in range(width))
            match = re.search(pattern, joined, re.I)
            if not match or match.start() >= len(entries[i][0]):
                continue
            conf = sum(b.confidence for b in window_boxes) / len(window_boxes)
            score = conf - 0.03 * (width - 1) + min(len(joined), 30) * 0.001
            if best is None or score > best[0]:
                source = window_boxes[0]
                if width > 1:
                    source = OCRBox(joined, conf, _union_box(window_boxes), image_id=source.image_id,
                                    original_text=" ".join(b.original_text or b.text for b in window_boxes),
                                    normalized_text=joined)
                best = (score, match.group(1).strip(), source)
            break  # Keep the shortest complete match for this starting line.
    return (best[1], best[2]) if best else (None, None)


MFR_LABEL = re.compile(
    r"\b(?:manufactured(?:\s*(?:and|&)\s*packed)?|packed|imported|mf[gd]\.?|mktd?\.?)\s*by\b", re.I)
MFR_STOP = re.compile(
    r"\b(?:address|reg(?:istered|d\.?)\s*office|mrp|max(?:imum)?\s*retail|net\s*(?:wt|quantity|qty|weight|vol)"
    r"|mf[gd]|pkd|exp(?:iry)?|use\s*by|best\s*before|batch|lot|care|helpline|toll\s*free|customer|consumer"
    r"|country\s*of\s*origin|made\s*in|fssai|lic\.?\s*no|ingredients?|nutrition)|1800|1860|₹|@", re.I)
POSTAL = re.compile(
    r"\b(?:road|rd|street|lane|plot|sector|area|city|park|village|estate|floor|dist|district|pin)\b"
    r"|\b\d{6}\b|^\s*\d[\w/-]*\s+[^,]+,", re.I)


def _manufacturer_block(entries):
    """Keep the business name and any adjacent postal line as separate evidence."""
    for i, (text, box) in enumerate(entries):
        heading = MFR_LABEL.search(text)
        if not heading:
            continue
        lines, parts = [text], [box]
        address = (None, None)
        for line, other in entries[i + 1:i + 5]:
            if (other.image_id != box.image_id or other.confidence < MIN_WINDOW_CONFIDENCE
                    or _gap([parts[-1]], [other]) > MAX_VALUE_GAP
                    or MFR_STOP.search(line) or MFR_LABEL.search(line)):
                break
            if POSTAL.search(line) and re.search(r"\d", line) and re.search(r"[a-z]", line, re.I):
                address = (line, other)
                break
            if re.search(r"\d", line) or len(" ".join(lines)) > 200:
                break
            lines.append(line)
            parts.append(other)
        value = " ".join(lines)
        if re.search(r"[a-z]", value[heading.end():], re.I):
            return value, evidence(parts) if len(parts) > 1 else box, address
    return None, None, (None, None)


def _prices(entries):
    """Only join adjacent label/value fragments, keeping their full evidence."""
    for start, (text, box) in enumerate(entries):
        if not re.search(r"\b(?:MRP|maximum retail price)\b", text, re.I):
            continue
        parts = []
        boxes = []
        for line, item in entries[start:start + MAX_WINDOW_WIDTH]:
            if boxes and (_gap(boxes, [item]) > MAX_WINDOW_GAP or item.image_id != box.image_id):
                break
            if parts and re.search(r"\b(?:MRP|maximum retail price)\b", line, re.I):
                break
            parts.append(line)
            boxes.append(item)
            joined = " ".join(parts)
            matches = list(PRICE.finditer(joined))
            if matches:
                evidence = OCRBox(joined, min(b.confidence for b in boxes),
                                  _union_box(boxes), image_id=box.image_id,
                                  original_text=" ".join(b.original_text or b.text for b in boxes))
                for match in matches:
                    yield match[1].replace(",", ""), evidence
                break


def _row_entry(line):
    if len(line) == 1:
        return normalize_for_match(_line_text(line)), line[0]
    text = _line_text(line)
    return normalize_for_match(text), OCRBox(
        text, _line_conf(line), _union_box(line), image_id=line[0].image_id,
        original_text=" ".join(b.original_text or b.text for b in line), normalized_text=text)


def extract_fields(boxes: list[OCRBox], semantic_resolver=None) -> dict:
    for box in boxes: box.normalized_text = normalize(box.text)
    lines = _lines(boxes)
    entries = [_row_entry(line) for line in lines if line]
    prices = list(_prices(entries))
    # An overlapping detection from another variant can obscure a complete
    # price inside a row. Never join unrelated fragments from raw boxes.
    for line in lines:
        for box in line:
            # Only recover self-contained amounts in overlapping detections.
            # Adjacent boxes can contain a continuation, unit or decimal.
            if not any(box.bbox[0] <= other.bbox[0] and other.bbox[2] <= box.bbox[2]
                       for other in line if other is not box):
                continue
            for hit in PRICE.finditer(normalize_for_match(box.text)):
                amount = hit[1].replace(",", "")
                if re.fullmatch(r"\d+\.\d{2}", amount) and not any(
                        value == amount and item.image_id == box.image_id for value, item in prices):
                    prices.append((amount, box))
    mrp, mrp_box = max(prices, key=lambda p: p[1].confidence, default=(None, None))
    qty, qty_box = _match_windows(
        entries, r"\bnet\s*(?:quantity|qty|wt|weight|contents?|vol(?:ume)?)?\.?\s*[:\-]?\s*"
                 r"(\d+(?:\.\d+)?\s*(?:kg|mg|g|ml|cl|l|pcs?|pieces?))\b(?!\s*\+)")
    if not qty:
        qty, qty_box = nearby_quantity(boxes)
    labelled = bool(qty)
    if not qty:
        qty, qty_box = possible_quantity(boxes)
    if qty:
        qty = re.sub(r"\s*([a-z]+)$", r" \1", qty.lower())
    date, date_box = _match_windows(entries, r"\b(?:mfd|mfg|manufacturing date|manufactured on|packed on|packing date|date of packing)\s*[:\-]?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2})(?![\d/-])")
    if not date:
        date, date_box = named_month(boxes)
    date_field = make_field(date, date_box, .92)
    # Reuse the stamp parser for complete, explicitly labelled readings in
    # the ordinary pass. Spatial guesses still require small-print mode.
    dates = {normalized_date(date): date_field} if date else {}
    for box in boxes:
        for role, reading in classify([box]):
            if role == "date":
                dates.setdefault(normalized_date(reading["value"]), reading)
    if dates:
        date_field = next(iter(dates.values()))
        if len(dates) > 1:
            date_field["ocr_disputed"] = True
    manufacturer, manufacturer_box, adjacent_address = _manufacturer_block(entries)
    # Gemini is opt-in through GEMINI_API_KEY and only sees unresolved short labels.
    if semantic_resolver and semantic_resolver.enabled and not (manufacturer or date):
        for line, line_box in entries:
            if re.search(r"\bmfd\b", line, re.I):
                resolved = semantic_resolver.classify_label(line)
                if resolved and resolved.get("field") == "manufacturer": manufacturer, manufacturer_box = line, line_box
                break
    # MFD only means a company when followed by BY; a date uses the date pattern above.
    address, address_box = _match_windows(entries, r"\b(?:address|reg(?:istered|d\.?)\s+office)\s*[:\-]?\s*(.+)")
    if not address or MFR_STOP.match(address):
        address, address_box = adjacent_address
    consumer, consumer_box = _match_windows(entries, r"(?:(?:customer|consumer)\s*(?:care|support|services?)|care\s*line|helpline|toll\s*free)\s*[:\-]?\s*(.+)")
    origin, origin_box = _match_windows(entries, r"(?:country\s+of\s+origin|made\s+in)\s*[:\-]?\s*(.+)")
    if not origin:
        for b in boxes:
            compact = re.fullmatch(r"(?:madein|countryoforigin)[:.-]?([a-z]{3,25})", b.text, re.I)
            if compact:
                origin, origin_box = compact[1].title(), b
                break
    identity = recognize_identity(boxes)
    fields = {}
    for key in IDENTITY_KEYS:
        reading = identity.get(key)
        fields[key] = make_field(reading.value, reading.box, reading.weight) if reading else make_field(None, None)
    return {
        **fields,
        "manufacturer": make_field(manufacturer, manufacturer_box, .90),
        "address": make_field(address, address_box, .78),
        "net_quantity": make_field(qty, qty_box, .95 if labelled else .50),
        "mrp": make_field(mrp, mrp_box, .97, float(mrp) if mrp else None),
        "date": date_field,
        "consumer_care": make_field(consumer, consumer_box, .88),
        "country_of_origin": make_field(origin, origin_box, .90),
        "_mrp_values": [float(value) for value, _ in prices],
    }
