"""Locate date panels and reread faint ink without modifying source photographs."""

import cv2
import numpy as np

from .adaptive import project
from .declarations.date_roles import classify, headings, tokens
from .declarations.extractor import make_field
from .declarations.validation import normalized_date
from .preprocessing import _original_box
from .preview import recognize_reduced
from .tiles import _usable


def _passes(photo):
    q = photo["quality"]
    full = (q["width"], q["height"])
    rect = [0, 0, *full]
    yield "full", photo["boxes"], dict(bbox=rect, size=full)
    if "preview_boxes" in photo:
        yield "preview", photo["preview_boxes"], dict(bbox=rect, size=photo["preview_size"])
    if "corrected_boxes" in photo:
        yield "corrected", photo["corrected_boxes"], photo["preprocessing"]
    for kind in ("tile", "ink"):
        for name, boxes in photo.get(kind + "_boxes", {}).items():
            plans = photo["ink_regions" if kind == "ink" else "tiles"]
            yield kind + "-" + name, boxes, plans[name]


def _map(box, plan, quality):
    if "to_original" in plan:
        return _original_box(box, plan, quality)
    x, y, r, b = plan["bbox"]
    w, h = r-x, b-y
    turn = plan.get("turn", 0)
    a, c, u, v = project(box, (h, w) if turn else (w, h), plan["size"])
    if turn == 90:
        a, c, u, v = c, h-u, v, h-a
    elif turn == -90:
        a, c, u, v = w-v, a, w-c, u
    if a < u and c < v:
        return [x+a, y+c, x+u, y+v]


def _valid(photo, boxes, plan):
    size = plan["size"]
    whole = (photo["quality"]["width"], photo["quality"]["height"])
    return [box for box in boxes if _usable(box, photo["image_id"], size,
                                           plan.get("bbox", [0, 0, *whole]), whole)]


def _panel(photo):
    """Rank compact groups of headings and date-like text in original coordinates."""
    q = photo["quality"]
    width, height = q["width"], q["height"]
    proposals = []
    for name, boxes, plan in _passes(photo):
        cues = []
        for box in _valid(photo, boxes, plan):
            if box.confidence < .55:
                continue
            roles = {m.lastgroup for m in headings(box.text)}
            if not roles and not any(tokens(box.text)):
                continue
            rect = _map(box.bbox, plan, q)
            if rect:
                cues.append((rect, roles))
        for (x, y, r, b), roles in cues:
            size = max(12, min(r-x, b-y))
            sideways = b-y > 1.4*(r-x)
            dx, dy = (6*size, 12*size) if sideways else (12*size, 6*size)
            pad = 3*size if roles and not sideways else dx
            region = [max(0, x-pad), max(0, y-dy), min(width, r+dx), min(height, b+dy)]
            left, top, right, bottom = region
            nearby = [tags for (l, t, s, u), tags in cues
                      if left <= (l+s)/2 <= right and top <= (t+u)/2 <= bottom]
            score = (len(set().union(*nearby)), min(4, len(nearby)), bool(roles), box_area(region))
            proposals.append((score, region, sideways, name))
    if proposals:
        _, rect, vertical, name = max(proposals, key=lambda item: item[0])
        return rect, vertical, name


def box_area(rect):
    return (rect[2]-rect[0]) * (rect[3]-rect[1])


def _enhance(crop):
    """Subtract slowly varying illumination and amplify thin dark strokes."""
    scale = min(3, 1280 / max(crop.shape[:2]))
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, None, fx=scale, fy=scale,
                      interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, np.ones((19, 19), np.uint8))
    flat = cv2.divide(gray, np.maximum(background, 1), scale=255)
    low = np.percentile(flat, 2)
    gain = min(4., 210 / max(1., 255-low))
    return cv2.cvtColor(255 - cv2.convertScaleAbs(255-flat, alpha=gain), cv2.COLOR_GRAY2BGR)


def capture_ink(image, photo):
    plans, raw = {}, {}
    proposal = _panel(photo)
    if proposal and all("size" in p for p in photo.get("tiles", {}).values()):
        rect, vertical, source = proposal
        x, y, r, b = rect
        crop = image[y:b, x:r]
        for turn in ((90, -90) if vertical else (0,)):
            key = str(len(plans))
            plan = plans[key] = dict(bbox=rect, turn=turn, anchor=source)
            try:
                upright = np.rot90(crop, -turn // 90) if turn else crop
                boxes, size = recognize_reduced(_enhance(upright), photo["image_id"])
                plan["size"] = list(size)
                raw[key] = boxes
            except (RuntimeError, ValueError, OSError, cv2.error):
                plan["status"] = "unavailable"
                break
    return dict(ink_regions=plans, ink_boxes=raw)


def apply_ink(fields, photo):
    if "ink_regions" not in photo:
        return fields, {}
    grouped = {"date": {}, "expiry": {}}
    for name, boxes, plan in _passes(photo):
        for role, candidate in classify(_valid(photo, boxes, plan)):
            rect = _map(candidate["bbox"], plan, photo["quality"])
            if not rect:
                continue
            value = normalized_date(candidate["value"])
            prev = grouped[role].get(value)
            if not prev or candidate["confidence"] > prev["confidence"]:
                grouped[role][value] = dict(candidate, bbox=rect, reading=name)
    audit = {role: list(values.values()) for role, values in grouped.items()}
    current = fields["date"]
    earlier = normalized_date(current.get("value") or "")
    audit.update(prior=current if current["detected"] else None, selected=False)
    if current.get("officer_verified"):
        audit["status"] = "verified"
        return fields, audit
    made, expires = grouped["date"], grouped["expiry"]
    conflict = len(made) > 1 or len(expires) > 1 or (made and expires and min(made) >= min(expires))
    if earlier in expires and (conflict or not made):
        audit["status"] = "expiry_conflict"
        return dict(fields, date=dict(make_field(None, None), ocr_disputed=True)), audit
    if conflict or (earlier and made and earlier not in made and earlier not in expires):
        audit["status"] = "ambiguous"
        return dict(fields, date=dict(current, ocr_disputed=True)), audit
    if made and (not current["detected"] or earlier in expires):
        reading = next(iter(made.values()))
        audit.update(selected=True, status="review")
        return dict(fields, date=dict(reading, ocr_source="ink", ocr_status="small_print_only")), audit
    audit["status"] = "classified" if made or expires else "unresolved"
    return fields, audit
