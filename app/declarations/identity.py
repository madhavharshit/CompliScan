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
    r"popcorn|chikki|soup|mayonnaise|mayo|vinegar|jam|jelly|spread|dressing|"
    r"rolls?|cola|nectar|shake|milkshake|lemonade|beans?|lentils?|nuts?(?!&)|"
    r"shampoo|conditioner|cleanser|soap|wash|lotion|cream|gel|toothpaste|"
    r"detergent|cleaner|powder|liquid|spray|towels?|tissues?|batteries)\b", re.I)
MODIFIER = re.compile(
    r"^(?:\d+[- ]minute|instant|whole|wheat|multigrain|fresh|pure|organic|refined|"
    r"extra|virgin|cold|pressed|full|skimmed|toned|pasteuri[sz]ed|cow|fruit|crispy|"
    r"potato|corn|soya|peanut|almond|tomato|coconut|sunflower|chocolate|"
    r"cream|dark|milk|vanilla|baked|salted|roasted|sweet|spicy|masala|green|"
    r"black|brown|energy|drinking|liquid|dish|hand|body|face|floor|laundry|"
    r"oat|glucose|cashew|choco|cocoa|digestive|rock|iodi[sz]ed|club|"
    r"apple|orange|mango|grape|lemon|lime|mixed|natural|crunchy|veg|"
    r"high(?: protein)?|wholegrain|sparkling|mineral|sour|granulated|spiced|"
    r"tender|ginger|garlic|badam|millet|aloo|chana|besan|malai|doodh|"
    r"turmeric|red|chilli|coriander|whey|basmati|cane|cooking)\b", re.I)
TASTE = re.compile(
    r"(?:vanilla|chocolate|strawberry|mango|orange|lemon|lime|mint|banana|"
    r"pineapple|blueberry|butterscotch|caramel|masala|chilli|cheese|"
    r"salt (?:and|&) vinegar|barbecue|peri[- ]peri|"
    r"tangy tomato|classic salted|chilli lime|hot (?:and|&) spicy|"
    r"(?:sour )?cream (?:and|&) onion|pepper|pudina|ginger|garlic|"
    r"honey lemon|choco(?: chip)?|chile limon|lemon[- ]lime|mixed berries|"
    r"pudina twist|masala munch|sweet (?:and|&) spicy)", re.I)
NOISE = re.compile(
    r"₹|@|https?://|www\.|\b(?:mrp|rs\.?|inr|price|net\s*(?:wt|weight|qty|quantity|contents?)|"
    r"mfg|mfd|pkd|batch|lot|exp|expiry|best before|use by|date|barcode|"
    r"manufactur\w*|pack(?:ed|er|aging)|marketed|import\w*|address|pvt|ltd|"
    r"customer|consumer|care|helpline|contact|origin|made in|product of|fssai|"
    r"licence|license|nutrition\w*|ingredients?|calories|kcal|sodium|sugars|proteins|"
    r"protein(?!\s+(?:bars?|oats|shake|powder|drink)\b)|"
    r"serving|vitamins?|fat|allergens?|contains|added|storage|store in|recycl\w*|warning|"
    r"free|offer|save|buy|bonus|off|new|improved|since|delicious|goodness|up\s*to|"
    r"the original|find out more|taste|only|quality|per\s*serve|choicest|"
    r"best\s*before|total\s*fat|carbohydrates?|energy\s*value|taxes|all rights|"
    r"tasty|shot on|made\s*with|fortified|enriched|illustration|"
    r"reg(?:istered|d\.?)\s*office|industrial\s*(?:estate|area)|plot\s*no|"
    r"district|colony|pincode|postal\s*code|ssai|"
    r"ready to serve|artificial|preservatives?|trans\s*fat|brand\s*owner|caloric)\b|"
    r"\b(?:contains|ingredients|manufactured|address|perserve)[a-z]{3,}|\d+\s*%(?!\s*whole\b)|"
    r"\b\d+[-/]\d+[-/]\d+|\d\s*(?:kg|mg|g|ml|l|pcs?|kcal|kj)\b|\d{5,}", re.I)
LABEL = re.compile(r"\b(brand(?: name)?|product(?: name)?|name of (?:the )?(?:product|commodity)|"
                   r"generic name|flavou?r)\s*(?:[:=-]\s*|$)", re.I)
