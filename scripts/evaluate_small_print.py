"""Paired comparison of detection and missing-field OCR. Run as a module."""
import argparse
from collections import Counter
import hashlib
import json
import sys
from statistics import median
from time import perf_counter
from urllib.parse import urlsplit

import cv2
import numpy as np

from app import detector
from app.adaptive import readings
from app.finetuneocr import FINETUNEOCR_URL, recognize_image
from app.ocr import MAX_DIMENSION
from app.regions import capture_regions, apply_regions
from scripts import small_print as sp
from scripts.annotation_review import iou
from scripts.product_benchmark import outcome

VALUES = sp.base.LABELS / "closeup-values.json"


def score(counts, targets, detections, size):
    for name in sp.CLASSES:
        counts[name]["targets"] += int(name in targets)
        if name not in detections:
            continue
        counts[name]["proposals"] += 1
        box = [x/s for x, s in zip(detections[name]["bbox"], size*2)]
        if name in targets and iou(box, targets[name]) >= .5:
            counts[name]["matched"] += 1


def evaluate(split, ocr):
    if ocr and (split != "test" or urlsplit(FINETUNEOCR_URL).hostname not in ("localhost", "127.0.0.1", "::1")):
        raise ValueError("Use the test split and a local OCR service")
    _, extra = sp.load()
    rows = [r for r in extra if r["split"] == split]
    values = json.loads(VALUES.read_text()) if ocr else {}
    models = {"baseline": detector.detect, "specialist": detector.detect_small_print}
    counts = {mode: {k: Counter(targets=0, proposals=0, matched=0) for k in sp.CLASSES} for mode in models}
    times = {mode: [] for mode in models}
    checks = {name: Counter() for name in ("full", "baseline", "supplemented")}
    resized = []
    for row in rows:
        with sp.base.source(row) as image:
            pixels = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
        height, width = pixels.shape[:2]
        outputs = {}
        for mode, detect in models.items():
            start = perf_counter()
            outputs[mode] = result = detect(pixels)
            times[mode].append(1000*(perf_counter()-start))
            if result["status"] != "ok":
                raise RuntimeError("Detector unavailable")
            score(counts[mode], row["regions"], result["detections"], (width, height))
        if not ocr:
            continue
        identifier = f"{row['product']}-{row['photo']}"
        print(identifier, file=sys.stderr, flush=True)
        if max(width, height) > MAX_DIMENSION:
            # Score detection on the original. Replay every OCR mode on the same
            # bounded copy and recompute proposals in its coordinate system.
            scale = MAX_DIMENSION / max(width, height)
            pixels = cv2.resize(pixels, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            height, width = pixels.shape[:2]
            outputs["baseline"] = detector.detect(pixels)
            resized.append(identifier)
        photo = dict(image_id=identifier, view="detail", quality=dict(width=width, height=height),
                     boxes=recognize_image(pixels, identifier+".jpg", identifier))
        full, _ = readings(photo)
        for mode, totals in checks.items():
            fields = full
            if mode != "full":
                predictions = outputs["baseline"] if mode == "baseline" else detector.detect(pixels, supplement=True)
                if (predictions["status"] != "ok"
                        or predictions.get("small_print", {}).get("status", "ok") != "ok"):
                    raise RuntimeError("Incomplete detection during OCR replay")
                plans, raw = capture_regions(pixels, dict(photo, detector=predictions), full, use_context=False)
                if plans.keys() != raw.keys():
                    raise RuntimeError("Incomplete region OCR")
                fields, audit = apply_regions(full, dict(regions=plans, region_boxes=raw))
                totals["crops"] += sum(k in sp.CLASSES for k in plans)
                totals["selected"] += sum(v["selected"] for k, v in audit.items() if k in sp.CLASSES)
            for key, target in values[identifier].items():
                totals[outcome(key, target, fields[key]["value"])] += 1
    result = dict(split=split, manifest=sp.digest(), photos=len(rows), baseline=detector.DIGEST,
                  specialist=detector.SMALL_DIGEST, threshold=detector.MIN_SCORE, iou50=counts,
                  median_ms={mode: round(median(v), 2) for mode, v in times.items()})
    if ocr:
        result.update(ocr=checks, resized_for_ocr=resized,
                      values_sha256=hashlib.sha256(VALUES.read_bytes()).hexdigest())
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("val", "test"), required=True)
    parser.add_argument("--ocr", action="store_true")
    args = parser.parse_args()
    print(json.dumps(evaluate(args.split, args.ocr), indent=2))
