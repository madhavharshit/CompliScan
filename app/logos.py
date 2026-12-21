"""Local wordmark matching. A geometric match is a review hint, never OCR text."""
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

TEMPLATES = Path(__file__).with_name("wordmarks.npz")


def features(image, limit, count):
    height, width = image.shape[:2]
    scale = min(1., limit / max(width, height))
    small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    keys, descriptors = cv2.SIFT_create(nfeatures=count, contrastThreshold=.035).detectAndCompute(gray, None)
    return np.array([k.pt for k in keys], dtype=np.float32), descriptors, scale


def _root(descriptors):
    """RootSIFT downweights unusually strong gradients on reflective print."""
    return np.sqrt(descriptors / np.maximum(descriptors.sum(axis=1, keepdims=True), 1.))


@lru_cache(maxsize=2)
def _templates(root=False):
    if root:
        return [(label, points, _root(desc)) for label, points, desc in _templates()]
    with np.load(TEMPLATES, allow_pickle=False) as model:
        return [(str(label), model[f"p{i}"], model[f"d{i}"].astype(np.float32))
                for i, label in enumerate(model["labels"])]


def _match(points, descriptors, scene, matcher):
    pairs = matcher.knnMatch(descriptors, k=2)
    good = [(a.queryIdx, a.trainIdx) for a, b in pairs if a.distance < .72 * b.distance]
    if len(good) < 6:
        return None
    left, right = np.array(good).T
    if len(set(right)) < 6:
        return None
    # A similarity transform rejects repeated lettering and unrelated graphics.
    matrix, mask = cv2.estimateAffinePartial2D(points[left], scene[right],
                                               ransacReprojThreshold=3., maxIters=200)
    if matrix is None:
        return None
    keep = mask.ravel().astype(bool)
    hits = len(set(right[keep]))
    if hits < 6 or hits < len(good) * .6:
        return None
    matched = points[left[keep]]
    if np.min(np.ptp(matched, axis=0)) < 4 or np.ptp(matched[:, 0]) < .25 * np.ptp(points[:, 0]):
        return None
    projected = cv2.transform(points[None], matrix)[0]
    return hits, np.concatenate([projected.min(axis=0), projected.max(axis=0)])


def _candidates(image, *, fine=False):
    scene, descriptors, scale = features(image, 860, 1200) if fine else features(image, 680, 900)
    if len(scene) < 6:
        return {}
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    matcher.add([_root(descriptors) if fine else descriptors])
    candidates = {}
    for label, points, template in _templates(fine):
        match = _match(points, template, scene, matcher)
        if match and match[0] > candidates.get(label, (0,))[0]:
            hits, rect = match
            candidates[label] = hits, rect / scale
    return candidates


def wordmark(image, *, front=False):
    """Retry small front logos at a finer scale only if there was no match."""
    try:
        candidates = _candidates(image)
        if not candidates and front and max(image.shape[:2]) > 680:
            candidates = _candidates(image, fine=True)
        if len(candidates) != 1:
            return None
        label, (hits, rect) = candidates.popitem()
        h, w = image.shape[:2]
        box = np.clip(np.rint(rect).astype(int), 0, [w, h, w, h]).tolist()
        if box[2] - box[0] >= 12 and box[3] - box[1] >= 6:
            return {"brand": label, "bbox": box, "inliers": hits}
    except (OSError, cv2.error, ValueError, KeyError):
        # Keep OCR available even if an optional template cannot be loaded.
        return None
    return None
