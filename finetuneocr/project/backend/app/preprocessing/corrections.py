"""Bounded corrections for one optional OCR pass. Matrices map input to output."""
import math

import cv2
import numpy as np


def rectify(frame):
    """Accept only a large, asymmetric convex panel with four distinct corners."""
    height, width = frame.shape[:2]
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 40, 120)
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:4]:
        if cv2.contourArea(contour) < width * height * .32:
            break
        quad = cv2.approxPolyDP(contour, .018 * cv2.arcLength(contour, True), True)
        if len(quad) != 4 or not cv2.isContourConvex(quad):
            continue
        points = quad.reshape(4, 2).astype(np.float32)
        sums, diff = points.sum(axis=1), points[:, 0] - points[:, 1]
        order = [sums.argmin(), diff.argmax(), sums.argmax(), diff.argmin()]
        if len(set(order)) != 4:
            continue
        source = points[order]
        edges = np.roll(source, -1, axis=0) - source
        lengths = np.linalg.norm(edges, axis=1)
        unit = edges / lengths[:, None]
        if min(lengths) < 64 or np.max(np.abs((unit * np.roll(unit, 1, axis=0)).sum(axis=1))) > .72:
            continue
        ratios = lengths[:2] / lengths[2:]
        taper = max(np.maximum(ratios, 1 / ratios))
        if not 1.055 <= taper <= 2.2:
            continue
        w, h = np.rint(np.maximum(lengths[:2], lengths[2:])).astype(int)
        target = np.float32([[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]])
        matrix = cv2.getPerspectiveTransform(source, target)
        return cv2.warpPerspective(frame, matrix, (int(w), int(h))), matrix
    return frame, np.eye(3)


def lighting(frame):
    """Compress isolated highlights and increase local contrast on faint print."""
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    light = lab[:, :, 0]
    h, w = light.shape
    steps = []
    # Exclude the page background and small white letters. Only feather a
    # bright patch with a darker neighbourhood, never synthesize covered text.
    hot = (light >= 246).astype(np.uint8)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(hot)
    mask = np.zeros_like(light, dtype=np.float32)
    for idx in np.argsort(stats[1:, cv2.CC_STAT_AREA])[::-1][:8] + 1:
        x, y, width, height, area = stats[idx]
        if not .001 <= area / light.size <= .18 or min(width, height) < 8:
            continue
        if area < .4 * width * height or x == 0 or y == 0 or x+width >= w or y+height >= h:
            continue
        pad = max(6, min(width, height) // 3)
        window = np.s_[max(0, y-pad):y+height+pad, max(0, x-pad):x+width+pad]
        component = labels[window] == idx
        neighbours = light[window][~component]
        if neighbours.size:
            background = float(np.median(neighbours))
            peak = float(np.median(light[window][component]))
            if peak - background >= 16:
                mask[window][component] = min(.28, .8 * (peak - background) / peak)
    if mask.any():
        # A smooth gain across the whole highlight preserves stroke polarity.
        radius = max(3, min(h, w) // 60)
        gain = cv2.GaussianBlur(mask, (0, 0), radius)
        light = np.rint(light * (1 - gain)).astype(np.uint8)
        steps.append("glare")
    # Ignore uniform margins and measure contrast in tiles containing detail.
    tiles = [tile for row in np.array_split(light, 6) for tile in np.array_split(row, 6, axis=1)]
    deviations = np.array([tile.std() for tile in tiles])
    detail = deviations[deviations > 3]
    # A single reflection on an otherwise flat surface has no print to enhance.
    if detail.size and np.median(detail) < 45 and np.mean(cv2.Canny(light, 15, 45) > 0) > .003:
        clip = float(np.clip(3 - np.median(detail) / 25, 1.3, 2.8))
        enhanced = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8)).apply(light)
        light = cv2.addWeighted(enhanced, .8, light, .2, 0)
        steps.append("contrast")
    if not steps:
        return frame, steps
    lab[:, :, 0] = light
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR), steps


def _baseline(lines):
    """Find the dominant text axis modulo 180 degrees, rejecting mixed layouts."""
    vectors = []
    for line in lines:
        sides = np.roll(line, -1, axis=0) - line
        lengths = np.linalg.norm(sides, axis=1)
        longest = int(lengths.argmax())
        if lengths[longest] < max(30, 2.2 * lengths[(longest+1) % 4]):
            continue
        x, y = sides[longest]
        vectors.append((complex(x, y) / lengths[longest]) ** 2)
    if len(vectors) < 2 or abs(np.mean(vectors)) < .75:
        return 0.
    angle = math.degrees(np.angle(np.mean(vectors))) / 2
    if abs(angle) < 1.5:
        return 0.
    return math.copysign(90., angle) if abs(angle) > 88.5 else angle


def _rotate(frame, angle):
    h, w = frame.shape[:2]
    if not angle:
        return frame, np.eye(3)
    affine = cv2.getRotationMatrix2D(((w-1)/2, (h-1)/2), angle, 1.)
    width, height = np.rint(np.abs(affine[:, :2]) @ [w, h]).astype(int)
    affine[:, 2] += [(width-w)/2, (height-h)/2]
    rotated = cv2.warpAffine(frame, affine, (int(width), int(height)), borderMode=cv2.BORDER_REPLICATE)
    return rotated, np.vstack([affine, [0., 0., 1.]])


def orient(frame, lines, classify):
    """Align baselines first, then vote on the upright direction of long lines."""
    lines = np.asarray(lines, dtype=np.float32).reshape(-1, 4, 2)
    angle = _baseline(lines)
    rotated, matrix = _rotate(frame, angle)
    height, width = rotated.shape[:2]
    votes = []
    if len(lines):
        aligned = cv2.perspectiveTransform(lines, matrix)
        for line in sorted(aligned, key=lambda p: np.ptp(p[:, 0]), reverse=True):
            x, y = np.maximum(0, np.floor(line.min(axis=0)).astype(int))
            r, b = np.minimum([width, height], np.ceil(line.max(axis=0)).astype(int))
            if b-y >= 10 and r-x >= 2.2 * (b-y):
                votes.append(classify(rotated[y:b, x:r]))
            if len(votes) == 5:
                break
    inverted = sum(label == "180" and score >= .9 for label, score in votes)
    if inverted >= 2 and inverted > len(votes) / 2:
        rotated, flip = _rotate(rotated, 180)
        matrix = flip @ matrix
        angle += 180
    return rotated, matrix, round((angle + 180) % 360 - 180, 2)


def prepare(frame, engine):
    panel, perspective = rectify(frame)
    enhanced, steps = lighting(panel)
    if panel is not frame:
        steps.insert(0, "perspective")
    aligned, rotation, angle = orient(enhanced, engine.text_lines(enhanced), engine.direction)
    if angle:
        steps.append("orientation")
    height, width = aligned.shape[:2]
    return aligned, {"steps": steps, "rotation_degrees": angle, "size": [width, height],
                     "inverse": np.linalg.inv(rotation @ perspective).tolist()}
