"""Photo-local label identity. Never use a filename, brand list or catalogue as evidence."""
from __future__ import annotations

import re
from dataclasses import dataclass

from ..ocr import OCRBox
from .spatial import adjacent, evidence
from .validation import PLACEHOLDER

IDENTITY_KEYS = ("brand", "product_name", "flavour")

# Category words anchor the end of a title. Modifiers can continue it upwards.
# These patterns describe packaging vocabulary, not particular brands or SKUs.
CATEGORY = re.compile(
    r"\b(?:biscuits?|cookies?|crackers?|wafers?|chips|crisps|snacks?|sticks?|puffs?|"
    r"namkeen|sev|bhujia|dal|mix|noodles|pasta|rice|flour|atta|bread|cake|pie|"
    r"chocolates?|candy|bars?|oats|cereal|muesli|honey|butter|cheese|paneer|ghee|"
    r"milk|buttermilk|curd|yogh?urt|lassi|juice|water|soda|drink|tea|coffee|"
    r"oil|paste|sauce|ketchup|pickle|chutney|syrup|salt|sugar|spices?|"
    r"shampoo|conditioner|cleanser|soap|wash|lotion|cream|gel|toothpaste|"
    r"detergent|cleaner|powder|liquid|spray|towels?|tissues?|batteries)\b", re.I)
MODIFIER = re.compile(
    r"^(?:\d+[- ]minute|instant|whole|wheat|multigrain|fresh|pure|organic|refined|"
    r"extra|virgin|cold|pressed|full|skimmed|toned|pasteuri[sz]ed|cow|fruit|crispy|"
    r"potato|corn|soya|peanut|almond|tomato|coconut|sunflower|chocolate|"
    r"cream|dark|milk|vanilla|baked|salted|roasted|sweet|spicy|masala|green|"
    r"black|brown|energy|drinking|liquid|dish|hand|body|face|floor|laundry)\b", re.I)
TASTE = re.compile(
    r"(?:vanilla|chocolate|strawberry|mango|orange|lemon|lime|mint|banana|"
    r"pineapple|blueberry|butterscotch|caramel|masala|chilli|cheese|"
    r"sour cream (?:and|&) onion|salt (?:and|&) vinegar|barbecue|peri[- ]peri|"
    r"tangy tomato|classic salted|chilli lime|hot (?:and|&) spicy)", re.I)
NOISE = re.compile(
    r"₹|@|https?://|www\.|\b(?:mrp|rs\.?|inr|price|net\s*(?:wt|weight|qty|quantity|contents?)|"
    r"mfg|mfd|pkd|batch|lot|exp|expiry|best before|use by|date|barcode|"
    r"manufactur\w*|pack(?:ed|er|aging)|marketed|import\w*|address|pvt|ltd|"
    r"customer|consumer|care|helpline|contact|origin|made in|product of|fssai|"
    r"licence|license|nutrition\w*|ingredients?|calories|kcal|sodium|protein|"
    r"serving|vitamins?|fat|allergens?|contains|added|storage|store in|recycl\w*|warning|"
    r"free|offer|save|buy|bonus|off|new|improved|since|delicious|goodness|up\s*to|"
    r"the original|find out more|taste|only|quality|per\s*serve|choicest|"
    r"best\s*before|total\s*fat|carbohydrates?|energy\s*value|taxes|all rights)\b|"
    r"\d\s*(?:kg|mg|g|ml|l|pcs?)\b|\d{5,}", re.I)
LABEL = re.compile(r"\b(brand(?: name)?|product(?: name)?|name of (?:the )?product|flavou?r)\s*(?:[:=-]\s*|$)", re.I)
SUFFIX = re.compile(r"^(.+?)\s+flavou?r(?:ed)?$", re.I)
TRADEMARK = re.compile(r"^(.{2,32}?)[®™](?:\s+(.+))?$")


@dataclass(frozen=True)
class Reading:
    value: str
    box: OCRBox
    weight: float


def _height(box):
    return box.bbox[3] - box.bbox[1]


