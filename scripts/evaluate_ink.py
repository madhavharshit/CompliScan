"""Paired, checksum-pinned stamp evaluation on product-disjoint photographs."""
import argparse
from collections import Counter
import hashlib
import json
import re
from statistics import median
import sys
from time import perf_counter

from app import ink, tiles
from app.declarations.validation import normalized_date
from scripts import evaluate_tiles as baseline

MANIFEST = baseline.dataset.LABELS / "ink.json"
ROLES = ("date", "expiry")


def validate(rows):
    # Reuse all the prior product/hash exclusions, then exclude the tile holdout too.
    baseline.validate([dict(row, expected={"date": row["date"]}, stamp=[]) for row in rows])
    previous = json.loads(baseline.MANIFEST.read_bytes())
    products = {row["product"] for row in previous}
    hashes = {row["sha256"] for row in previous}
    for row in rows:
        panel = row["panel"]
        if row["product"] in products or row["sha256"] in hashes:
            raise ValueError("Reused benchmark product or photo")
        products.add(row["product"])
        if (bool(panel) != any(row[k] for k in ROLES)
                or any(row[k] is not None and not normalized_date(row[k]) for k in ROLES)
                or (panel is not None and (len(panel) != 4 or not all(
                    0 <= panel[i] < panel[i+2] <= 1 for i in (0, 1))))):
            raise ValueError("Invalid stamp labels")


def localized(rect, panel, shape):
    if not rect:
        return False
    h, w = shape[:2]
    x, y, r, b = [v / (w if i % 2 == 0 else h) for i, v in enumerate(rect)]
    l, t, u, v = panel
    overlap = max(0, min(u, r)-max(l, x)) * max(0, min(v, b)-max(t, y))
    return (r-x)*(b-y) <= .5 and overlap >= .5*(u-l)*(v-t)


def evaluate(rows, fetch=False):
    validate(rows)
    if not re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):[0-9]+", baseline.FINETUNEOCR_URL):
        raise ValueError("Live scoring requires a local OCR service")
    cases, durations, extras = [], [], []
    totals = {mode: {key: Counter() for key in ROLES} for mode in ("tiles", "roles", "enhanced")}
    for row in rows:
        name = row["product"] + "-" + row["photo"]
        print(name, file=sys.stderr, flush=True)
        pixels = baseline.decode_upload(baseline.dataset._verified_bytes(row, fetch))
        fields, photo, seconds, extra = baseline.capture(pixels, name)
        durations.append(seconds+extra)
        fields, _ = tiles.apply_tiles(fields, photo)
        parsed = ink.apply_ink(fields, dict(photo, ink_regions={}, ink_boxes={}))
        start = perf_counter()
        photo.update(ink.capture_ink(pixels, photo))
        enhanced = ink.apply_ink(fields, photo)
        extras.append(perf_counter()-start)
        plans = photo["ink_regions"]
        if plans.keys() != photo["ink_boxes"].keys():
            raise RuntimeError("Incomplete ink run")
        case = dict(id=name, reads=len(plans))
        if row["panel"]:
            case["localized"] = localized(plans.get("0", {}).get("bbox"), row["panel"], pixels.shape)
        for mode, (result, audit) in zip(totals, ((fields, {}), parsed, enhanced)):
            expires = audit.get("expiry", [])
            expiry = expires[0]["value"] if len(expires) == 1 and audit["status"] != "ambiguous" else None
            case[mode] = dict(date=result["date"]["value"], expiry=expiry, status=audit.get("status"))
            for role in ROLES:
                observed, expected = case[mode][role], row[role]
                if observed is None:
                    status = "missed" if expected else "correct_absence"
                elif expected is None:
                    status = "false_positive"
                else:
                    status = "exact" if normalized_date(observed) == normalized_date(expected) else "wrong"
                totals[mode][role][status] += 1
        cases.append(case)
    return dict(products=len(rows), panels=sum("localized" in c for c in cases),
                localized=sum(c.get("localized", False) for c in cases),
                reads=sum(c["reads"] for c in cases), median_baseline_s=round(median(durations), 3),
                median_extra_s=round(median(extras), 3), totals=totals, cases=cases)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    data = MANIFEST.read_bytes()
    report = evaluate(json.loads(data), args.fetch)
    report["manifest_sha256"] = hashlib.sha256(data).hexdigest()
    print(json.dumps(report, indent=2))
