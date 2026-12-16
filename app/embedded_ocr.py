"""One private, bounded RapidOCR engine for the single-worker Render app."""
from threading import Lock

import cv2
import numpy as np

from finetuneocr.project.backend.app.ocr.rapid_ocr import get_rapid_engine
from finetuneocr.project.backend.app.preprocessing.corrections import prepare

from .ocr import OCRBox

_engine = get_rapid_engine()
_slot = Lock()


def health():
    return {"reachable": _engine.available, "service": "RapidOCR"}


def recognize(frame, image_id, *, correct=False):
    if not _engine.available or not _slot.acquire(blocking=False):
        raise RuntimeError("OCR unavailable or busy")
    try:
        transform = None
        if correct:
            frame, transform = prepare(frame, _engine)
            if not transform["steps"]:
                return [], transform
        rows = _engine.detect_text(frame)
        boxes = [OCRBox(row["text"], row["confidence"], row["bbox"], image_id,
                        original_text=row["text"]) for row in rows]
        return (boxes, transform) if correct else boxes
    except (ValueError, cv2.error, np.linalg.LinAlgError) as exc:
        raise RuntimeError("OCR could not read the photo") from exc
    finally:
        _slot.release()


def reduced(jpeg, image_id, *, correct=False):
    frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise RuntimeError("Invalid preview")
    return recognize(frame, image_id, correct=correct)