def _lines(boxes):
    """Group nearby words left to right, breaking at columns and separate labels."""
    rows = []
    for box in sorted(boxes, key=lambda b: (b.bbox[1], b.bbox[0])):
        h = _height(box)
        if box.confidence < .55 or h <= 0 or box.bbox[2] <= box.bbox[0] or not box.text.strip():
            continue
        if box.bbox[2] - box.bbox[0] < h and len(box.text) > 2:
            continue  # vertical side text may intersect a horizontal heading
        for row in reversed(rows):
            first = row[0]
            overlap = min(first.bbox[3], box.bbox[3]) - max(first.bbox[1], box.bbox[1])
            if overlap >= .6 * max(_height(first), h):
                row.append(box)
                break
        else:
            rows.append([box])
    for row in rows:
        group = []
        for box in sorted(row, key=lambda b: b.bbox[0]):
            if group:
                last = group[-1]
                gap = box.bbox[0] - last.bbox[2]
                if (not 0 <= gap <= 1.35 * min(_height(last), _height(box))
                        or NOISE.search(box.text) or NOISE.search(last.text)):
                    yield evidence(group)
                    group = []
            group.append(box)
        yield evidence(group)


def _usable(text):
    return (2 <= len(text) <= 64 and len(text.split()) <= 9
            and sum(ch.isalpha() for ch in text) >= 2
            and not (NOISE.search(text) or PLACEHOLDER.fullmatch(text))
            and not re.search(r"[:=|;,]|\bE\d{3}\b", text, re.I)
            and text.casefold() not in {"with", "flavour", "flavor", "brand", "tm"})


def _space_title(text):
    """Restore one lost space only for an unambiguous descriptor + known word."""
    def expand(word):
        if len(word) > 64 or CATEGORY.fullmatch(word) or MODIFIER.fullmatch(word):
            return word
        splits = [i for i in range(3, len(word)-1)
                  if MODIFIER.fullmatch(word[:i]) and
                  (CATEGORY.fullmatch(word[i:]) or MODIFIER.fullmatch(word[i:]))]
        if len(splits) != 1:
            return word
        i = splits[0]
        return word[:i] + " " + word[i:]

    return " ".join(expand(word) for word in text.split())


def _stacked(top, bottom):
    h = _height(bottom)
    left, y, right, edge = top.bbox
    x, start, end, _ = bottom.bbox
    overlap = min(end, right) - max(left, x)
    return (.45 * h <= edge - y <= 2.4 * h and -.5 * h <= start - edge <= .85 * h
            and overlap >= .55 * min(right - left, end - x))


def _title(titles):
    """Build in reading order around a category or a dominant display line."""
    def rank(i):
        text, box = titles[i]
        score = _height(box) * box.confidence * min(1, len(text) / 5)
        if not CATEGORY.search(text):
            return score
        # A smaller category below a large modifier completes the same title.
        for prefix, above in reversed(titles[:i]):
            if _stacked(above, box) and MODIFIER.match(prefix):
                score = max(score, _height(above) * min(box.confidence, above.confidence))
                break
        return score * 2.3

    index = max(range(len(titles)), key=rank)
    text, anchor = titles[index]
    parts = [anchor]
    # The largest word can be in the middle. Small intervening logos and
    # side columns must not interrupt aligned lines in the same heading.
    for prefix, box in reversed(titles[:index]):
        if not _stacked(box, parts[0]):
            continue
        if not MODIFIER.match(prefix) and (len(text.split()) > 1 or
                _height(box) > 1.3 * _height(parts[0]) or CATEGORY.search(prefix)
                or _height(box) < .65 * _height(parts[0])):
            break
        if not _usable(prefix + " " + text):
            break
        text = prefix + " " + text
        parts.insert(0, box)
        if len(parts) >= 4:
            break
    for suffix, box in titles[index + 1:]:
        if len(parts) >= 4 or (CATEGORY.search(text) and not MODIFIER.fullmatch(text)):
            break
        if not _stacked(parts[-1], box):
            continue
        if not _usable(text + " " + suffix) or TASTE.fullmatch(suffix):
            break
        if _height(box) < .65 * _height(parts[-1]) and not CATEGORY.search(suffix):
            break
        text += " " + suffix
        parts.append(box)
    return text, evidence(parts), _height(parts[0])


def _key(label):
    name = label.casefold()
    if name.startswith("brand"):
        return "brand"
    return "flavour" if name.startswith("flav") else "product_name"


def _split_flavour(text):
    """Separate a marked or delimited variant, retaining integral product words."""
    parts = re.split(r"\s+[-–—]\s+|\s*[|•]\s*", text, maxsplit=1)
    if len(parts) == 2 and _usable(parts[0]):
        suffix = SUFFIX.fullmatch(parts[1])
        if suffix or TASTE.fullmatch(parts[1]):
            return parts[0], suffix[1] if suffix else parts[1]
    return text, None


