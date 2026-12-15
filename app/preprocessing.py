"""Reconcile the optional corrected pass without changing the original evidence."""
from dataclasses import replace
import math

import cv2
import numpy as np

from .declarations.extractor import extract_fields
from .preview import recognize_reduced
from .regions import reconcile

STEPS = {"perspective", "glare", "contrast", "orientation"}


def _transform(meta, reduced, original):
    if not isinstance(meta, dict):
        raise ValueError("Missing correction geometry")
    steps, angle, size = meta["steps"], float(meta["rotation_degrees"]), meta["size"]
    matrix = np.asarray(meta["inverse"], dtype=float)
    if (not isinstance(steps, list) or not set(steps) <= STEPS or not -180 <= angle <= 180
            or len(size) != 2 or any(type(v) is not int or not 1 <= v <= 4096 for v in size)
            or matrix.shape != (3, 3) or not np.isfinite(matrix).all()
            or np.max(np.abs(matrix)) > 1e6 or abs(np.linalg.det(matrix)) < 1e-10):
        raise ValueError("Invalid correction geometry")
    scale = np.diag([original[0] / reduced[0], original[1] / reduced[1], 1.])
    return {"steps": steps, "rotation_degrees": angle, "size": size,
            "to_original": (scale @ matrix).tolist(), "status": "applied" if steps else "unchanged"}


def capture_corrected(image, image_id):
    try:
        boxes, meta, size = recognize_reduced(image, image_id, correct=True)
        transform = _transform(meta, size, image.shape[1::-1])
        if not transform["steps"]:
            return {"preprocessing": transform}
        return {"preprocessing": transform, "corrected_boxes": boxes}
    except (RuntimeError, ValueError, OSError, TypeError, KeyError, OverflowError, cv2.error):
        return {"preprocessing": {"status": "unavailable"}}


def _original_box(box, transform, quality):
    """Project all corners. Rotation and perspective can swap either pair of extrema."""
    x, y, r, b = box
    if not (x < r and y < b):
        return None
    corners = np.array([[x, y, 1], [r, y, 1], [r, b, 1], [x, b, 1]], dtype=float)
    points = corners @ np.asarray(transform["to_original"]).T
    if not np.isfinite(points).all() or np.min(points[:, 2]) <= 1e-8:
        return None
    xy = points[:, :2] / points[:, 2:]
    left, top = np.maximum(0, xy.min(axis=0))
    right, bottom = np.minimum([quality["width"], quality["height"]], xy.max(axis=0))
    if right <= left or bottom <= top:
        return None
    return [math.floor(left), math.floor(top), math.ceil(right), math.ceil(bottom)]


def apply_corrected(fields, photo):
    """Extract in upright reading order, then map complete declarations back."""
    if "corrected_boxes" not in photo:
        return fields, {}
    transform = photo["preprocessing"]
    extracted = extract_fields([replace(box) for box in photo["corrected_boxes"]])
    selected, audit = dict(fields), {}
    for key, field in extracted.items():
        if key.startswith("_") or not field["detected"] or not field["bbox"]:
            continue
        rect = _original_box(field["bbox"], transform, photo["quality"])
        if not rect:
            continue
        candidate = dict(field, bbox=rect)
        current = fields[key]
        info = audit[key] = dict(candidate=candidate, prior=current if current["detected"] else None,
                                 selected=False, corrected_bbox=field["bbox"])
        prices = sorted(set(extracted["_mrp_values"])) if key == "mrp" else []
        sideways = 60 <= abs(transform["rotation_degrees"]) <= 120
        reconcile(selected, key, candidate, prices, info, "corrected", sideways=sideways)
    # Keep the photographed identity together if the corrected title differs.
    title = audit.get("product_name")
    if title and title["status"] == "disagree":
        for key in ("brand", "flavour"):
            if key in audit and not title["selected"]:
                audit[key]["selected"] = False
                selected[key] = fields[key]
    return selected, audit
