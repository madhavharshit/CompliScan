"""Score shipped CPU proposals and paired OCR on the same real test photographs."""
from collections import Counter
import hashlib
import json
from statistics import median
from time import perf_counter
from urllib.parse import urlsplit

import cv2
import numpy as np

from app.adaptive import readings
from app.detector import detect, DIGEST, MIN_SCORE
from app.finetuneocr import recognize_image, FINETUNEOCR_URL
from app.regions import apply_regions, capture_regions
from scripts.detector_dataset import CLASSES, MANIFEST, source, validate
from scripts.product_benchmark import outcome


def overlap(a, b):
    x, y, r, bottom = a
    u, v, right, lower = b
    intersection = max(0, min(r, right)-max(x, u)) * max(0, min(bottom, lower)-max(y, v))
    return intersection / ((r-x)*(bottom-y) + (right-u)*(lower-v) - intersection)


def main():
    if urlsplit(FINETUNEOCR_URL).hostname not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("Use a local OCR server for evaluation")
    rows = json.loads(MANIFEST.read_text())
    validate(rows)
    results = {mode: Counter() for mode in ("full", "context", "yolo", "context_and_yolo")}
    counts = {key: Counter(targets=0, proposals=0, matched=0) for key in CLASSES}
    times = []
    for row in rows:
        if row["split"] != "test":
            continue
        identifier = row["product"] + "-" + row["photo"]
        with source(row) as image:
            pixels = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
        height, width = pixels.shape[:2]
        start = perf_counter()
        audit = detect(pixels)
        times.append(1000 * (perf_counter()-start))
        if audit["status"] != "ok":
            raise RuntimeError("Detector unavailable")
        for key in row["regions"]:
            counts[key]["targets"] += 1
        for key, rect in audit["detections"].items():
            counts[key]["proposals"] += 1
            normalized = [v/s for v, s in zip(rect["bbox"], (width, height)*2)]
            if key in row["regions"] and overlap(normalized, row["regions"][key]) >= .5:
                counts[key]["matched"] += 1
        photo = dict(view=row["view"], image_id=identifier, quality=dict(width=width, height=height),
                     boxes=recognize_image(pixels, identifier+".jpg", identifier))
        full, _ = readings(photo)
        for mode, score in results.items():
            fields = full
            if mode != "full":
                item = dict(photo, detector=audit if "yolo" in mode else {})
                plans, raw = capture_regions(pixels, item, full, use_context="context" in mode)
                if plans.keys() != raw.keys():
                    raise RuntimeError(f"Region service unavailable for {identifier}")
                fields, regions = apply_regions(full, dict(regions=plans, region_boxes=raw))
                score["proposed_crops_read"] += sum("proposal" in r for r in regions.values())
                score["proposed_crops_selected"] += sum("proposal" in r and r["selected"] for r in regions.values())
            for key, target in row["expected"].items():
                score[outcome(key, target, fields[key]["value"])] += 1
    print(json.dumps(dict(model_sha256=DIGEST, manifest_sha256=hashlib.sha256(MANIFEST.read_bytes()).hexdigest(),
                          threshold=MIN_SCORE, photos=len(times), detector_median_ms=round(median(times), 2),
                          detection_iou50=counts, ocr=results), indent=2))


if __name__ == "__main__":
    main()
