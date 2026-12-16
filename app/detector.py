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
SMALL_MODEL = MODEL.with_name("small-print.onnx")
SMALL_DIGEST = "471e92f500f4b9600c600847e8eac66796353a3d5c913e8d62fb8cad523a6665"
SMALL_SIZE = 512
SMALL_CLASSES = ("mrp", "net_quantity", "date", "manufacturer")
MIN_SCORE = .25
_LOCK = Lock()


@lru_cache(maxsize=2)
def _network(path, digest):
    weights = path.read_bytes()
    if sha256(weights).hexdigest() != digest:
        raise ValueError("Unexpected detector checksum")
    return cv2.dnn.readNetFromONNX(np.frombuffer(weights, dtype=np.uint8))


def letterbox(image, size=SIZE):
    height, width = image.shape[:2]
    scale = size / max(width, height)
    w, h = max(1, round(width * scale)), max(1, round(height * scale))
    left, top = (size-w)//2, (size-h)//2
    padded = np.full((size, size, 3), 114, dtype=np.uint8)
    padded[top:top+h, left:left+w] = cv2.resize(image, (w, h))
    return cv2.dnn.blobFromImage(padded, 1/255., swapRB=True), (left, top, w, h)


def decode(output, size, padding, classes=CLASSES):
    """Keep the strongest usable box per class from a raw YOLO11 head."""
    if output.ndim != 3 or output.shape[:2] != (1, 4+len(classes)):
        raise ValueError("Unexpected detector output")
    left, top, w, h = padding
    width, height = size
    rows = output[0].T
    scores = rows[:, 4:].max(axis=1)
    candidates = np.flatnonzero(np.isfinite(rows).all(axis=1) & (scores >= MIN_SCORE) & (scores <= 1))
    found = {}
    for idx in candidates[np.argsort(-scores[candidates])]:
        key = classes[rows[idx, 4:].argmax()]
        if key in found:
            continue
        cx, cy, bw, bh = map(float, rows[idx, :4])
        x, y = cx-left, cy-top
        x1, x2 = [max(0, min(width, round(v*width/w))) for v in (x-bw/2, x+bw/2)]
        y1, y2 = [max(0, min(height, round(v*height/h))) for v in (y-bh/2, y+bh/2)]
        if x2-x1 >= 8 and y2-y1 >= 8:
            found[key] = {"bbox": [x1, y1, x2, y2], "score": round(float(scores[idx]), 5)}
    return found


def _detect(image, path, digest, size, classes):
    audit = {"model_sha256": digest, "threshold": MIN_SCORE, "detections": {}}
    try:
        blob, padding = letterbox(image, size)
        # OpenCV Net has mutable input and output buffers shared by scan workers.
        with _LOCK:
            net = _network(path, digest)
            net.setInput(blob)
            output = net.forward().copy()
        audit["detections"] = decode(output, image.shape[1::-1], padding, classes)
    except (OSError, ValueError, cv2.error):
        return dict(audit, status="unavailable")
    return dict(audit, status="ok")


def detect_small_print(image):
    return _detect(image, SMALL_MODEL, SMALL_DIGEST, SMALL_SIZE, SMALL_CLASSES)


def detect(image, *, supplement=False):
    audit = _detect(image, MODEL, DIGEST, SIZE, CLASSES)
    if supplement:
        extra = audit["small_print"] = detect_small_print(image)
        for field, box in extra["detections"].items():
            # Scores from separately trained networks are not comparable.
            audit["detections"].setdefault(field, dict(box, model_sha256=SMALL_DIGEST))
        if extra["status"] == "ok" and audit["status"] != "ok":
            audit["status"] = "partial"
    return audit
