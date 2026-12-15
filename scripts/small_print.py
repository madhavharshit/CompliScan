"""Build a real-photo small-print experiment alongside the frozen five-class corpus."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import random

from scripts import detector_dataset as base

MANIFEST = base.LABELS / "closeups.json"
CLASSES = ("mrp", "net_quantity", "date", "manufacturer")
SEED = 57


def digest():
    return hashlib.sha256(MANIFEST.read_bytes()).hexdigest()


def load():
    prior = json.loads(base.MANIFEST.read_text())
    rows = json.loads(MANIFEST.read_text())
    base.validate(prior + rows)
    existing = {r["product"]: r["group"] for r in prior}
    for row in rows:
        if (existing.setdefault(row["product"], row["group"]) != row["group"]
                or row["view"] != "detail" or not row["annotator"].strip()
                or set(row["regions"]).difference(CLASSES)):
            raise ValueError("Invalid small-print annotation")
    return prior, rows


def contextual_crops(image, regions, rng):
    """Zoom training positives with jitter, retaining fully contained neighbours."""
    w, h = image.size
    for box in regions.values():
        x, y, r, b = box
        side = min(max(w, h), round(max((r-x)*w, (b-y)*h)*rng.uniform(1.65, 3.1)))
        if side >= .94 * max(w, h) or side < 96:
            continue
        dx, dy = min(side, w), min(side, h)
        left = max(0, min(w-dx, round((x+r)*w/2 - dx*rng.uniform(.38, .62))))
        top = max(0, min(h-dy, round((y+b)*h/2 - dy*rng.uniform(.38, .62))))
        boxes = {}
        for key, (x1, y1, x2, y2) in regions.items():
            a, c = (x1*w-left)/dx, (x2*w-left)/dx
            d, e = (y1*h-top)/dy, (y2*h-top)/dy
            if 0 <= a < c <= 1 and 0 <= d < e <= 1:
                boxes[key] = [a, d, c, e]
            elif a < 1 and c > 0 and d < 1 and e > 0:
                # Do not teach cropped-off declarations as background.
                break
        else:
            if boxes:
                yield image.crop((left, top, left+dx, top+dy)), boxes


def build(out, *, fetch=False, review=None):
    prior, rows = load()
    if review is not None:
        from scripts.annotation_review import compare
        statuses = compare(rows, review)
        rows = [r for r in rows if statuses[r["sha256"]]["status"] == "agreed"]
    if out.exists():
        raise FileExistsError("Choose a fresh output directory")
    for split in base.SPLITS:
        if not any(r["split"] == split and r["regions"] for r in rows):
            raise ValueError(f"No supplemental targets in {split}")
    # No previous validation or test photos enter the new experiment.
    original = [r for r in prior if r["split"] == "train"
                and (set(r["regions"]).intersection(CLASSES) or not r["regions"])]
    for row in original + rows:
        base._verified_bytes(row, fetch)
    for split in base.SPLITS:
        for kind in ("images", "labels"):
            (out / kind / split).mkdir(parents=True)
    rng = random.Random(SEED)
    counts = {s: Counter() for s in base.SPLITS}
    for row in original + rows:
        split = row["split"]
        stem = f"{row['product']}-{row['photo']}"
        regions = {k: v for k, v in row["regions"].items() if k in CLASSES}
        with base.source(row) as image:
            if split == "train":
                for i, (crop, boxes) in enumerate(contextual_crops(image, regions, rng)):
                    base.write_sample(out, split, f"{stem}-zoom{i}", crop, boxes, CLASSES)
                    counts[split]["zoom"] += 1
            base.write_sample(out, split, stem, image, regions, CLASSES)
        counts[split]["photos"] += 1
        counts[split].update(regions.keys())
    config = dict(path=str(out.resolve()), names=list(CLASSES),
                  **{s: f"images/{s}" for s in base.SPLITS})
    (out / "data.yaml").write_text(json.dumps(config, indent=2))
    info = dict(manifest=digest(), prior=hashlib.sha256(base.MANIFEST.read_bytes()).hexdigest(),
                review_filter=review is not None, included=[r["sha256"] for r in rows], counts=counts)
    if review is not None:
        info["reviewer"] = review["reviewer"]
        info["review_content_sha256"] = hashlib.sha256(json.dumps(review, sort_keys=True).encode()).hexdigest()
    (out / "sources.json").write_text(json.dumps(info, indent=2))
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--review", type=Path, help="Use only agreed supplemental images")
    args = parser.parse_args()
    packet = None
    if args.review:
        from scripts.annotation_review import read_review
        packet = read_review(args.review.read_bytes())
    print(json.dumps(build(args.out, fetch=args.fetch, review=packet), indent=2))
