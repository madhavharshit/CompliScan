"""Paired real-photo OCR replay. Never read inspection files or train on these rows."""
import argparse
from collections import Counter
import hashlib
import json
import re
from statistics import median
import sys
from time import perf_counter

from app import tiles
from app.adaptive import readings
from app.declarations.validation import invalid_reason
from app.finetuneocr import FINETUNEOCR_URL, recognize_image
from app.ocr import decode_upload
from app.preprocessing import apply_corrected, capture_corrected
from app.preview import recognize_reduced
from app.regions import apply_regions, capture_regions
from scripts import detector_dataset as dataset
from scripts.product_benchmark import outcome, source_url

MANIFEST = dataset.LABELS / "tiles.json"


def validate(rows):
    previous = [r for name in ("pilot", "holdout", "detector", "closeups")
                for r in json.loads((dataset.LABELS / (name + ".json")).read_text())]
    products = {r["product"] for r in previous}
    hashes = {r["sha256"] for r in previous}
    seen = set()
    if not rows:
        raise ValueError("Empty tile benchmark")
    for row in rows:
        source_url(row)
        ref = row["product"], row["photo"]
        if ref in seen or row["product"] in products or row["sha256"] in hashes:
            raise ValueError("Duplicate or previously used product or photo")
        seen.add(ref)
        hashes.add(row["sha256"])
        expected = row["expected"]
        if (not row["credit"].strip() or not re.fullmatch("[a-f0-9]{64}", row["sha256"])
                or not expected or set(expected).difference(tiles.TARGETS)
                or any(expected.get(key) is None for key in row["stamp"])
                or any(v is not None and invalid_reason(k, v) for k, v in expected.items())):
            raise ValueError("Invalid labels or source")


def capture(pixels, identifier):
    """Default interface settings, with an untagged photo and no optional YOLO."""
    start = perf_counter()
    boxes = recognize_image(pixels, identifier + ".jpg", identifier)
    preview, size = recognize_reduced(pixels, identifier)
    photo = dict(image_id=identifier, view="unknown", boxes=boxes, preview_boxes=preview,
                 preview_size=size, quality=dict(width=pixels.shape[1], height=pixels.shape[0]))
    photo.update(capture_corrected(pixels, identifier))
    fields, _ = readings(photo)
    plans, raw = capture_regions(pixels, photo, fields)
    if plans.keys() != raw.keys() or photo["preprocessing"]["status"] == "unavailable":
        raise RuntimeError("Incomplete baseline")
    fields, _ = apply_regions(fields, dict(regions=plans, region_boxes=raw))
    fields, _ = apply_corrected(fields, photo)
    split = perf_counter()
    extra = tiles.capture_tiles(pixels, identifier, fields)
    if extra.get("tiles", {}).keys() != extra.get("tile_boxes", {}).keys():
        raise RuntimeError("Incomplete tile run")
    return fields, dict(photo, **extra), split - start, perf_counter() - split


def evaluate(rows, fetch=False):
    validate(rows)
    if not re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):[0-9]+", FINETUNEOCR_URL):
        raise ValueError("Live scoring requires a local OCR service")
    totals = {mode: {k: Counter() for k in (*tiles.TARGETS, "all", "stamp")}
              for mode in ("baseline", "stamp_parser", "tiled")}
    cases, times, overhead = [], [], []
    for row in rows:
        identifier = row["product"] + "-" + row["photo"]
        print(identifier, file=sys.stderr, flush=True)
        pixels = decode_upload(dataset._verified_bytes(row, fetch))
        fields, photo, seconds, extra = capture(pixels, identifier)
        times.append(seconds)
        start = perf_counter()
        combined, audit = tiles.apply_tiles(fields, photo)
        overhead.append(extra + perf_counter() - start)
        parsed, _ = tiles.apply_tiles(fields, dict(photo, tiles={}))
        case = dict(id=identifier, reads=len(photo.get("tiles", {})),
                    disputed=[k for k, v in audit.items() if not v["selected"]])
        for mode, result in (("baseline", fields), ("stamp_parser", parsed), ("tiled", combined)):
            case[mode] = {}
            for key, value in row["expected"].items():
                observed = result[key]["value"]
                case[mode][key] = observed
                status = outcome(key, value, observed)
                for group in ("all", key):
                    totals[mode][group][status] += 1
                if key in row["stamp"]:
                    totals[mode]["stamp"][status] += 1
        cases.append(case)
    return dict(photos=len(rows), products=len({r["product"] for r in rows}),
                tile_reads=sum(row["reads"] for row in cases),
                median_baseline_s=round(median(times), 3), median_extra_s=round(median(overhead), 3),
                totals=totals, cases=cases)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Fetch missing photos and verify digests")
    args = parser.parse_args()
    data = MANIFEST.read_bytes()
    report = evaluate(json.loads(data), args.fetch)
    report["manifest_sha256"] = hashlib.sha256(data).hexdigest()
    print(json.dumps(report, indent=2))
