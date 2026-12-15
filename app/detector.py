"""Local YOLO proposals on original pixels. Detection scores never score OCR."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from threading import Lock

import cv2
import numpy as np

MODEL = Path(__file__).resolve().parents[1] / "models/declarations.onnx"
DIGEST = "91b7f0ee0c6c788c645d388094d76144b744c9f419251fe24c749c6ff4ecadb4"
SIZE = 416
CLASSES = ("mrp", "net_quantity", "date", "product_name", "manufacturer")
MIN_SCORE = .25
_LOCK = Lock()


@lru_cache(maxsize=1)
def _network():
    weights = MODEL.read_bytes()
    if sha256(weights).hexdigest() != DIGEST:
        raise ValueError("Unexpected detector checksum")
    return cv2.dnn.readNetFromONNX(np.frombuffer(weights, dtype=np.uint8))


def letterbox(image):
    height, width = image.shape[:2]
    scale = SIZE / max(width, height)
    w, h = max(1, round(width * scale)), max(1, round(height * scale))
    left, top = (SIZE-w)//2, (SIZE-h)//2
    padded = np.full((SIZE, SIZE, 3), 114, dtype=np.uint8)
    padded[top:top+h, left:left+w] = cv2.resize(image, (w, h))
    return cv2.dnn.blobFromImage(padded, 1/255., swapRB=True), (left, top, w, h)


def decode(output, size, padding):
    """Keep the strongest usable box per class from a raw YOLO11 head."""
    if output.ndim != 3 or output.shape[:2] != (1, 4+len(CLASSES)):
        raise ValueError("Unexpected detector output")
    left, top, w, h = padding
    width, height = size
    rows = output[0].T
    scores = rows[:, 4:].max(axis=1)
    candidates = np.flatnonzero(np.isfinite(rows).all(axis=1) & (scores >= MIN_SCORE) & (scores <= 1))
    found = {}
    for idx in candidates[np.argsort(-scores[candidates])]:
        key = CLASSES[rows[idx, 4:].argmax()]
        if key in found:
            continue
        cx, cy, bw, bh = map(float, rows[idx, :4])
        x, y = cx-left, cy-top
        x1, x2 = [max(0, min(width, round(v*width/w))) for v in (x-bw/2, x+bw/2)]
        y1, y2 = [max(0, min(height, round(v*height/h))) for v in (y-bh/2, y+bh/2)]
        if x2-x1 >= 8 and y2-y1 >= 8:
            found[key] = {"bbox": [x1, y1, x2, y2], "score": round(float(scores[idx]), 5)}
    return found


def detect(image):
    audit = {"model_sha256": DIGEST, "threshold": MIN_SCORE, "detections": {}}
    try:
        blob, padding = letterbox(image)
        # OpenCV Net has mutable input and output buffers shared by scan workers.
        with _LOCK:
            net = _network()
            net.setInput(blob)
            output = net.forward().copy()
        audit["detections"] = decode(output, image.shape[1::-1], padding)
    except (OSError, ValueError, cv2.error):
        return dict(audit, status="unavailable")
    return dict(audit, status="ok")
