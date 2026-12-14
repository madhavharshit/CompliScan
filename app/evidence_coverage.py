from __future__ import annotations

def apply_coverage(fields: dict, image_results: list[dict]) -> dict:
    # Seeing declarations establishes field coverage; otherwise quality/text density is only weak evidence.
    quality = max((item["quality"].get("quality_score", 0) for item in image_results), default=0) / 100
    for key, field in fields.items():
        if key.startswith("_") or key == "readability": continue
        if field.get("detected"):
            field["coverage"] = round(min(.99, .65 + field.get("confidence", 0)*.35), 3)
        elif key == "product_name":
            field["coverage"] = round(quality*.45, 3)
        else:
            field["coverage"] = round(quality*.32, 3)
    return fields

def capture_recommendation(checks: list[dict], image_results: list[dict]) -> dict:
    unresolved = [c["id"] for c in checks if c["status"] == "NOT_ASSESSABLE"]
    if not unresolved:
        return {"capture_required": False, "inspection_ready": True, "reason": "Enough evidence has been captured for the current screening assessment.", "expected_fields": []}
    target = min(image_results, key=lambda r: r.get("quality", {}).get("quality_score", 0), default={})
    labels = [c["label"] for c in checks if c["id"] in unresolved]
    return {
        "capture_required": True, "inspection_ready": False,
        "target_image_id": target.get("image_id"), "target_bbox": None,
        "reason": "A clearer view is needed for " + ", ".join(labels) + ".",
        "expected_fields": unresolved,
        "capture_instruction": "Retake a sharp, glare-free close-up showing " + ", ".join(labels) + "."
    }
