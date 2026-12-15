"""Independent OCR cue check. A cue overlap can never approve a human label."""
from collections import Counter
import csv
from io import BytesIO, StringIO
import json
import re
import subprocess

from scripts import detector_dataset as base
from scripts import small_print as sp

CUES = {
    "mrp": re.compile(r"mrp|rs|inr|₹"),
    "net_quantity": re.compile(r"net|netwt|netweight|quantity|qty|\d+(?:ml|kg|g|gm|l)"),
    "date": re.compile(r"mfg|mfd|packed|pkd|pkg|manufactured"),
    "manufacturer": re.compile(r"manufactured|manufacturer|limited|ltd|pvt|packers"),
}


def read_cues(image):
    """Process the entire image without coordinates or any first-pass predictions."""
    image.thumbnail((1600, 1600))
    buf = BytesIO()
    image.save(buf, format="PNG")
    tsv = subprocess.run(["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "11", "tsv"],
                         input=buf.getvalue(), stdout=subprocess.PIPE, check=True, timeout=60).stdout
    for word in csv.DictReader(StringIO(tsv.decode()), delimiter="\t", quoting=csv.QUOTE_NONE):
        if float(word["conf"]) < 40:
            continue
        token = re.sub(r"[^a-z0-9₹]", "", word["text"].lower())
        for field, pattern in CUES.items():
            if pattern.fullmatch(token):
                x = (int(word["left"]) + int(word["width"])/2) / image.width
                y = (int(word["top"]) + int(word["height"])/2) / image.height
                yield field, x, y


def audit(regions, cues):
    result = {}
    for field in set(regions) | {c[0] for c in cues}:
        if field not in regions:
            result[field] = "unlabelled_cue"
            continue
        x, y, r, b = regions[field]
        points = [(u, v) for k, u, v in cues if k == field]
        if any(x <= u <= r and y <= v <= b for u, v in points):
            result[field] = "cue_inside"
        else:
            result[field] = "cue_outside" if points else "no_cue"
    return result


def main():
    _, rows = sp.load()
    engine = subprocess.check_output(["tesseract", "--version"], text=True).splitlines()[0]
    photos, totals = {}, Counter()
    for row in rows:
        with base.source(row) as image:
            cues = list(read_cues(image))
        checks = audit(row["regions"], cues)
        photos[row["sha256"]] = checks
        totals.update(checks.values())
    print(json.dumps(dict(manifest=sp.digest(), engine=engine, totals=totals, photos=photos),
                     sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
