"""Rank photographed lines by role. The model cannot generate text or look up a SKU."""
import json
import logging
import re
from dataclasses import replace
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from .adaptive import REVIEW_STATUSES, project
from .declarations.identity import (CATEGORY, IDENTITY_KEYS, MODIFIER, TASTE, _display_text,
                                    _lines, _logo_word, _stacked, _usable, title_after_logo)
from .declarations.spatial import evidence, make_field
from .identity_support import _codes, _compatible, _key
from .ocr import OCRBox

MODEL = Path(__file__).with_name("visual_identity.json")
VERSION = 1
# Narrow badges often lose every space in OCR. Check the compact text only
# for tentative brand suggestions so genuine names such as Protein Bar survive.
NUTRITION_CLAIM = re.compile(
    r"(?:(?:rich|high|low)in|(?:good|excellent)?sourceof|contains|fortifiedwith)"
    r"(?:dietary)?(?:fib(?:re|er)|proteins?|calcium|iron|vitamins?\w*|minerals?|"
    r"omega3|fat|sodium|sugar|calories|carbohydrates?)"
)


def _candidates(boxes):
    # Limit work on dense panels. Form headings only within a single OCR pass.
    lines = [b for b in boxes if b.confidence >= .55 and _usable(b.text.strip())]
    lines = sorted(lines, key=lambda b: b.bbox[3] - b.bbox[1], reverse=True)[:24]
    rows = list(_lines(lines))
    for box in lines + rows:
        yield box, False
    for top, bottom in zip(rows, rows[1:]):
        if _stacked(top, bottom) and (CATEGORY.search(bottom.text) or MODIFIER.match(top.text)):
            yield evidence([top, bottom]), True


def _appearance(crop):
    # Relative ink contrast, colour and edge density of the actual printed area.
    patch = cv2.resize(crop, (48, 16), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    saturation = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)[:, :, 1] / 255
    rim = np.concatenate((gray[0], gray[-1], gray[:, 0], gray[:, -1]))
    return [gray.mean(), gray.std(), saturation.mean(), saturation.std(),
            np.abs(gray - np.median(rim)).mean(), np.abs(np.diff(gray, axis=0)).mean(),
            np.abs(np.diff(gray, axis=1)).mean()]


def examples(image, boxes, preview_boxes=(), preview_size=None):
    """Return original-pixel evidence and numeric features for training and inference."""
    height, width = image.shape[:2]
    readings = {}
    for origin, source in (("full", boxes), ("preview", preview_boxes if preview_size else ())):
        for box, stacked in _candidates(source):
            text = _display_text(box.text.strip()).strip(" ™®")
            if not _usable(text):
                continue
            if origin == "preview":
                box = replace(box, bbox=project(box.bbox, (width, height), preview_size))
            x, y, r, b = box.bbox
            if not (0 <= x < r <= width and 0 <= y < b <= height):
                continue
            group = readings.setdefault(_key(text), {})
            if origin not in group or box.confidence > group[origin][0].confidence:
                group[origin] = box, text, stacked
    if not readings:
        return
    nodes = [max(g.values(), key=lambda item: item[0].confidence) for g in readings.values()]
    heights = [box.bbox[3] - box.bbox[1] for box, _, _ in nodes]
    for group, (box, text, stacked), h in zip(readings.values(), nodes, heights):
        x, y, r, b = box.bbox
        w = r - x
        at_top = sum(other.bbox[1] < y for other, _, _ in nodes)
        features = [
            x / width, y / height, abs((x + r) / width - 1), w / width, h / height,
            h / max(heights), h == max(heights), min(w / h, 12), min(w, h) / max(w, h),
            at_top == 0, at_top / len(nodes), len(nodes), stacked, len(group) > 1,
            box.confidence, len(text), len(text.split()), text.isupper(), text.istitle(),
            any(c.isdigit() for c in text), any(c in box.text for c in "™®"),
            bool(CATEGORY.search(text)), bool(MODIFIER.match(text)), bool(TASTE.fullmatch(text)),
            bool(re.search(r"\bflavou?r(?:ed)?\b", text, re.I)),
            *_appearance(image[y:b, x:r]),
        ]
        source = "full" if "full" in group and group["full"][0] is box else "preview"
        yield text, box, source, np.asarray(features, dtype=np.float64)


@lru_cache(maxsize=1)
def weights():
    params = json.loads(MODEL.read_text())
    matrix = np.asarray(params["weights"], dtype=np.float64)
    if (params["version"] != VERSION or params["roles"] != list(IDENTITY_KEYS)
            or matrix.shape != (33, 3) or not np.isfinite(matrix).all()):
        raise ValueError("Incompatible visual model")
    return matrix


