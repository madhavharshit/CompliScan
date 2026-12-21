"""Build local visual descriptors from labelled development crops only."""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.logos import TEMPLATES, features
from scripts.product_benchmark import checked_photo


def build(folder, output):
    base = ROOT / "benchmarks" / "india"
    training = {row["product"]: row for name in ("identity-round1", "identity-round2")
                for row in json.loads((base / (name + ".json")).read_text()) if row["split"] == "dev"}
    labels, model = [], {}
    for code, brand, rect in json.loads((base / "logo-regions.json").read_text()):
        row = training[code]
        if row["expected"]["brand"] != brand:
            raise ValueError(f"Unexpected wordmark on {code}")
        source = checked_photo(row, folder)
        image = cv2.imread(str(source))
        h, w = image.shape[:2]
        x, y, right, bottom = np.rint(np.multiply(rect, [w, h, w, h])).astype(int)
        points, desc, _ = features(image[y:bottom, x:right], 220, 125)
        if len(points) < 6:
            raise ValueError(f"Insufficient detail on {code}")
        i = len(labels)
        labels.append(brand)
        model[f"p{i}"] = points
        model[f"d{i}"] = desc.astype(np.uint8)
    np.savez_compressed(output, labels=labels, **model)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Benchmark root containing images/")
    parser.add_argument("--output", type=Path, default=TEMPLATES)
    args = parser.parse_args()
    build(args.folder, args.output)
