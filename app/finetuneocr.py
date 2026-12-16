"""Client for the working finetuneocr OCR service.

The mobile app feeds captures here; this module forwards normalized image
bytes to the finetuneocr backend (``POST /api/analyze`` per image) and maps its
``ocr_results`` into our :class:`OCRBox` model. Everything downstream —
extraction, coverage, compliance, evidence, dashboard — is unchanged.

If the OCR service is unreachable we fail loudly with startup guidance.
There is deliberately no silent local fallback.
"""
from __future__ import annotations

import logging
import os

import cv2

from .config import CLOUD_APP
from .ocr import OCRBox

if CLOUD_APP:
    from . import embedded_ocr

log = logging.getLogger("compliscan.finetuneocr")

FINETUNEOCR_URL = os.getenv("FINETUNEOCR_URL", "http://127.0.0.1:8001").rstrip("/")
FINETUNEOCR_TIMEOUT = float(os.getenv("FINETUNEOCR_TIMEOUT", "180"))
PROVIDER_NAME = "rapidocr" if CLOUD_APP else "finetuneocr"


def service_health() -> dict:
    """Reachability probe used by /api/health. Never raises."""
    if CLOUD_APP:
        return embedded_ocr.health()
    try:
        import urllib.request
        import json
        with urllib.request.urlopen(f"{FINETUNEOCR_URL}/health", timeout=5) as res:
            payload = json.loads(res.read())
        return {"reachable": True, "service": payload.get("service"), "version": payload.get("version")}
    except Exception as exc:
        return {"reachable": False, "error": str(exc)[:160]}


def recognize_image(image, filename: str, image_id: str) -> list[OCRBox]:
    """Send one image to the finetuneocr OCR service, return standard boxes."""
    if CLOUD_APP:
        return embedded_ocr.recognize(image, image_id)
    ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise RuntimeError("Could not encode capture for OCR service.")
    return _request_boxes(bytes(encoded), filename, image_id, "analyze", FINETUNEOCR_TIMEOUT)


def recognize_preview(jpeg: bytes) -> list[OCRBox]:
    if CLOUD_APP:
        return embedded_ocr.reduced(jpeg, "preview")
    return _request_boxes(jpeg, "preview.jpg", "preview", "preview", 8)


def recognize_corrected(jpeg, image_id):
    if CLOUD_APP:
        return embedded_ocr.reduced(jpeg, image_id, correct=True)
    return _request_boxes(jpeg, "label.jpg", image_id, "corrected", 8)


def _request_boxes(jpeg, filename, image_id, endpoint, timeout):
    import urllib.request
    import urllib.error
    import json
    import uuid

    boundary = uuid.uuid4().hex
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{filename or "capture.jpg"}"\r\n'
        f"Content-Type: image/jpeg\r\n\r\n"
    ).encode() + jpeg + f"\r\n--{boundary}--\r\n".encode()

    req = urllib.request.Request(
        f"{FINETUNEOCR_URL}/api/{endpoint}", data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            payload = json.loads(res.read())
        if not isinstance(payload, dict) or not isinstance(payload.get("ocr_results"), list):
            raise ValueError("Invalid OCR response")
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read()).get("detail", "")
        except Exception:
            detail = ""
        raise RuntimeError(f"OCR service rejected the image ({exc.code}): {detail}") from exc
    except Exception as exc:
        raise RuntimeError(
            f"OCR service not reachable at {FINETUNEOCR_URL} ({exc}). "
            "Start it first — see run.sh."
        ) from exc

    boxes: list[OCRBox] = []
    for item in payload.get("ocr_results", []):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text", "")).strip()
        if not text:
            continue
        try:
            x1, y1, x2, y2 = (int(v) for v in item.get("bbox", [0, 0, 0, 0]))
        except Exception:
            continue
        try:
            conf = max(0.0, min(1.0, float(item.get("confidence", 0.0))))
        except Exception:
            conf = 0.0
        boxes.append(OCRBox(text, conf, [x1, y1, x2, y2], image_id=image_id, original_text=text))
    if endpoint == "corrected":
        return boxes, payload.get("preprocessing")
    return boxes
