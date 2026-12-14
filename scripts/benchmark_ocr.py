"""Measure field matches on labelled images, separately from inspection decisions."""
from __future__ import annotations
import argparse
import csv
import io
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.compliance import evaluate, load_rules
from app.config import RULES_PATH
from app.finetuneocr import recognize_image
from app.ocr import OCRBox, decode_upload, image_quality, assess_readability


def tesseract_boxes(path, image_id):
    output = subprocess.run(["tesseract", str(path), "stdout", "--psm", "6", "tsv"],
                            capture_output=True, text=True, check=True, timeout=60)
    boxes = []
    for row in csv.DictReader(io.StringIO(output.stdout), delimiter="\t", quoting=csv.QUOTE_NONE):
        text = (row.get("text") or "").strip()
        if text and float(row["conf"]) >= 0:
            x, y, w, h = (int(row[k]) for k in ("left", "top", "width", "height"))
            boxes.append(OCRBox(text, float(row["conf"]) / 100, [x, y, x+w, y+h],
                                image_id=image_id, original_text=text))
    return boxes


def measure(manifest, engine):
    rules = load_rules(RULES_PATH)
    counts, matches = Counter(), Counter()
    results = []
    for sample in json.loads(manifest.read_text()):
        images = []
        start = perf_counter()
        for index, name in enumerate(sample["images"]):
            path = manifest.parent / name
            image = decode_upload(path.read_bytes())
            image_id = f"photo_{index}"
            boxes = (tesseract_boxes(path, image_id) if engine == "tesseract"
                     else recognize_image(image, path.name, image_id))
            quality = image_quality(image)
            quality["readability"] = assess_readability(image, boxes)
            images.append(dict(quality=quality, boxes=boxes, image_id=image_id))
        if not images or not sample["expected"]:
            raise ValueError("Each case needs images and labelled fields")
        verdict = evaluate(images, rules)
        fields = {k: v["normalized_value"] for k, v in verdict["fields"].items() if k != "readability"}
        fields["conflicts"] = sorted({v for item in verdict["conflicts"] for v in item["values"]})
        errors = {}
        for key, expected in sample["expected"].items():
            counts[key] += 1
            actual = fields[key]
            if actual == expected:
                matches[key] += 1
            else:
                errors[key] = {"expected": expected, "observed": actual}
        results.append({"images": sample["images"], "seconds": round(perf_counter()-start, 3),
                        "screening": verdict["overall_status"], "mismatches": errors})
    return {"engine": engine, "rule_set": rules["rule_set_id"],
            "matches": {k: [matches[k], counts[k]] for k in sorted(counts)}, "cases": results}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=ROOT / "sample_images/benchmark.json")
    parser.add_argument("--engine", choices=("service", "tesseract"), default="service")
    args = parser.parse_args()
    print(json.dumps(measure(args.manifest, args.engine), indent=2, ensure_ascii=False))
