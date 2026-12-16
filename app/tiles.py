"""Bounded rereads from the original pixels of a single photograph."""
import cv2

from .adaptive import comparable, project
from .declarations.stamps import candidates, competing_dates
from .preview import recognize_reduced

TARGETS = ("mrp", "net_quantity", "date")


def tile_rects(width, height):
    """Cover the image with overlap, including a fifth read across the seams."""
    if min(width, height) < 128 or max(width, height) < 640:
        return []
    if max(width, height) >= 2 * min(width, height):
        # Use overlapping strips for long labels, keeping the short axis intact.
        length = max(width, height)
        span = round(.44 * length)
        starts = (0, (length - span) // 2, length - span)
        return [[x, 0, x + span, height] if width > height else [0, x, width, x + span]
                for x in starts]
    w, h = round(.6 * width), round(.6 * height)
    return [[x, y, x + w, y + h] for x, y in (
        (0, 0), (width - w, 0), (0, height - h), (width - w, height - h),
        ((width - w) // 2, (height - h) // 2))]


def _enhance(crop):
    # Bound contrast processing even on large phone uploads. The service
    # applies its own resize, so preserve fine strokes up to the preview limit.
    scale = min(2, 1280 / max(crop.shape[:2]))
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, None, fx=scale, fy=scale,
                      interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    sharp = cv2.addWeighted(gray, 1.5, cv2.GaussianBlur(gray, (0, 0), 1), -.5, 0)
    return cv2.cvtColor(sharp, cv2.COLOR_GRAY2BGR)


def capture_tiles(image, image_id, fields):
    """Only reread missing targets. A service outage costs one failed call."""
    plans, raw = {}, {}
    if all(fields[key]["detected"] for key in TARGETS):
        return {"tiles": {}, "tile_boxes": {}} if competing_dates(fields["date"]) else {}
    for index, rect in enumerate(tile_rects(*image.shape[1::-1])):
        x, y, r, b = rect
        name = str(index)
        plan = plans[name] = {"bbox": rect}
        try:
            boxes, size = recognize_reduced(_enhance(image[y:b, x:r]), image_id)
            raw[name] = boxes
            plan["size"] = list(size)
        except RuntimeError:
            plan["status"] = "unavailable"
            break
        except (ValueError, OSError, cv2.error):
            plan["status"] = "unavailable"
    return {"tiles": plans, "tile_boxes": raw}


def _usable(box, image_id, size, rect, original):
    # A digit cut by an internal seam can still receive high confidence.
    x, y, r, b = box.bbox
    w, h = size
    if box.image_id != image_id or not (0 <= x < r <= w and 0 <= y < b <= h):
        return False
    margin = max(3, (b-y) // 5)
    return all(distance >= margin or edge == outer
               for distance, edge, outer in zip((x, y, w-r, h-b), rect, (0, 0, *original)))


def _observations(photo, keys):
    original = (photo["quality"]["width"], photo["quality"]["height"])
    passes = {"full": dict(size=original, bbox=[0, 0, *original]), **photo["tiles"]}
    for name, plan in passes.items():
        if "size" not in plan:
            continue
        rect, size = plan["bbox"], plan["size"]
        raw = photo["boxes"] if name == "full" else photo["tile_boxes"][name]
        boxes = [box for box in raw if _usable(box, photo["image_id"], size, rect, original)]
        x, y, r, b = rect
        for key, reading in candidates(boxes, keys):
            local = project(reading["bbox"], (r-x, b-y), size)
            if local[2] <= local[0] or local[3] <= local[1]:
                continue
            mapped = [v + origin for v, origin in zip(local, (x, y, x, y))]
            yield key, dict(reading, bbox=mapped, tile=name)


def apply_tiles(fields, photo):
    """Only fill gaps. Overlapping reads never vote, add stickers or certify a field."""
    if "tiles" not in photo:
        return fields, {}
    selected, audit = dict(fields), {}
    dates = competing_dates(fields["date"])
    if dates:
        selected["date"] = dict(fields["date"], ocr_disputed=True)
        audit["date"] = dict(status="multiple_dates", selected=False, values=dates)
    missing = [k for k in TARGETS if not fields[k]["detected"] and not fields[k].get("officer_verified")]
    if not missing:
        return selected, audit
    grouped = {k: {} for k in missing}
    for key, reading in _observations(photo, missing):
        token = comparable(key, reading["value"])
        prior = grouped[key].get(token)
        if not prior or reading["confidence"] > prior["confidence"]:
            grouped[key][token] = reading
    for key, unique in grouped.items():
        if not unique:
            continue
        options = list(unique.values())
        if len(options) > 1:
            audit[key] = dict(status="disagree", selected=False, candidates=options)
            selected[key] = dict(fields[key], ocr_status="disagree", ocr_disputed=True)
            continue
        candidate = options[0]
        audit[key] = dict(status="small_print_only", selected=True, candidate=candidate)
        source = "stamp" if candidate["tile"] == "full" else "tile"
        selected[key] = dict(candidate, ocr_status="small_print_only", ocr_source=source)
        if key == "mrp":
            selected[key]["full_mrp"] = None
    return selected, audit
