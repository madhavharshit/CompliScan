from __future__ import annotations

import json
import re
from copy import deepcopy
from pathlib import Path

from .adaptive import REVIEW_STATUSES, comparable
from .regions import photo_readings
from .tiles import apply_tiles
from .ink import apply_ink
from .preprocessing import apply_corrected
from .declarations.extractor import extract_fields
from .declarations.identity import IDENTITY_KEYS, identity_rank
from .identity_support import choose_identity, supplement
from .visual_identity import refine
from .declarations.validation import invalid_reason, normalized_quantity
from .evidence_coverage import apply_coverage, capture_recommendation


def load_rules(path: Path) -> dict:
    return json.loads(path.read_text())


def readability_score(quality_by_image: list[dict]) -> float:
    if not quality_by_image:
        return 0.0
    vals = [0.45*q["sharpness_score"] + 0.35*q["contrast_score"] + 0.20*q["glare_score"] for q in quality_by_image]
    return round(sum(vals) / len(vals), 1)


def _check_quantities(field, readings):
    if field.get("officer_verified"):
        return
    quantities = {}
    for reading in readings:
        if reading.get("confidence", 0) < .55:
            continue
        for value in reading.get("alternatives") or [reading.get("value")]:
            normalized = normalized_quantity(value or "")
            if normalized:
                quantities.setdefault(normalized, value)
    if len(quantities) > 1:
        field["alternatives"] = list(quantities.values())


DERIVED_ONLY = {"region_only", "corrected_only", "small_print_only"}


def _region_conflict(key, first, second):
    """A derived number from another photo warrants review, never an extra sticker."""
    return (key in {"mrp", "date"} and first and second
            and any(f.get("ocr_status") in DERIVED_ONLY for f in (first, second))
            and all(f.get("detected") and not invalid_reason(key, f["value"]) for f in (first, second))
            and comparable(key, first["value"]) != comparable(key, second["value"]))


def _collect_declarations(image_results: list[dict]) -> tuple[dict, list[float]]:
    """Join nearby text within one photo only, then compare complete fields."""
    if not image_results:
        return extract_fields([]), []

    fields = {}
    mrp_values = []
    quantities = []
    disputed = set()
    photos = []
    for image in image_results:
        # Display fields can include optional semantic hints. Keep verdicts
        # deterministic and leave those fields untouched when adding coverage.
        extracted, _, regions = photo_readings(image)
        extracted, corrected = apply_corrected(extracted, image)
        extracted, _ = apply_tiles(extracted, image)
        extracted, _ = apply_ink(extracted, image)
        if corrected.get("net_quantity", {}).get("prior"):
            quantities.append(corrected["net_quantity"]["prior"])
        disputed.update(key for key, field in extracted.items()
                        if not key.startswith("_") and (field.get("ocr_disputed")
                                                        or field.get("ocr_status") == "disagree"))
        if regions.get("net_quantity", {}).get("prior"):
            quantities.append(regions["net_quantity"]["prior"])
        mrp_values.extend(extracted["_mrp_values"])
        quantities.append(extracted["net_quantity"])
        photos.append({**image, "fields": extracted})
        for key, candidate in extracted.items():
            if key.startswith("_") or key in IDENTITY_KEYS:
                continue
            current = fields.get(key)
            if _region_conflict(key, current, candidate):
                disputed.add(key)
            if current and any(f.get("ocr_status") in DERIVED_ONLY for f in (current, candidate)):
                if _rank(key, candidate) > _rank(key, current):
                    fields[key] = candidate
                continue
            # Keep the first photo on ties, including its box and source text.
            if current is None or (candidate["detected"], candidate["confidence"]) > (
                current["detected"], current["confidence"]
            ):
                fields[key] = candidate
    resolved = [{**p, "fields": refine(p, photos)} for p in photos]
    fields.update(choose_identity(resolved))
    _check_quantities(fields["net_quantity"], quantities)
    # A different winning photo must not conceal a disagreement elsewhere.
    for key in disputed:
        fields[key]["ocr_disputed"] = True
    return fields, mrp_values


def evaluate(image_results: list[dict], rules: dict) -> dict:
    fields, mrp_values = _collect_declarations(image_results)
    fields = apply_coverage(fields, image_results)
    readability = readability_score([x["quality"] for x in image_results])
    fields["readability"] = {"value": readability, "detected": True, "confidence": round(readability/100.0, 3), "bbox": None}

    conflicts = _price_conflicts(mrp_values)
    importer = any(re.search(r"\bimport(?:ed\s+by|er)\b", b.text, re.I)
                   for image in image_results for source in ("boxes", "preview_boxes", "corrected_boxes")
                   for b in image.get(source, []))
    return _screen(fields, image_results, rules, conflicts, importer)


