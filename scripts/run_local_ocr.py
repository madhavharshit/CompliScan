"""Run the real ONNX service in-process, without opening a port. One JSON per photo."""
from pathlib import Path
import argparse
import hashlib
import json
import sys
import time

import cv2
import numpy as np
from PIL import Image, ImageOps
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", type=Path, nargs="+")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    # The OCR and inspection services each have an 'app' package. Keep this
    # process separate from the evaluator so imports cannot shadow one another.
    sys.path.insert(0, str(ROOT / "finetuneocr/project/backend"))
    from app.main import app
    import importlib.metadata as meta
    versions = {key: meta.version(key) for key in ("rapidocr-onnxruntime", "onnxruntime")}
    client = TestClient(app)
    client.get("/health").raise_for_status()
    for path in args.images:
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        out = args.out / (digest + ".json")
        start = time.perf_counter()
        with Image.open(path) as photo:
            frame = np.asarray(ImageOps.exif_transpose(photo).convert("RGB"))
        bgr = cv2.cvtColor(frame, cv2.COLOR_RGB2BGR)
        ok, jpeg = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 92])
        if not ok:
            raise ValueError(f"Encoding failed for {path.name}")
        response = client.post("/api/analyze", files={"image": ("photo.jpg", jpeg.tobytes(), "image/jpeg")})
        response.raise_for_status()
        boxes = response.json()["ocr_results"]
        seconds = round(time.perf_counter() - start, 3)
        result = dict(sha256=digest, engine=versions, seconds=seconds, boxes=boxes)
        out.write_text(json.dumps(result, ensure_ascii=False))
        print(path.name, len(boxes), seconds, flush=True)
    client.close()


if __name__ == "__main__":
    main()