SUFFIX = re.compile(r"^(.+?)\s+flavou?r(?:ed)?$", re.I)
TRADEMARK = re.compile(r"^(.{2,32}?)[®™]\s*(.*)$")
PACK_SIZE = re.compile(r"\s+(?:net\s*(?:wt|qty|weight|quantity)\.?\s*:?\s*)?"
                       r"\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l)\.?$", re.I)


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
                size = min(_height(last), _height(box))
                if (not -.24 * size <= gap <= 1.35 * size
                        or max(_height(last), _height(box)) > 1.7 * size
                        or (last.text.casefold() == "high" and not box.text.lower().startswith("protein"))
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
            and text.casefold() not in {"with", "flavour", "flavor", "brand", "tm", "extra",
                                        "good for", "great for", "no.1", "saver", "super"})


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
    minimum = .32 if MODIFIER.match(top.text) else .45
    return (minimum * h <= edge - y <= 2.5 * h and -.5 * h <= start - edge <= .85 * h
            and overlap >= .55 * min(right - left, end - x))


def _title(titles):
    """Build in reading order around a category or a dominant display line."""
    def rank(i):
        text, box = titles[i]
        score = _height(box) * box.confidence * min(1, len(text) / 5)
        if not CATEGORY.search(text):
            return score
        # A smaller category below a large modifier completes the same title.
        descriptive = len(text.split()) > 1
        for prefix, above in reversed(titles[:i]):
            if _stacked(above, box) and MODIFIER.match(prefix):
                score = max(score, _height(above) * min(box.confidence, above.confidence))
                descriptive = True
                break
        return score * (3.6 if descriptive else 2.3)

    index = max(range(len(titles)), key=rank)
    text, anchor = titles[index]
    parts = [anchor]
    # The largest word can be in the middle. Small intervening logos and
    # side columns must not interrupt aligned lines in the same heading.
    for prefix, box in reversed(titles[:index]):
        if not _stacked(box, parts[0]):
            continue
        if not MODIFIER.match(prefix) and (len(text.split()) > 1 or
                parts[0].bbox[1] - box.bbox[3] > .45 * _height(parts[0]) or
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
    # "Chips Tangy Tomato Flavour" and "Vanilla Flavoured Milk" have
    # explicit separators. An unmarked "Chocolate Milk" stays intact.
    marked = re.fullmatch(r"(.+?)\s+flavou?red\s+(.+)", text, re.I)
    if marked and TASTE.fullmatch(marked[1]) and CATEGORY.search(marked[2]):
        return marked[2], marked[1]
    suffix = SUFFIX.fullmatch(text)
    if suffix:
        for category in CATEGORY.finditer(suffix[1]):
            name = suffix[1][:category.end()]
            variant = suffix[1][category.end():].strip(" -–—|•")
            if TASTE.fullmatch(variant):
                return name, variant
    parts = re.split(r"\s+[-–—]\s+|\s*[|•]\s*", text, maxsplit=1)
    if len(parts) == 2 and _usable(parts[0]):
        suffix = SUFFIX.fullmatch(parts[1])
        if suffix or TASTE.fullmatch(parts[1]):
            return parts[0], suffix[1] if suffix else parts[1]
    return text, None


def _badge(lines, index):
    """Read a flavour badge ending in a separate, aligned 'Flavour' line."""
    marker = lines[index]
    if not re.fullmatch(r"flavou?r(?:ed)?", marker.text.strip(), re.I) or not index:
        return None
    parts = [marker]
    for i in range(index - 1, max(-1, index - 4), -1):
        line = lines[i]
        # A tiny suffix can sit inside the larger slanted badge's rectangle.
        inset = (len(parts) == 1 and _height(marker) < .5 * _height(line)
                 and line.bbox[0] <= marker.bbox[0] < marker.bbox[2] <= line.bbox[2]
                 and line.bbox[1] < marker.bbox[1] <= line.bbox[3] + _height(marker))
        if not (inset or _stacked(line, parts[0])) or not _usable(line.text):
            break
        parts.insert(0, line)
        value = " ".join(b.text.strip() for b in parts[:-1])
        if TASTE.fullmatch(value) and not (i and LABEL.fullmatch(lines[i-1].text)):
            return i, value, evidence(parts)
    return None


def _variant_below(product, titles):
    """Prefer the complete badge to an isolated word like 'Masala'."""
    for i, (text, box) in enumerate(titles):
        gap = box.bbox[1] - product.bbox[3]
        # Decorative lettering can overlap a small badge along its lower edge.
        if (gap < -.18 * _height(product) or gap > 2 * _height(product)
                or box.bbox[3] <= product.bbox[3]):
            continue
        if not (product.bbox[0] <= (box.bbox[0] + box.bbox[2]) / 2 <= product.bbox[2]):
            continue
        if i + 1 < len(titles):
            next_text, other = titles[i + 1]
            phrase = text + " " + next_text
            if _stacked(box, other) and TASTE.fullmatch(phrase):
                return phrase, evidence([box, other])
        if TASTE.fullmatch(text) and (adjacent(product, box) or gap <= .4 * _height(product)):
            return text, box
    return None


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
        if re.match(r"^ingredients?(?:\s*[:\-]|$)", text, re.I):
            in_ingredients = True
            continue
        if in_ingredients and not LABEL.match(text):
            continue
        if re.match(r"^shot on\b", text, re.I):
            # The second line of a camera watermark often contains a person's name.
            if index + 1 < len(lines) and adjacent(line, lines[index + 1]):
                skip.add(index + 1)
            continue
        badge = _badge(lines, index)
        if badge and not in_ingredients:
            start, value, source = badge
            titles = [(title, b) for title, b in titles if b not in lines[start:index]]
            remember("flavour", value, source, .88)
            continue
        # The unit remains in the unmodified source line and quantity parser.
        without_size = PACK_SIZE.sub("", text)
        if CATEGORY.search(without_size) or LABEL.match(without_size):
            text = without_size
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
                    value = _space_title(value)
                elif key == "flavour":
                    suffix = SUFFIX.fullmatch(value)
                    if suffix:
                        value = suffix[1]
                remember(key, value, source, .95)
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
            # A lone display word can be a logo even when both OCR passes agree.
            weight = .8 if CATEGORY.search(text) else .68 if len(text.split()) > 1 else .52
            remember("product_name", text, source, weight)

    product = found.get("product_name")
    if product:
        for i, (text, box) in enumerate(titles):
            h = first_height or _height(product.box)
            gap = product.box.bbox[1] - box.bbox[3]
            center = (box.bbox[0] + box.bbox[2]) / 2
            if (-.5*h <= gap <= 3*h and box.bbox[1] < product.box.bbox[1]
                    and product.box.bbox[0] <= center <= product.box.bbox[2]
                    and .22*h <= _height(box) and box.confidence >= .8 and len(text.split()) <= 2
                    and len(text) >= 3 and text.casefold() not in {"original", "classic", "style"}
                    and not product.value.casefold().startswith(text.casefold())
                    and not (CATEGORY.search(text) or MODIFIER.match(text) or TASTE.fullmatch(text))):
                remember("brand", text, box, .67)
            elif (i == 1 and 3*h < gap <= 6*h and CATEGORY.search(product.value)
                  and _stacked(titles[0][1], box) and _height(titles[0][1]) >= .6*h
                  and product.box.bbox[0] <= center <= product.box.bbox[2]):
                logo = evidence([titles[0][1], box])
                if (len(logo.text.split()) == 2 and logo.confidence >= .85
                        and not CATEGORY.search(logo.text) and not MODIFIER.match(logo.text)):
                    remember("brand", logo.text, logo, .52)
        variant = _variant_below(product.box, titles)
        if variant:
            remember("flavour", *variant, .72)
    return found


def _oriented_photo(boxes):
    """Rescue a single sideways title without guessing the order of rotated lines."""
    result = _read_photo(boxes)
    title = result.get("product_name")
    if title and title.weight >= .68:
        return result
    vertical = [b for b in boxes if _height(b) > 1.5 * (b.bbox[2] - b.bbox[0]) > 0
                and b.confidence >= .8 and len(b.text) >= 3]
    if len(vertical) < 2 or len(vertical) < len(boxes) / 2:
        return result
    # Work directly on OCR words. Keep the source box in original coordinates.
    candidates = [b for b in vertical if CATEGORY.search(b.text) and _usable(b.text)]
    if not candidates:
        return result
    best = max(candidates, key=lambda b: (b.bbox[2] - b.bbox[0]) * b.confidence)
    if title and best.bbox[2] - best.bbox[0] < _height(title.box):
        return result
    return {"product_name": Reading(_space_title(best.text), best, .52)}


def recognize_identity(boxes):
    """Return a coherent set of readings from just one photograph."""
    photos = {}
    for box in boxes:
        photos.setdefault(box.image_id, []).append(box)
    return max((_oriented_photo(group) for group in photos.values()),
               key=lambda result: (bool(result.get("product_name")), len(result)), default={})


def identity_rank(fields, view):
    """Prefer a readable title from a front view over unrelated back-panel text."""
    title = fields.get("product_name") or {}
    confidence = title.get("confidence", 0)
    supplemental = sum(fields.get(k, {}).get("confidence", 0) for k in ("brand", "flavour"))
    detected = bool(title.get("detected"))
    # An agreed front title with a separate logo can be a coined word. Keep
    # its low screening confidence, even when it wins over back-panel copy.
    supported = (view == "front" and title.get("ocr_status") == "agree"
                 and title.get("ocr_confidence", 0) >= .85
                 and fields.get("brand", {}).get("confidence", 0) >= .55)
    return (detected, confidence >= .55 or supported, detected or supplemental > 0,
            view == "front", confidence, supplemental)
