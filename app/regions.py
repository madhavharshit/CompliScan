"""Targeted rereads of normalized original pixels, limited to one region per field."""
from dataclasses import replace
import re

import cv2

from .adaptive import comparable, project, readings
from .declarations.extractor import extract_fields
from .declarations.identity import CATEGORY, NOISE
from .declarations.normalizer import normalize_for_match
from .declarations.validation import invalid_reason
from .preview import recognize_reduced

CUES = {
    "mrp": re.compile(r"\b(?:MRP|maximum\s+retail\s+price)\b", re.I),
    "date": re.compile(r"\b(?:MFD|MFG|PKD|manufacturing date|packed on|packing date|date of (?:packing|manufacture))\b(?!\s*by)", re.I),
    "net_quantity": re.compile(r"\bnet\s*(?:wt|weight|qty|quantity|contents?)\b", re.I),
    "product_name": re.compile(r"\b(?:product name|name of (?:the )?product)\b", re.I),
}
EXPIRY = re.compile(r"\b(?:exp(?:iry|ires)?|best before|use by)\b", re.I)


def _anchor(key, boxes):
    matches = [b for b in boxes if CUES[key].search(normalize_for_match(b.text))]
    if key == "product_name" and not matches:
        matches = [b for b in boxes if CATEGORY.search(b.text) and not NOISE.search(b.text)]
    best = max(matches, key=lambda b: b.confidence * (b.bbox[3] - b.bbox[1]), default=None)
    return best.bbox if best else None


