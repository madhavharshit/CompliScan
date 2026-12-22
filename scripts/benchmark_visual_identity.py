"""Run the inspection code on browser-prepared public photos in temporary storage."""
import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from fastapi import UploadFile


def score(rows):
    """Recount the published paired results without loading images or running OCR."""
    from scripts.product_benchmark import outcome

    versions = ["before", "after"]
    if any("replay" in row for row in rows):
        versions.append("replay")
    for version in versions:
        for mode in ("single", "combined"):
            counts = {key: Counter() for key in ("brand", "product_name", "flavour")}
            for row in rows:
                prediction = row.get(version, row["after"])[mode]
                for key, expected in row["expected"].items():
                    counts[key][outcome(key, expected, prediction[key])] += 1
            yield {"version": version, "mode": mode, "counts": counts}


def run(folder, rows):
    from app.compliance import evaluate, load_rules
    from app.config import RULES_PATH
    from app.main import _process_photos

    rules = load_rules(RULES_PATH)

    def prediction(images):
        report = evaluate(images, rules)
        keys = ("brand", "product_name", "flavour")
        fields = report["fields"]
        return {**{k: fields[k]["value"] for k in keys},
                "suggested": [k for k in keys if fields[k].get("ocr_status") == "visual_role"],
                "title_status": next(c["status"] for c in report["checks"] if c["id"] == "product_name")}

    for row in rows:
        uploads = []
        views = []
        for photo in row["photos"]:
            filename = row["code"] + "-" + photo["source"].split("/")[-1]
            data = (folder / filename).read_bytes()
            if sha256(data).hexdigest() != photo["upload_sha256"]:
                raise ValueError("Upload mismatch for " + filename)
            uploads.append(UploadFile(filename="capture.jpg", file=BytesIO(data)))
            views.append(photo["view"])
        with TemporaryDirectory() as tmp:
            images, warnings = _process_photos(
                uploads, views, "offline", Path(tmp) / "uploads", Path(tmp),
                adaptive_ocr=True, region_ocr=True, preprocess_ocr=True)
            codes = sorted({code for im in images for code in im["barcodes"].get("ean13", [])})
            if len(codes) > 1:
                raise ValueError("Mixed products in " + row["code"])
            first = [im for im in images if im["image_id"] == "image_1"]
            yield dict(code=row["code"], accepted=[im["image_id"] for im in images],
                       ean13=codes, single=prediction(first), combined=prediction(images),
                       warnings=warnings)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("images", type=Path, nargs="?")
    parser.add_argument("--score", action="store_true", help="Score saved comparisons without OCR")
    parser.add_argument("--checkout", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    if not args.score and args.images is None:
        parser.error("supply the prepared image directory or use --score")
    rows = json.loads(args.manifest.read_text())
    if args.score:
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        results = score(rows)
    else:
        sys.path.insert(0, str(args.checkout.resolve()))
        os.environ.update(COMPLISCAN_CLOUD_APP="1", MONGODB_URI="", CLOUDINARY_URL="",
                          GEMINI_API_KEY="", OPEN_FOOD_FACTS_MODE="disabled")
        results = run(args.images, rows)
    for result in results:
        print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
