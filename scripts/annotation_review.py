"""Offline second annotation pass. No source labels or split IDs in the packet."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import unicodedata

from scripts import detector_dataset as base
from scripts import small_print as sp


def read_review(raw):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("Duplicate review key")
        return obj

    return json.loads(raw, object_pairs_hook=unique)


def identity(value):
    if not isinstance(value, str):
        raise ValueError("Reviewer ID required")
    name = unicodedata.normalize("NFKC", value).strip().casefold()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,63}", name):
        raise ValueError("Use a stable reviewer ID")
    return name


def packet(rows, out):
    out.mkdir(parents=True, exist_ok=False)
    images = out / "images"
    images.mkdir()
    ids = sorted(r["sha256"] for r in rows)
    for row in rows:
        with base.source(row) as image:
            image.thumbnail((1800, 1800))
            image.save(images / (row["sha256"] + ".jpg"), quality=96)
    bundle = dict(manifest=sp.digest(), fields=sp.CLASSES, ids=ids)
    page = (base.LABELS / "blind-review.html").read_text()
    (out / "index.html").write_text(page.replace("__BUNDLE__", json.dumps(bundle)))
    (out / "credits.txt").write_text("Open Food Facts contributors • CC BY-SA • resized copies\n" +
        "".join(f"{r['sha256']} | {r['credit']} | https://world.openfoodfacts.org/product/{r['product']} "
                f"| photo {r['photo']}\n" for r in rows))


def iou(first, second):
    x, y, r, b = first
    u, v, right, bottom = second
    common = max(0, min(r, right)-max(x, u)) * max(0, min(b, bottom)-max(y, v))
    return common / ((r-x)*(b-y) + (right-u)*(bottom-v) - common)


def compare(rows, review):
    author = identity(review["reviewer"])
    ids = {r["sha256"] for r in rows}
    if review["manifest"] != sp.digest() or review.get("independent") is not True:
        raise ValueError("Stale packet or missing reviewer attestation")
    if any(identity(r["annotator"]) == author for r in rows):
        raise ValueError("An annotator cannot review their own labels")
    records = review["records"]
    if not isinstance(records, dict) or set(records).difference(ids):
        raise ValueError("Unexpected review photo IDs")
    result = {}
    for row in rows:
        key = row["sha256"]
        if key not in records:
            result[key] = {"status": "pending"}
            continue
        boxes = records[key]
        if boxes is None:
            result[key] = {"status": "uncertain"}
            continue
        if not isinstance(boxes, dict) or set(boxes).difference(sp.CLASSES):
            raise ValueError("Unexpected review class")
        for coords in boxes.values():
            if (not isinstance(coords, list) or len(coords) != 4
                    or any(type(n) not in (float, int) for n in coords)
                    or not (0 <= coords[0] < coords[2] <= 1 and 0 <= coords[1] < coords[3] <= 1)):
                raise ValueError("Invalid review box")
        original = row["regions"]
        overlaps = {k: iou(original[k], boxes[k]) for k in original.keys() & boxes.keys()}
        agreed = original.keys() == boxes.keys() and all(v >= .5 for v in overlaps.values())
        result[key] = dict(status="agreed" if agreed else "disputed",
                           missing=sorted(original.keys()-boxes.keys()),
                           extra=sorted(boxes.keys()-original.keys()), iou=overlaps)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--review", type=Path, help="Compare a returned packet instead of creating one")
    args = parser.parse_args()
    _, rows = sp.load()
    if args.review:
        raw = args.review.read_bytes()
        review = read_review(raw)
        report = dict(manifest=sp.digest(), review_sha256=sha256(raw).hexdigest(),
                      reviewer=identity(review["reviewer"]), photos=compare(rows, review))
        with args.out.open("x") as stream:
            json.dump(report, stream, indent=2, sort_keys=True)
    else:
        packet(rows, args.out)


if __name__ == "__main__":
    main()