def _price_conflicts(mrp_values):
    prices = sorted({round(v, 2) for v in mrp_values})
    conflicts = []
    if len(prices) > 1:
        conflicts.append({"type": "MRP_CONFLICT", "values": prices, "severity": "HIGH",
                          "message": "Different MRP values detected. Review the original photographs."})
    return conflicts


def _rank(key, field):
    return (bool(field.get("detected")), not invalid_reason(key, field.get("value")),
            field.get("confidence", 0) >= .55, field.get("ocr_status") not in REVIEW_STATUSES,
            field.get("confidence", 0))


def _photo_identity_rank(fields, images):
    source = next((fields[key]["image_id"] for key in ("product_name", "brand", "flavour")
                   if (fields.get(key) or {}).get("image_id")), None)
    view = next((im.get("view") for im in images if im.get("image_id") == source), None)
    return identity_rank(fields, view)


def reassess(previous, images, additions, rules, target):
    """Merge only complete declarations. Old photos need no replay or external OCR."""
    fresh = evaluate(additions, rules)
    fields = deepcopy(previous["fields"])
    prices = {p for report in (previous, fresh) for conflict in report["conflicts"]
              if conflict["type"] == "MRP_CONFLICT" for p in conflict["values"]}
    for report in [previous, fresh, *images, *additions]:
        mrp = (report.get("fields") or {}).get("mrp") or {}
        printed = mrp.get("full_mrp", mrp.get("ai_value", mrp.get("value")))
        if printed is not None and not invalid_reason("mrp", printed):
            prices.add(float(str(printed).replace(",", "")))

    for key, candidate in fresh["fields"].items():
        if key in ("readability", "brand", "flavour") or not candidate.get("detected"):
            continue
        current = fields[key]
        if current.get("officer_verified"):
            continue
        # A separate upload batch (often the date stamp) must respect the same
        # front-panel preference as photos received together.
        if (key == "product_name" and key != target
                and (not current["detected"] or not invalid_reason(key, current["value"]))
                and _photo_identity_rank(fields, images) > _photo_identity_rank(fresh["fields"], additions)):
            continue
        # Keep unrelated reliable fields stable. A close-up can break a tie
        # for the requested declaration, without replacing stronger evidence.
        if (not current["detected"] or invalid_reason(key, current["value"])
                or current["confidence"] < .55 or current.get("ocr_status") in REVIEW_STATUSES or key == target):
            new_rank, old_rank = _rank(key, candidate), _rank(key, current)
            if new_rank > old_rank or (key == target and new_rank == old_rank):
                fields[key] = candidate
                if key == "product_name":
                    for extra in ("brand", "flavour"):
                        if not (fields.get(extra) or {}).get("officer_verified"):
                            fields[extra] = fresh["fields"][extra]

    combined = images + additions
    supplement(fields, combined)
    for key in ("date", "mrp"):
        if _region_conflict(key, previous["fields"].get(key), fresh["fields"].get(key)):
            fields[key]["ocr_disputed"] = True
    for report in (previous, fresh):
        for key, field in report["fields"].items():
            if field.get("ocr_disputed") and key in fields:
                fields[key]["ocr_disputed"] = True
    # Conflicting quantities need a human check, never an automatic violation.
    _check_quantities(fields["net_quantity"], [
        previous["fields"]["net_quantity"], fresh["fields"]["net_quantity"],
        *((im.get("fields") or {}).get("net_quantity") or {} for im in images),
    ])

    score = readability_score([im["quality"] for im in combined])
    fields["readability"].update(value=score, confidence=round(score / 100, 3))
    return _screen(apply_coverage(fields, combined), combined, rules, _price_conflicts(prices),
                   previous.get("import_evidence", False) or fresh["import_evidence"])


