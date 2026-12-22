"""Compare complete declarations from two resolutions of one photograph."""
from decimal import Decimal

from .declarations.extractor import extract_fields
from .declarations.identity import CATEGORY
from .identity_support import apply_wordmark
from .declarations.validation import invalid_reason, normalized_date, normalized_quantity

REVIEW_STATUSES = {"preview_only", "region_only", "corrected_only", "small_print_only", "disagree", "visual_role"}


def comparable(key, value):
    text = " ".join(str(value).casefold().split())
    if key == "mrp" and not invalid_reason(key, text):
        return Decimal(text.replace(",", ""))
    if key == "net_quantity":
        return normalized_quantity(text) or text
    if key == "date":
        return normalized_date(text) or text
    return text


def _choose(key, full, preview):
    if not full:
        return "preview", "preview_only"
    if not preview:
        return "full", "full_only"
    same = comparable(key, full["value"]) == comparable(key, preview["value"])
    status = "agree" if same else "disagree"
    valid = [not invalid_reason(key, f["value"]) for f in (full, preview)]
    if valid[0] != valid[1]:
        return ("full" if valid[0] else "preview"), status
    # The reduced pass can keep multi-line titles together. Prefer it on
    # close, credible title disagreements, without inflating confidence.
    delta = round(preview["confidence"] - full["confidence"], 3)
    if (key == "product_name" and not same and valid[1] and delta >= -.03
            and min(full["confidence"], preview["confidence"]) >= .55):
        return "preview", status
    return ("preview" if delta > 0 else "full"), status


def _identity_support(fields):
    """Break close title ties using evidence from that same resolution only."""
    title = fields["product_name"]
    text = title["value"]
    descriptive = len(text.split()) > 1 and CATEGORY.search(text) is not None
    return (title.get("semantic_confidence", 0) >= .95, descriptive,
            fields["brand"].get("confidence", 0) >= .55,
            fields["flavour"].get("confidence", 0) >= .8)


def project(box, original, reduced):
    return [min(original[i % 2], max(0, round(v * original[i % 2] / reduced[i % 2])))
            for i, v in enumerate(box)]


def select_fields(full, preview, original_size, preview_size):
    """Keep native candidate coordinates. Only selected overlays use original pixels."""
    selected = dict(full)
    comparisons = {}
    audit = {"status": "compared", "preview_size": list(preview_size), "fields": comparisons,
             "full_prices": sorted(set(full["_mrp_values"])),
             "preview_prices": sorted(set(preview["_mrp_values"]))}
    # Select the title before its optional identity components.
    keys = ["product_name", *(k for k in full if k != "product_name" and not k.startswith("_"))]
    for key in keys:
        pair = {source: fields[key] if fields[key]["detected"] else None
                for source, fields in (("full", full), ("preview", preview))}
        if not any(pair.values()):
            continue
        source, status = _choose(key, **pair)
        if key == "product_name" and status == "disagree":
            scores = [item["confidence"] for item in pair.values()]
            if min(scores) >= .55 and round(max(scores) - min(scores), 3) <= .03:
                support = _identity_support(full), _identity_support(preview)
                if support[0] != support[1]:
                    source = "full" if support[0] > support[1] else "preview"
        if key == "mrp" and audit["preview_prices"] and audit["preview_prices"] != audit["full_prices"]:
            if audit["full_prices"] or len(audit["preview_prices"]) > 1:
                status = "disagree"
        title = comparisons.get("product_name")
        if key in ("brand", "flavour") and title and title["status"] != "agree":
            source = title["source"] if pair[title["source"]] else None
        comparisons[key] = {**pair, "source": source, "status": status}
        if not source:
            selected[key] = (preview if title["source"] == "preview" else full)[key]
            continue
        field = dict(pair[source], ocr_source=source, ocr_status=status)
        if any(candidate and candidate.get("ocr_disputed") for candidate in pair.values()):
            field["ocr_disputed"] = True
        if source == "preview" and field["bbox"]:
            field["bbox"] = project(field["bbox"], original_size, preview_size)
        if key == "mrp":
            # Reassessment must only count prices from independent full photos.
            field["full_mrp"] = full[key]["value"]
        selected[key] = field
    return selected, audit


def readings(image):
    full = extract_fields(image["boxes"])
    if "preview_boxes" not in image:
        return apply_wordmark(full, image), None
    quality = image["quality"]
    fields, audit = select_fields(full, extract_fields(image["preview_boxes"]),
                                  (quality["width"], quality["height"]), image["preview_size"])
    return apply_wordmark(fields, image), audit
