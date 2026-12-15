"""Geometry-aware candidates on one package face, with traceable evidence."""
from __future__ import annotations

import re

from ..ocr import OCRBox
from .validation import QUANTITY


def evidence(parts):
    text = " ".join(b.text for b in parts)
    return OCRBox(text, min(b.confidence for b in parts),
                  [min(b.bbox[0] for b in parts), min(b.bbox[1] for b in parts),
                   max(b.bbox[2] for b in parts), max(b.bbox[3] for b in parts)],
                  image_id=parts[0].image_id,
                  original_text=" ".join(b.original_text or b.text for b in parts))


def adjacent(label, value):
    """A short gap horizontally, or a value immediately underneath the label."""
    if label.image_id != value.image_id or min(label.confidence, value.confidence) < .55:
        return False
    x, y, r, b = label.bbox
    left, top, right, bottom = value.bbox
    h = max(b - y, 1)
    same_row = min(b, bottom) - max(y, top) >= .45 * min(h, bottom - top)
    if same_row:
        return -.15*h <= left - r <= 3*h
    overlap = min(r, right) - max(x, left)
    return -.25*h <= top - b <= 1.2*h and overlap >= .55 * min(r-x, right-left)


NET_LABEL = re.compile(r"net\s*(?:weight|quantity|contents?|wt|qty)\s*[:.-]?", re.I)
BONUS = re.compile(r"(\d{1,8})\s*(g|ml|kg|l)\s*\+\s*(\d{1,8})\s*\2\s*(?:extra|free)?\s*=\s*(\d{1,8})\s*\2", re.I)


def nearby_quantity(boxes):
    candidates = {}
    for label in boxes:
        if not NET_LABEL.fullmatch(label.normalized_text):
            continue
        for other in boxes:
            if not adjacent(label, other):
                continue
            text = other.normalized_text
            qty = QUANTITY.fullmatch(text)
            bonus = BONUS.fullmatch(text)
            if qty:
                value = qty[1] + " " + qty[2].lower()
            elif bonus and int(bonus[1]) + int(bonus[3]) == int(bonus[4]):
                value = bonus[4] + " " + bonus[2].lower()
            else:
                continue
            candidates[value] = evidence([label, other])
    return next(iter(candidates.items())) if len(candidates) == 1 else (None, None)


MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


def named_month(boxes):
    """Read a month only when paired with a packing/manufacture label."""
    for label in boxes:
        if not re.fullmatch(r"(?:date of )?(?:packaging|packing|manufacture|pkd|mfd|mfg)\s*[:.]?", label.text, re.I):
            continue
        values = []
        for other in boxes:
            match = re.fullmatch(r"([A-Z]{3})[\s/-]+(\d{4}|\d{2})", other.text.upper())
            if match and match[1] in MONTHS and adjacent(label, other):
                year = match[2] if len(match[2]) == 4 else "20" + match[2]
                values.append((f"{MONTHS.index(match[1])+1:02d}/{year}", evidence([label, other])))
        if len(values) == 1:
            return values[0]
    return None, None
