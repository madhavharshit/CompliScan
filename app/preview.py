"""Bounded reduced-image OCR for temporary hints and submitted photos."""
from dataclasses import replace
from io import BytesIO
import re
from threading import BoundedSemaphore

import cv2
import numpy as np
from fastapi import HTTPException
from PIL import Image

from .config import CLOUD_APP
from .declarations.extractor import extract_fields
from .declarations.validation import invalid_reason, normalized_quantity
from .finetuneocr import recognize_corrected, recognize_preview

MAX_BYTES = 1024 * 1024
_slots = BoundedSemaphore(2)


def reduced_copy(image):
    photo = Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    side = 896 if CLOUD_APP else 1280
    photo.thumbnail((side, side), Image.Resampling.BILINEAR)
    return photo


def recognize_reduced(image, image_id, *, correct=False):
    """Bind a fresh preview to the decoded upload, never to client-supplied text."""
    if not _slots.acquire(blocking=False):
        raise RuntimeError("Preview busy")
    try:
        photo = reduced_copy(image)
        if min(photo.size) < 32:
            raise ValueError("Preview too small")
        pixels = cv2.cvtColor(np.asarray(photo), cv2.COLOR_RGB2BGR)
        ok, jpeg = cv2.imencode(".jpg", pixels, [cv2.IMWRITE_JPEG_QUALITY, 88])
        if not ok or jpeg.nbytes > MAX_BYTES:
            raise ValueError("Preview exceeds the encoding limit")
        if correct:
            boxes, transform = recognize_corrected(bytes(jpeg), image_id)
            return boxes, transform, photo.size
        boxes = recognize_preview(bytes(jpeg))
        return [replace(box, image_id=image_id) for box in boxes], photo.size
    finally:
        _slots.release()


def preview_declarations(stream):
    data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Preview too large")
    try:
        with Image.open(BytesIO(data), formats=["JPEG"]) as photo:
            if min(photo.size) < 32 or max(photo.size) > 1280:
                raise ValueError()
            photo.load()
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Invalid preview JPEG") from exc

    if not _slots.acquire(blocking=False):
        raise HTTPException(429, "Preview busy")
    try:
        boxes = recognize_preview(data)
    except RuntimeError as exc:
        raise HTTPException(503, "Preview unavailable") from exc
    finally:
        _slots.release()

    return hints_from_boxes(boxes)


def hints_from_boxes(boxes):
    fields = extract_fields(boxes)
    prices = sorted(set(fields["_mrp_values"]))
    hints = {}
    for key, field in fields.items():
        if key.startswith("_") or not field["detected"]:
            continue
        value = field["value"]
        reliable = field["confidence"] >= .55 and not field.get("ocr_disputed") and not invalid_reason(key, value)
        hint = {"value": str(value)[:180], "reliable": reliable}
        if key == "net_quantity":
            amount = normalized_quantity(value)
            if amount:
                hint["unit_key"] = f"{amount[0]}-{amount[1].normalize()}"
        if key == "mrp" and len(prices) > 1:
            hint.update(reliable=False, value=" / ".join(map(str, prices)))
        hints[key] = hint
    imported = any(re.search(r"\bimport(?:ed\s+by|er)\b", b.text, re.I) for b in boxes)
    return {"fields": hints, "import_evidence": imported, "prices": prices}