def _plans(photo, fields, use_context):
    """Include adjacent rows and space for a value to the right of a bare label."""
    width, height = photo["quality"]["width"], photo["quality"]["height"]
    size = (width, height)
    view = photo.get("view")
    regions = {}
    detections = photo.get("detector", {}).get("detections", {})
    for key in (*CUES, "manufacturer"):
        if len(regions) >= 4:
            break
        contextual = use_context and key in CUES
        if not contextual and key not in detections:
            continue
        field = fields[key]
        box = (field["bbox"] or _anchor(key, photo["boxes"])) if contextual else None
        if contextual and not box and photo.get("preview_boxes"):
            small = _anchor(key, photo["preview_boxes"])
            if small:
                box = project(small, size, photo["preview_size"])
        proposal = None
        if box:
            x, y, r, b = box
            if not (0 <= x < r <= width and 0 <= y < b <= height):
                continue
            h = max(12, b - y)
            if key == "product_name":
                # Retain neighbouring title lines even when both passes read a logo.
                pad = max(2*h, width // 8)
                rect = [x-pad, y-2*h, r+pad, b+2*h]
            else:
                rect = [x-2*h, y-h, r+max(8*h, width//5), b+2*h]
        elif key in detections and not field["detected"]:
            # A proposal can locate missing text, never supply a declaration.
            proposal = detections[key]
            x, y, r, b = proposal["bbox"]
            dx, dy = max(16, (r-x)//4), max(16, (b-y)//2)
            rect = [x-dx, y-dy, r+dx, b+dy]
        elif not contextual:
            continue
        elif key == "product_name" and view == "front":
            rect = [0, 0, width, height * 3 // 4]
        elif key != "product_name" and view in ("back", "bottom"):
            # One shared pass for an unreadable declaration panel.
            rect = [0, height // 3, width, height]
        else:
            continue
        rect = [max(0, rect[0]), max(0, rect[1]), min(width, rect[2]), min(height, rect[3])]
        if rect != [0, 0, width, height]:
            regions[key] = {"bbox": rect}
            if proposal:
                regions[key]["proposal"] = proposal
    return regions


def plan_regions(photo, fields):
    return {key: plan["bbox"] for key, plan in _plans(photo, fields, True).items()}


def capture_regions(image, photo, fields, *, use_context=True):
    """Return crop geometry and raw, crop-local OCR. Never store derived photos."""
    plans, raw, cache = {}, {}, {}
    unavailable = False
    for key, plan in _plans(photo, fields, use_context).items():
        rect = plan["bbox"]
        x, y, r, b = rect
        ref = tuple(rect)
        if ref not in cache and not unavailable:
            crop = image[y:b, x:r]
            scale = min(3, 1280 / max(crop.shape[:2]))
            try:
                if scale > 1:
                    crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
                cache[ref] = recognize_reduced(crop, photo["image_id"])
            except RuntimeError:
                # A busy or unreachable service should cost at most one failed call.
                unavailable = True
            except (ValueError, OSError, cv2.error):
                cache[ref] = None
        result = cache.get(ref)
        if result is None:
            plans[key] = dict(plan, status="unavailable")
            continue
        boxes, size = result
        plans[key] = dict(plan, size=list(size))
        raw[key] = boxes
    return plans, raw


def _candidate(key, boxes, plan):
    # Preserve raw text while accepting common labels specific to this crop.
    working = []
    for box in boxes:
        text = box.text
        if key == "date":
            text = re.sub(r"\b(?:(?:MFD|MFG|PKD)\.?(?:\s*date)?|date of manufacture)(?=\s|:|\d|$)",
                          "MFD ", text, flags=re.I)
        elif key == "net_quantity":
            text = re.sub(r"\b(wt|qty)\.", r"\1 ", text, flags=re.I)
        working.append(replace(box, text=text, original_text=box.original_text or box.text))
    extracted = extract_fields(working)
    field = extracted[key]
    if not field["detected"] or not field["bbox"]:
        return None, []
    x, y, r, b = plan["bbox"]
    local = project(field["bbox"], (r-x, b-y), plan["size"])
    if local[2] <= local[0] or local[3] <= local[1]:
        return None, []
    field["bbox"] = [v + origin for v, origin in zip(local, (x, y, x, y))]
    prices = sorted(set(extracted["_mrp_values"])) if key == "mrp" else []
    return field, prices


def reconcile(selected, key, candidate, prices, info, source, *, sideways=False):
    """Compare a whole declaration without treating a derivative as a new photo."""
    current = selected[key]
    if not candidate:
        info["status"] = "not_detected"
        return
    if prices:
        info["prices"] = prices
    if (candidate["confidence"] < .55 or invalid_reason(key, candidate["value"])
            or (key == "date" and EXPIRY.search(candidate["source_text"] or ""))):
        info["status"] = "weak"
        return
    same = comparable(key, candidate["value"]) == comparable(key, current["value"])
    multiple = len(prices) > 1
    if multiple or (current["detected"] and not same):
        status = "disagree"
    elif current["detected"]:
        status = "agree"
    else:
        status = source + "_only"
    info["status"] = status
    # Never replace an equally reliable full reading with a truncated reading.
    choose = not multiple and (bool(invalid_reason(key, current["value"]))
                               or candidate["confidence"] > current["confidence"])
    if sideways and same and not multiple and candidate["confidence"] >= .8 and current["bbox"]:
        # Horizontal row grouping can merge several vertical lines into one
        # panel-sized box. A matching upright line gives a tighter spotlight.
        def area(rect):
            return (rect[2] - rect[0]) * (rect[3] - rect[1])

        if 2 * area(candidate["bbox"]) < area(current["bbox"]):
            choose = True
    if sideways and key == "manufacturer" and current["detected"] and candidate["confidence"] >= .8:
        # A vertical panel may have been concatenated onto the company line.
        mixed = sum(bool(cue.search(current["value"])) for cue in CUES.values())
        if mixed >= 2 and not any(cue.search(candidate["value"]) for cue in CUES.values()):
            choose = True
    if key == "product_name" and current["detected"] and not same:
        prior = comparable(key, current["value"])
        title = comparable(key, candidate["value"])
        extension = f" {prior} " in f" {title} " and CATEGORY.search(title)
        choose = current["confidence"] < .55 or (bool(extension)
                                                 and candidate["confidence"] >= current["confidence"])
    if choose:
        info["selected"] = True
        selected[key] = dict(candidate, ocr_source=source, ocr_status=current.get("ocr_status", status))
        if key == "mrp":
            selected[key]["full_mrp"] = current.get("full_mrp", current["value"])
    if status == "disagree":
        selected[key] = dict(selected[key], ocr_status="disagree")


def apply_regions(fields, photo):
    """Reconcile independent fields without joining fragments or adding price stickers."""
    selected, audit = dict(fields), {}
    for key, plan in photo.get("regions", {}).items():
        current = fields[key]
        info = audit[key] = dict(bbox=plan["bbox"], prior=current if current["detected"] else None,
                                 selected=False)
        if "proposal" in plan:
            info["proposal"] = plan["proposal"]
        boxes = photo.get("region_boxes", {}).get(key)
        if boxes is None:
            info["status"] = "unavailable"
            continue
        candidate, prices = _candidate(key, boxes, plan)
        info.update(size=plan["size"], candidate=candidate)
        reconcile(selected, key, candidate, prices, info, "region")
    return selected, audit


def photo_readings(photo):
    fields, comparison = readings(photo)
    selected, regions = apply_regions(fields, photo)
    return selected, comparison, regions