def _read_photo(boxes):
    lines = list(_lines(boxes))
    found = {}
    titles = []

    def remember(key, value, box, weight):
        value = value.strip(" .,-–")
        if not _usable(value):
            return
        previous = found.get(key)
        if not previous or weight * box.confidence > previous.weight * previous.box.confidence:
            found[key] = Reading(value, box, weight)

    skip = set()
    in_ingredients = False
    for index, line in enumerate(lines):
        if index in skip:
            continue
        text = " ".join(line.text.split())
        # An ingredients paragraph is never a continuation of its heading.
        if re.match(r"^ingredients?\s*:", text, re.I):
            in_ingredients = True
            continue
        if in_ingredients and not LABEL.match(text):
            continue
        text, variant = _split_flavour(text)
        if variant:
            remember("flavour", variant, line, .86)
        flavour = SUFFIX.fullmatch(text)
        if flavour and not LABEL.match(text) and _usable(flavour[1]):
            remember("flavour", flavour[1], line, .9)
            continue
        tags = list(LABEL.finditer(text))
        if tags:
            for i, tag in enumerate(tags):
                end = tags[i + 1].start() if i + 1 < len(tags) else len(text)
                value = text[tag.end():end].strip()
                source = line
                if not value and index + 1 < len(lines):
                    other = lines[index + 1]
                    if adjacent(line, other) and _usable(other.text):
                        value, source = other.text, evidence([line, other])
                        skip.add(index + 1)
                key = _key(tag[1])
                if key == "product_name":
                    value, variant = _split_flavour(value)
                    if variant:
                        remember("flavour", variant, source, .86)
                    # Continue a labelled title only over adjacent descriptive rows.
                    for j in range(index + 1, min(index + 4, len(lines))):
                        if j in skip:
                            continue
                        other = lines[j]
                        if (not value or CATEGORY.search(value) or not _stacked(lines[j-1], other)
                                or not (MODIFIER.match(other.text) or CATEGORY.search(other.text))
                                or not _usable(value + " " + other.text) or SUFFIX.fullmatch(other.text)):
                            break
                        value += " " + other.text
                        source = evidence([source, other])
                        skip.add(j)
                remember(key, _space_title(value) if key == "product_name" else value, source, .95)
            continue
        mark = TRADEMARK.fullmatch(text)
        if mark:
            remember("brand", mark[1], line, .88)
            text = mark[2] or ""
        if not _usable(text) or line.bbox[2] - line.bbox[0] < _height(line):
            continue
        titles.append((_space_title(text), line))

    first_height = None
    if titles and "product_name" not in found:
        text, source, first_height = _title(titles)
        if CATEGORY.search(text) or (len(text) >= 4 and text.casefold() != "energy"):
            remember("product_name", text, source, .8 if CATEGORY.search(text) else .68)

    product = found.get("product_name")
    if product:
        for text, box in titles:
            h = first_height or _height(product.box)
            gap = product.box.bbox[1] - box.bbox[3]
            center = (box.bbox[0] + box.bbox[2]) / 2
            if (-.15*h <= gap <= 2*h and product.box.bbox[0] <= center <= product.box.bbox[2]
                    and .22*h <= _height(box) and box.confidence >= .8 and len(text.split()) <= 2
                    and not (CATEGORY.search(text) or MODIFIER.match(text) or TASTE.fullmatch(text))):
                remember("brand", text, box, .67)
            if (box.bbox[1] >= product.box.bbox[3] and TASTE.fullmatch(text)
                    and adjacent(product.box, box)):
                remember("flavour", text, box, .72)
    return found


def recognize_identity(boxes):
    """Return a coherent set of readings from just one photograph."""
    photos = {}
    for box in boxes:
        photos.setdefault(box.image_id, []).append(box)
    return max((_read_photo(group) for group in photos.values()),
               key=lambda result: (bool(result.get("product_name")), len(result)), default={})


def identity_rank(fields, view):
    """Prefer a readable title from a front view over unrelated back-panel text."""
    title = fields.get("product_name") or {}
    confidence = title.get("confidence", 0)
    supplemental = sum(fields.get(k, {}).get("confidence", 0) for k in ("brand", "flavour"))
    detected = bool(title.get("detected"))
    return (detected, confidence >= .55, detected or supplemental > 0,
            view == "front", confidence, supplemental)