def rank(image, boxes, preview_boxes=(), preview_size=None):
    """Retain only the best few lines per role. Scores are ranks, not OCR confidence."""
    try:
        matrix = weights()
        choices = {k: [] for k in IDENTITY_KEYS}
        for text, box, source, features in examples(image, boxes, preview_boxes, preview_size):
            logits = matrix[0] + features @ matrix[1:]
            for key, score in zip(IDENTITY_KEYS, 1 / (1 + np.exp(-np.clip(logits, -40, 40)))):
                choices[key].append(dict(value=text, score=round(float(score), 4),
                                         source_text=box.original_text or box.text, ocr_source=source,
                                         bbox=box.bbox, ocr_confidence=round(box.confidence, 4)))
        return {k: sorted(rows, key=lambda r: -r["score"])[:3] for k, rows in choices.items()}
    except (cv2.error, ValueError, OSError, KeyError, TypeError, OverflowError):
        logging.getLogger(__name__).warning("Visual ranking unavailable, keeping OCR")
        return {}


def _support(photo, photos):
    """Only independent views can corroborate a reading already on this front."""
    result = {}
    codes = _codes(photo)
    if not photo.get("sha256"):
        return result
    anchors = {_key(f.get("value")) for k in IDENTITY_KEYS
               if (f := photo["fields"].get(k)) and f.get("confidence", 0) >= .55
               and not f.get("ocr_disputed")}
    for other in photos:
        if (other["image_id"] == photo["image_id"] or not other.get("sha256")
                or other["sha256"] == photo.get("sha256")
                or not _compatible(photo["fields"], other["fields"])):
            continue
        same_ean = bool(codes & _codes(other))
        lines = {_key(b.text) for b in other.get("boxes", ()) if b.confidence >= .8}
        # One barcode on a back panel alone cannot identify an unrelated front.
        for line in lines:
            if len(line) >= 4 and (same_ean or (anchors & lines) - {line}) and (
                    line not in result or same_ean):
                result[line] = {"image_id": other["image_id"], "same_ean": same_ean}
    return result


def _uncertain(field):
    return (field["confidence"] < .55 or field.get("ocr_disputed")
            or field.get("ocr_status") in REVIEW_STATUSES)


def refine(photo, photos):
    """Add review-only, photo-local proposals without mutating the original reading."""
    fields = photo["fields"]
    ranks = photo.get("line_roles")
    if (photo.get("view") != "front" or not ranks
            or len(set().union(*(_codes(p) for p in photos))) > 1):
        return fields
    support = _support(photo, photos)
    result = dict(fields)

    def score(line):
        link = support.get(_key(line["value"]))
        return line["score"] + (0 if not link else .18 if link["same_ean"] else .1)

    for role in ("brand", "flavour", "product_name"):
        current = result[role]
        if current.get("officer_verified") or not ranks.get(role):
            continue
        if current["detected"] and (role != "product_name" or not _uncertain(current)):
            continue
        choices = sorted(ranks[role], key=score, reverse=True)
        best = choices[0]
        value = best["value"]
        key = _key(value)
        if (score(best) < .38 or best["ocr_confidence"] < .78
                or (len(choices) > 1 and score(best) - score(choices[1]) < .08)
                or any(key == _key(result[k]["value"]) for k in ("brand", "flavour"))):
            continue
        name = result["product_name"]
        title = _key(name["value"])
        if role == "brand" and (not _logo_word(value) or len(key) < 3 or NUTRITION_CLAIM.fullmatch(key)):
            continue
        if role == "flavour":
            x, y, right, bottom = best["bbox"]
            if (CATEGORY.fullmatch(value) or key in title
                    or not TASTE.fullmatch(value) or right - x < bottom - y
                    or (len(value.split()) == 1 and (score(best) < .55 or _uncertain(name)))):
                continue
        if role == "product_name":
            # A high-scoring fragment does not justify dropping part of a
            # descriptive title, even when the two OCR passes disagree.
            if key == title or (key in title and CATEGORY.search(current["value"])):
                continue
            if current["detected"] and not (
                    key in title
                    or title == _key(result["brand"]["value"])
                    or (score(best) >= .58 and len(value.split()) >= 2)):
                continue
        elif key == title:
            # A prominent mark or flavour can have been mistaken for the title.
            # Never erase its original reading or let a reassignment pass screening.
            if name.get("officer_verified") or not _uncertain(name) or score(best) < .59:
                continue
            result["product_name"] = {**name, "ocr_disputed": True, "role_overlap": role}
        elif role == "brand" and title.startswith(key):
            # A partial heading is insufficient to relabel a strong title.
            suffix = title_after_logo(name["value"], value)
            if (not suffix or name.get("officer_verified") or not _uncertain(name)
                    or name.get("image_id") != photo["image_id"]):
                continue
            result["product_name"] = {**name, "value": suffix, "normalized_value": suffix,
                                      "prior": name, "ocr_disputed": True, "ocr_status": "visual_role",
                                      "model_version": VERSION, "role_score": best["score"]}
        box = OCRBox(value, best["ocr_confidence"], best["bbox"], photo["image_id"],
                     original_text=best["source_text"])
        proposal = {**make_field(value, box, .5), "ocr_status": "visual_role", "ocr_source": best["ocr_source"],
                    "role_score": best["score"], "model_version": VERSION, "prior": current}
        if key in support:
            proposal["corroboration"] = support[key]
        if current["detected"] or current.get("ocr_disputed"):
            proposal["ocr_disputed"] = True
        result[role] = proposal
    return result
