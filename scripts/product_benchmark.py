"""Build and score a product-grouped pilot. No inspection database or credentials required."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import subprocess
import sys
from time import perf_counter
from urllib.request import Request, urlopen

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.benchmark_ocr import tesseract_boxes
from app.compliance import evaluate, load_rules
from app.config import RULES_PATH
from app.ocr import OCRBox, assess_readability, decode_upload, image_quality
from app.preview import hints_from_boxes, reduced_copy
from app.adaptive import readings
from app.finetuneocr import FINETUNEOCR_URL
from app.regions import apply_regions, capture_regions
from app.preprocessing import capture_corrected

PAIRED = ("adaptive", "regions", "corrected")
LIVE = ("regions", "corrected")

FIELDS = ("mrp", "net_quantity", "date", "product_name", "brand", "flavour", "country_of_origin",
          "manufacturer", "address", "consumer_care")
DETECT = ("mrp", "net_quantity")
SPLITS = ("dev", "train", "val", "test")


def validate(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("Provide a non-empty list of photos")
    seen, membership = set(), {}
    for row in rows:
        split = row["split"]
        if split not in SPLITS:
            raise ValueError("Unknown split")
        for key in ("id", "image", "sha256"):
            value = row[key]
            if not re.fullmatch(r"[A-Za-z0-9][\w.-]*", value) or (key, value) in seen:
                raise ValueError(f"Unsafe or repeated {key} in {row['id']}")
            seen.add((key, value))
        if not re.fullmatch("[a-f0-9]{64}", row["sha256"]):
            raise ValueError("Invalid image digest")
        for key in ("product", "group"):
            ident = row[key].strip().casefold()
            if not ident or membership.setdefault((key, ident), split) != split:
                raise ValueError(f"Missing or cross-split {key}: {ident}")
        expected = row["expected"]
        if not expected or set(expected).difference(FIELDS):
            raise ValueError("Provide known labels only")
        for field, value in expected.items():
            if value is None:
                continue
            if field == "mrp":
                if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
                    raise ValueError("MRP must be a positive number")
            elif not isinstance(value, str) or not value.strip():
                raise ValueError(f"Invalid {field}")
        for field, coords in row["regions"].items():
            if expected.get(field) is None or len(coords) != 4:
                raise ValueError("Every box needs a visible label and four coordinates")
            x, y, right, bottom = coords
            if not (0 <= x < right <= 1 and 0 <= y < bottom <= 1):
                raise ValueError("Invalid box in " + row["id"])


def source_url(row):
    code, photo = row["product"], row["photo"]
    if not re.fullmatch(r"[0-9]{13}", code) or not re.fullmatch(r"[0-9]+", photo):
        raise ValueError("Only Open Food Facts EAN-13 images can be fetched")
    return f"https://images.openfoodfacts.org/images/products/{code[:3]}/{code[3:6]}/{code[6:9]}/{code[9:]}/{photo}.jpg"


def checked_photo(row, folder, fetch=False):
    path = folder / "images" / row["image"]
    if fetch and not path.exists():
        request = Request(source_url(row), headers={"User-Agent": "CompliScan/0.3 (github.com/sawaransh/CompliScan)"})
        with urlopen(request, timeout=60) as res:
            content = res.read(10 * 1024 * 1024 + 1)
        if sha256(content).hexdigest() != row["sha256"]:
            raise ValueError("Source changed. Relabel before updating " + row["id"])
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(content)
    if sha256(path.read_bytes()).hexdigest() != row["sha256"]:
        raise ValueError("Image changed: " + row["id"])
    return path


def match(key, value):
    if value is None:
        return None
    if key == "mrp":
        return round(float(value), 2)
    text = str(value).casefold()
    if key in ("product_name", "brand", "flavour"):
        return "".join(c for c in text if c.isalnum())
    return re.sub(r"\s+", "", text)


def outcome(field, expected, observed):
    if expected is None:
        return "correct_absence" if observed is None else "false_positive"
    if observed is None:
        return "missed"
    return "exact" if match(field, expected) == match(field, observed) else "wrong"


def cached_pass(row, folder, preview, versions):
    cache = "preview-ocr" if preview else "ocr"
    endpoint = "/api/preview" if preview else "/api/analyze"
    cached = json.loads((folder / cache / (row["sha256"] + ".json")).read_text())
    if cached["sha256"] != row["sha256"] or cached.get("endpoint", "/api/analyze") != endpoint:
        raise ValueError("OCR cache mismatch")
    versions.add(json.dumps(cached["engine"], sort_keys=True))
    boxes = [OCRBox(b["text"], b["confidence"], b["bbox"], image_id=row["id"],
                    original_text=b["text"]) for b in cached["boxes"]]
    return boxes, cached["seconds"]


def score(rows, folder, engine):
    rules = load_rules(RULES_PATH)
    by_field, by_view, total = defaultdict(Counter), defaultdict(Counter), Counter()
    failures, timings, versions = [], [], set()
    title_screening = defaultdict(Counter)
    region_counts = defaultdict(Counter)
    corrections = Counter()
    if engine in LIVE and not re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):[0-9]+", FINETUNEOCR_URL):
        raise ValueError("Live scoring requires a local OCR service")
    for row in rows:
        path = checked_photo(row, folder)
        if engine in ("rapid", "preview", *PAIRED):
            boxes, seconds = cached_pass(row, folder, engine == "preview", versions)
            timings.append(seconds)
        else:
            start = perf_counter()
            boxes = tesseract_boxes(path, row["id"])
            timings.append(round(perf_counter() - start, 3))
        if engine == "preview":
            hints = hints_from_boxes(boxes)["fields"]
            # Score hints before browser quality and title confirmation checks.
            values = {key: hint["value"] for key, hint in hints.items() if hint["reliable"]}
        else:
            image = decode_upload(path.read_bytes())
            quality = image_quality(image)
            quality["readability"] = assess_readability(image, boxes)
            photo = dict(boxes=boxes, quality=quality, image_id=row["id"])
            if engine in PAIRED:
                reduced, seconds = cached_pass(row, folder, True, versions)
                photo.update(preview_boxes=reduced, preview_size=reduced_copy(image).size)
                timings[-1] += seconds
            if engine in LIVE:
                # Use only the view and OCR geometry. Ground-truth boxes and
                # transcriptions must never participate in crop selection.
                photo["view"] = row["view"]
                fields, _ = readings(photo)
                start = perf_counter()
                plans, raw = capture_regions(image, photo, fields)
                timings[-1] += round(perf_counter() - start, 3)
                photo.update(regions=plans, region_boxes=raw)
                _, audit = apply_regions(fields, photo)
                for key, info in audit.items():
                    if info["status"] == "unavailable":
                        raise RuntimeError("Incomplete region inference for " + row["id"])
                    region_counts[key][info["status"]] += 1
                    if info["selected"]:
                        region_counts[key]["selected"] += 1
            if engine == "corrected":
                start = perf_counter()
                photo.update(capture_corrected(image, photo["image_id"]))
                timings[-1] += round(perf_counter() - start, 3)
                meta = photo["preprocessing"]
                if meta["status"] == "unavailable":
                    raise RuntimeError("Incomplete corrected inference for " + row["id"])
                corrections.update([meta["status"], *meta["steps"]])
            result = evaluate([photo], rules)
            values = {key: field.get("normalized_value") for key, field in result["fields"].items()}
        for key, expected in row["expected"].items():
            observed = values.get(key)
            label = outcome(key, expected, observed)
            if engine in PAIRED and key == "product_name":
                title = result["fields"][key]
                status = next(c["status"] for c in result["checks"] if c["id"] == key)
                title_screening["selected"][title.get("ocr_source", "missing")] += 1
                title_screening["comparison"][title.get("ocr_status", "missing")] += 1
                title_screening[status][label] += 1
            for counter in (by_field[key], by_view[row["view"]], total):
                counter[label] += 1
            if label not in ("correct_absence", "exact"):
                failures.append(dict(id=row["id"], field=key, issue=label, expected=expected, observed=observed))
    if len(versions) > 1:
        raise ValueError("Mixed RapidOCR versions. Regenerate all OCR responses.")
    version = (json.loads(versions.pop()) if versions else
               subprocess.check_output(["tesseract", "--version"], text=True).splitlines()[0])
    return dict(engine=engine, version=version, rules=rules["rule_set_id"],
                photos=len(rows), products=len({r["product"] for r in rows}),
                splits=sorted({r["split"] for r in rows}), overall=total, by_field=by_field,
                by_view=by_view, failures=failures, seconds_per_image=timings,
                **({"title_screening": title_screening} if engine in PAIRED else {}),
                **({"region_counts": region_counts} if engine in LIVE else {}),
                **({"corrections": corrections} if engine == "corrected" else {}))


def export_yolo(rows, folder, dest):
    """Export fully labelled views only. Partial annotations would teach false backgrounds."""
    if dest.exists():
        raise FileExistsError("Choose a fresh export directory")
    eligible = [r for r in rows if all(k in r["expected"] and
                (r["expected"][k] is None or k in r["regions"]) for k in DETECT)]
    if not eligible:
        raise ValueError("No fully annotated views")
    for row in eligible:
        path = checked_photo(row, folder)
        split = row["split"]
        for sub in ("images", "labels"):
            (dest / sub / split).mkdir(parents=True, exist_ok=True)
        with Image.open(path) as im:
            ImageOps.exif_transpose(im).convert("RGB").save(dest / "images" / split / (row["id"]+".jpg"), quality=95)
        lines = []
        for idx, key in enumerate(DETECT):
            if key in row["regions"]:
                x, y, r, b = row["regions"][key]
                lines.append(f"{idx} {(x+r)/2:.7f} {(y+b)/2:.7f} {r-x:.7f} {b-y:.7f}\n")
        (dest / "labels" / split / (row["id"]+".txt")).write_text("".join(lines))
    (dest / "sources.json").write_text(json.dumps(eligible, indent=2))
    (dest / "classes.txt").write_text("\n".join(DETECT)+"\n")
    return dict(exported=len(eligible), skipped=len(rows)-len(eligible), classes=DETECT)


def infer(files, folder, preview=False):
    dest = folder / ("preview-ocr" if preview else "ocr")
    subprocess.run([sys.executable, str(ROOT / "scripts/run_local_ocr.py"),
                    "--out", dest, *(["--preview"] if preview else []), *files], check=True, stdout=sys.stderr)


def crop_probe(rows, folder):
    """Diagnostic only. Give OCR the annotated region, never the target text."""
    dest = folder / "crops"
    images = dest / "images"
    images.mkdir(parents=True, exist_ok=True)
    regions = []
    for row in rows:
        if not row["regions"]:
            continue
        with Image.open(checked_photo(row, folder)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            for key, rect in row["regions"].items():
                uid = row["id"] + "-" + key
                path = images / (uid + ".png")
                coords = [round(v * size) for v, size in zip(rect, image.size * 2)]
                crop = image.crop(coords)
                # Keep tiny snippets readable by the service's minimum-size check.
                crop = ImageOps.expand(crop, border=16, fill="white")
                crop.save(path)
                regions.append(dict(row, id=uid, image=path.name, regions={},
                                    sha256=sha256(path.read_bytes()).hexdigest(),
                                    expected={key: row["expected"][key]}))
    if not regions:
        raise ValueError("No regions for crop diagnostic")
    infer([images / r["image"] for r in regions], dest)
    result = score(regions, dest, "rapid")
    result["regions"] = result.pop("photos")
    result["source_photos"] = sum(bool(r["regions"]) for r in rows)
    result["mode"] = "manual_crops"
    return result


def build_review(rows, result, folder):
    template = (ROOT / "benchmarks/india/review.html").read_text()
    payload = json.dumps({"rows": rows, "score": result}, ensure_ascii=False)
    page = template.replace("__PILOT_DATA__", payload.replace("<", r"\u003c"))
    path = folder / "review.html"
    path.write_text(page)
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["fetch", "validate", "infer", "score", "review", "crops", "export"])
    parser.add_argument("--manifest", type=Path, default=ROOT / "benchmarks/india/pilot.json")
    parser.add_argument("--data", type=Path, default=ROOT / "data/phase3")
    parser.add_argument("--split", choices=SPLITS, default="dev")
    parser.add_argument("--engine", choices=["rapid", "preview", *PAIRED, "tesseract"], default="rapid")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    rows = json.loads(args.manifest.read_text())
    validate(rows)
    rows = [r for r in rows if r["split"] == args.split]
    if not rows:
        parser.error("Split is empty")
    if args.action in ("score", "review", "crops"):
        if args.action == "crops" and args.engine != "rapid":
            parser.error("The manual crop probe uses RapidOCR")
        result = (crop_probe(rows, args.data) if args.action == "crops"
                  else score(rows, args.data, args.engine))
        result["manifest_sha256"] = sha256(args.manifest.read_bytes()).hexdigest()
        if args.action == "review":
            print(build_review(rows, result, args.data))
            return
        text = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
        if args.out:
            args.out.write_text(text)
        else:
            print(text)
    elif args.action == "export":
        print(export_yolo(rows, args.data, args.out or args.data / "yolo"))
    else:
        files = [checked_photo(row, args.data, args.action == "fetch") for row in rows]
        print(f"Validated {len(files)} photos for {args.split}")
        if args.action == "infer":
            if args.engine == "tesseract":
                parser.error("Tesseract runs directly during scoring")
            infer(files, args.data, preview=args.engine == "preview")
            if args.engine in PAIRED:
                infer(files, args.data, preview=True)


if __name__ == "__main__":
    main()
