"""Resolve photographic identity without mixing titles or using catalogue values."""
from collections import Counter
from copy import deepcopy

from .barcodes import valid_ean13
from .declarations.identity import IDENTITY_KEYS, identity_rank, recognize_identity, title_after_logo
from .declarations.spatial import make_field


def _key(text):
    return "".join(c for c in (text or "").casefold() if c.isalnum())


def _covers(rect, box):
    if not box:
        return False
    x, y, right, bottom = box
    overlap = max(0, min(rect[2], right) - max(rect[0], x)) * max(0, min(rect[3], bottom) - max(rect[1], y))
    return overlap > .45 * (right - x) * (bottom - y)


def apply_wordmark(fields, photo):
    """Keep the original OCR candidate, even when the logo was read as the title."""
    logo = photo.get("wordmark")
    brand = fields["brand"]
    if not logo or brand.get("officer_verified") or brand.get("semantic_confidence", 0) >= .88:
        return fields
    fields = dict(fields)
    name = logo["brand"]
    title = fields["product_name"]
    rect = logo["bbox"]
    editable = not title.get("officer_verified") and title.get("semantic_confidence", 0) < .9
    # A single OCR rectangle can span both the mark and the product line.
    # Strip only a complete, spatially confirmed prefix. Retain the actual
    # OCR rectangle and text, including the brand, for officer review.
    suffix = None
    if editable and title.get("bbox") and _covers(title["bbox"], rect):
        suffix = title_after_logo(title.get("value"), name)
    if suffix:
        fields["product_name"] = {**title, "value": suffix, "normalized_value": suffix,
                                  "ocr_status": "disagree", "ocr_disputed": True, "prior": title}
    elif editable and (_key(title["value"]) == _key(name) or _covers(rect, title.get("bbox"))):
        remaining = [b for b in photo["boxes"] if not _covers(rect, b.bbox)
                     and _key(b.text) != _key(name)]
        other = recognize_identity(remaining).get("product_name")
        if other and other.weight >= .68 and _key(other.value) != _key(name):
            fields["product_name"] = {**make_field(other.value, other.box, other.weight),
                                      "ocr_status": "disagree", "ocr_disputed": True, "prior": title}
        else:
            fields["product_name"] = {**title, "ocr_disputed": True}
    if _key(brand["value"]) == _key(name):
        fields["brand"] = {**brand, "wordmark_bbox": rect}
    else:
        # No OCR text or confidence is attributed to a purely visual reading.
        fields["brand"] = {**make_field(name, None), "bbox": rect, "image_id": photo["image_id"],
                           "ocr_status": "visual", "prior": brand}
    return fields


def _codes(photo):
    return {c for c in photo.get("barcodes", {}).get("ean13", []) if valid_ean13(c)}


def _reliable(field):
    return (field.get("detected") and not field.get("ocr_disputed") and
            field.get("ocr_status") in {None, "agree", "full_only", "visual"} and
            (field.get("confidence", 0) >= .55 or field.get("ocr_status") == "visual"))


def _compatible(first, other):
    for key in ("brand", "flavour"):
        a, b = first.get(key) or {}, other.get(key) or {}
        if _reliable(a) and _reliable(b) and _key(a["value"]) != _key(b["value"]):
            return False
    return True


def supplement(fields, photos):
    """Attach complete missing optional fields only to an independently linked title."""
    title = fields["product_name"]
    if not _reliable(title) or title.get("officer_verified") or len(photos) < 2:
        return
    if len(set().union(*(_codes(p) for p in photos))) > 1:
        return
    anchor = next((p for p in photos if p.get("image_id") == title.get("image_id")), None)
    if not anchor:
        return
    candidates = []
    for photo in photos:
        other = photo.get("fields") or {}
        if not other or photo is anchor or photo.get("image_id") == anchor.get("image_id"):
            continue
        if photo.get("sha256") and photo["sha256"] == anchor.get("sha256"):
            continue
        second = other.get("product_name") or {}
        matching = (_key(second.get("value")) == _key(title["value"]) and
                    _reliable(title) and _reliable(second))
        same_code = _codes(photo) & _codes(anchor)
        if not matching and not (same_code and not second.get("detected")):
            continue
        if not _compatible(fields, other) or any(not _compatible(prev, other) for prev in candidates):
            return
        candidates.append(other)
    for key in ("brand", "flavour"):
        existing = fields.get(key) or {}
        if existing.get("detected") or existing.get("officer_verified"):
            continue
        choices = [other[key] for other in candidates if _reliable(other.get(key) or {})]
        if len({_key(c["value"]) for c in choices}) == 1:
            best = max(choices, key=lambda c: c["confidence"])
            fields[key] = {**deepcopy(best), "linked_to": title["image_id"]}


def choose_identity(photos):
    """Repeated independent readings break ties between credible titles."""
    counts = Counter()
    seen = set()
    for p in photos:
        fields = p["fields"]
        title = fields["product_name"]
        source = p.get("sha256") or p.get("image_id")
        if source and source not in seen and _reliable(title):
            counts[_key(title["value"])] += 1
            seen.add(source)

    def rank(photo):
        fields = photo["fields"]
        score = identity_rank(fields, photo.get("view"))
        title = fields["product_name"]
        repeated = _reliable(title) and counts[_key(title["value"])] > 1
        return (*score[:4], repeated, *score[4:])

    winner = max(photos, key=rank)["fields"]
    selected = {key: winner[key] for key in IDENTITY_KEYS}
    supplement(selected, photos)
    return selected
