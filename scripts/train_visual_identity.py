"""Fit three regularised line classifiers from the public development manifests."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.declarations.identity import IDENTITY_KEYS
from app.identity_support import _key
from app.ocr import decode_upload
from app.visual_identity import MODEL, VERSION, examples

DATA = ROOT / "benchmarks/india"


def training_rows():
    for name in ("identity-round1", "identity-round2", "identity-fronts/development"):
        yield from json.loads((DATA / (name + ".json")).read_text())
    for row in json.loads((DATA / "identity-release/development.json").read_text()):
        for photo in row["photos"]:
            if photo["view"] == "front":
                yield dict(product=row["code"], image=row["code"] + "-" + photo["source"].split("/")[-1],
                           expected=row["expected"], sha256=photo["sha256"])


def collect(folder, rows):
    from app.config import CLOUD_APP
    from app.finetuneocr import recognize_image
    from app.preview import recognize_reduced
    if not CLOUD_APP:
        raise ValueError("Use COMPLISCAN_CLOUD_APP=1 with local embedded OCR")
    for row in rows:
        data = (folder / row["image"]).read_bytes()
        frame = decode_upload(data)
        boxes = recognize_image(frame, "capture.jpg", "photo")
        preview, size = recognize_reduced(frame, "photo")
        yield from observations(row, sha256(data).hexdigest(), examples(frame, boxes, preview, size))


def observations(row, digest, candidates):
    expected = row["expected"]
    for text, _, _, features in candidates:
        # -1 masks unknown labels. Explicitly absent flavours supply negatives.
        labels = [int(_key(expected[k]) == _key(text)) if k in expected else -1 for k in IDENTITY_KEYS]
        yield row["product"], digest, features.round(6), labels


def fit(x, y, groups):
    """Newton updates for weighted logistic loss with an unpenalised intercept."""
    if set(np.unique(y)) != {0, 1}:
        raise ValueError("Each role requires positive and negative examples")
    counts = Counter(groups)
    scale = np.array([1 / counts[g] for g in groups])
    scale *= len(scale) / scale.sum()
    center = np.average(x, axis=0, weights=scale)
    spread = np.maximum(.05, np.sqrt(np.average((x - center)**2, axis=0, weights=scale)))
    design = np.column_stack((np.ones(len(x)), (x - center) / spread))
    coef = np.zeros(design.shape[1])
    regularizer = np.diag([0.] + [8.] * x.shape[1])
    for _ in range(40):
        p = 1 / (1 + np.exp(-np.clip(design @ coef, -40, 40)))
        gradient = design.T @ (scale * (p - y)) + regularizer @ coef
        hessian = design.T @ ((scale * p * (1-p))[:, None] * design) + regularizer
        step = np.linalg.solve(hessian, gradient)
        coef -= step
        if np.max(np.abs(step)) < 1e-8:
            break
    coef[1:] /= spread
    coef[0] -= coef[1:] @ center
    return coef


def train(samples):
    codes, digests, features, targets = map(np.asarray, zip(*samples))
    columns = []
    positives = {}
    for index, key in enumerate(IDENTITY_KEYS):
        known = targets[:, index] >= 0
        y = targets[known, index]
        positives[key] = int(y.sum())
        columns.append(fit(features[known], y, codes[known]))
    return dict(version=VERSION, roles=list(IDENTITY_KEYS), products=len(set(codes)),
                photos=len(set(digests)), lines=len(samples), positives=positives,
                weights=np.column_stack(columns).round(8).tolist())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", type=Path, help="Directory of browser-prepared public JPGs")
    parser.add_argument("--output", type=Path, default=MODEL)
    args = parser.parse_args()
    params = train(list(collect(args.images, training_rows())))
    print({k: v for k, v in params.items() if k != "weights"})
    args.output.write_text(json.dumps(params, indent=2) + "\n")


if __name__ == "__main__":
    main()