def _screen(fields, images, rules, conflicts, importer):
    manufacturer = fields.get("manufacturer", {}).get("value") or ""
    importer = importer or bool(re.search(r"\bimport(?:ed\s+by|er)\b", manufacturer, re.I))
    weak_photo = any(
        (image.get("quality", {}).get("readability") or {}).get(flag)
        for image in images for flag in ("blurry", "tiny_text")
    )
    checks = []
    for rule in rules["checks"]:
        if rule.get("when") == "import_evidence" and not importer:
            continue
        key = rule["id"]
        field = fields.get(key) or {"detected": False, "value": None, "confidence": 0}
        if key == "readability":
            score = field.get("value") or 0
            status = "NOT_ASSESSABLE" if weak_photo or score < 65 else "PASS"
            reason = (f"Photo readability score {score}/100. " +
                      ("Retake the small print in focus." if status != "PASS" else "Image quality sufficient for screening."))
        elif not field.get("detected") and field.get("ocr_disputed"):
            status, reason = "REVIEW", "OCR readings differ. Verify the value against the original photo."
        elif not field.get("detected"):
            status, reason = "NOT_ASSESSABLE", "Capture the declaration clearly before assessing it."
        elif (problem := invalid_reason(key, field.get("value"))):
            status, reason = "REVIEW", problem
        elif field.get("officer_verified"):
            status, reason = "PASS", "Officer confirmed the value and it passed the screening checks."
        elif field.get("alternatives"):
            status, reason = "REVIEW", "Different quantities found. Check the printed total and unit."
        elif field.get("ocr_status") == "visual_role" or field.get("role_overlap"):
            status, reason = "REVIEW", "Check the suggested product name against the printed label."
        elif field.get("ocr_disputed") or field.get("ocr_status") == "disagree":
            status, reason = "REVIEW", "OCR readings differ. Verify the value against the original photo."
        elif field.get("ocr_status") == "preview_only":
            status, reason = "REVIEW", "Only preview OCR found this value. Verify it on the original photo."
        elif field.get("ocr_status") == "region_only":
            status, reason = "REVIEW", "Only region OCR found this value. Verify it on the original photo."
        elif field.get("ocr_status") == "small_print_only":
            status, reason = "REVIEW", "Check the small print against the original photo."
        elif field.get("ocr_status") == "corrected_only":
            status, reason = "REVIEW", "Only the corrected copy showed this value. Verify it on the original photo."
        elif field.get("confidence", 0) < .55:
            status, reason = "REVIEW", "Low confidence. Officer verification required."
        else:
            status, reason = "PASS", "Declaration detected and passed the available screening checks."
        checks.append({"id": key, "label": rule["label"], "status": status, "reason": reason, "field": field})

    summary = {status.lower(): sum(c["status"] == status for c in checks)
               for status in ("PASS", "FAIL", "REVIEW", "NOT_ASSESSABLE")}
    summary["passed"] = summary.pop("pass")
    summary["failed"] = summary.pop("fail") + len(conflicts)
    summary["total_checks"] = len(checks) + len(conflicts)
    overall = ("NON-COMPLIANT" if summary["failed"] else
               "REVIEW" if summary["review"] or summary["not_assessable"] else "COMPLIANT")
    recommendation = capture_recommendation(checks, images, conflicts)
    return {
        "rule_set_id": rules["rule_set_id"], "import_evidence": importer,
        "overall_status": overall, "summary": summary, "checks": checks,
        "conflicts": conflicts, "fields": {k: v for k, v in fields.items() if not k.startswith("_")},
        "capture_recommendation": recommendation, "inspection_ready": recommendation["inspection_ready"],
    }


def correct_declaration(result, rules, key, value, user_id, timestamp):
    """Return a new assessment and audit event without modifying original evidence."""
    previous = result["compliance"]
    if previous.get("rule_set_id") != rules["rule_set_id"]:
        raise ValueError("This inspection uses a different screening version. Rescan before editing.")
    editable = {c["id"] for c in previous["checks"] if c["id"] != "readability"}
    if key not in editable or key not in previous["fields"]:
        raise ValueError("Select an active declaration field.")
    if not isinstance(value, str) or len(value) > 500:
        raise ValueError("Provide a text value of up to 500 characters.")
    value = value.strip()
    if key == "mrp":
        value = re.sub(r"^(?:₹|Rs\.?|INR)\s*", "", value, flags=re.I)
    problem = invalid_reason(key, value)
    if problem:
        raise ValueError(problem)
    if key == "mrp":
        value = value.replace(",", "")
    fields = deepcopy(previous["fields"])
    field = fields[key]
    old = field.get("value")
    field.setdefault("ai_value", old)
    field.update(value=value, normalized_value=float(value) if key == "mrp" else value,
                 officer_value=value, officer_verified=True, officer_id=user_id,
                 verified_at=timestamp, detected=True, coverage=1.0)
    # A typed price cannot silently dispose of conflicting photographs.
    current = _screen(fields, result.get("images", []), rules, previous["conflicts"],
                      previous.get("import_evidence", False))
    event = {"field": key, "before": old, "after": value, "by": user_id, "at": timestamp,
             "previous_status": previous["overall_status"], "status": current["overall_status"],
             "rule_set_id": current["rule_set_id"]}
    return current, event
