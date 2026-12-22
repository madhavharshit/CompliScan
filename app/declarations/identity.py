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
    r"namkeen|sev|bhujia|dal|mix|noodles|ramen|vermicelli|pasta|rice|flour|atta|bread|cake|pie|"
    r"farsan|papdi|snax|dahi|cocoa|beverage|samosas?|poppadoms?|"
    r"chocolates?|candy|bars?|oats|cereal|muesli|honey|butter|cheese|paneer|ghee|"
    r"milk|buttermilk|curd|yogh?urt|lassi|chaas|juice|water|soda|drink|tea|coffee|"
    r"oil|paste|sauce|ketchup|pickle|chutney|syrup|salt|sugar|spices?|"
    r"popcorn|chikki|soup|mayonnaise|mayo|vinegar|jam|jelly|spreads?|fills?|dressing|"
    r"rolls?|cola|nectar|shake|milkshake|lemonade|beans?|lentils?|nuts?(?!\s*&)|"
    r"nachos|granola|patties|pretzels?|dip|mixers?|hummus|croissants?|"
    r"brownies?|muffins?|rusks?|puffcorn|churros|porridge|chaat|"
    r"chiwda|chivda|mixture|khakhra|bakarwadi|bhakarwadi|kachori|"
    r"poha|upma|dosa|idli|makhana|chana|besan|jaggery|gur|sweets|"
    r"toffees?|gum|chews?|lozenges?|candies|chyawanprash|sharbat|squash|"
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
    r"turmeric|red|chilli|coriander|whey|basmati|cane|cooking|"
    r"original style|classic style|chickpea|hazelnut|berry|malted|herbal|greek|soan|"
    r"moong|urad|masoor|bengal|split|dehydrated|condensed|unsweetened)\b", re.I)
TASTE = re.compile(
    r"(?:vanilla|chocolate|strawberry|mango|orange|lemon|lime|mint|banana|"
    r"pineapple|blueberry|butterscotch|caramel|masala|chilli|cheese|spearmint|peppermint|"
    r"spicy (?:jjajangmyeon|kimchi)|green apple|black currant|cookies (?:&|and) cream|"
    r"rose|kesar(?: pista)?|elaichi|chocolate fudge|tandoori|schezwan|"
    r"(?:hazelnut|almond|dark) choco(?:late)?|sweet (?:&|and) salty|"
    r"(?:dark |milk )?choco(?:late)?(?: almond)? (?:[+&] )?(?:cranberry|raisin|hazelnut)|"
    r"(?:mixed fruit|tomato|mango) (?:magic|tango|delight)|"
    r"(?:(?:[a-z]+['’]s )?magic|chatpata|spicy|classic) masala|"
    r"(?:smoky |spicy )?(?:barbeque|nacho cheese|sour cream)|"
    r"salt (?:and|&) vinegar|barbecue|peri[- ]peri|"
    r"tangy tomato|classic salted|chilli lime|hot (?:and|&) spicy|"
    r"(?:sour )?cream (?:and|&) onion|pepper|pudina|ginger|garlic|"
    r"honey lemon|choco(?:late)? *chips?|choco|chile limon|lemon[- ]lime|mixed berries|"
    r"(?:zesty|tangy|juicy|sweet) (?:pomegranate|mango|lemon|orange|pineapple|lime)|"
    r"(?:orange|cranberry|chocolate) (?:&|and) almond|"
    r"hot (?:&|and) sour|(?:chocolate|choco|cocoa) (?:with )?(?:almond|hazelnut)|"
    r"pudina twist|masala munch|sweet (?:and|&) spicy|"
    r"(?:extra |(?:flamin|smokin|sizzlin)[g'’]? *)hot|(?:spicy |crispy )?tomato|"
    r"(?:tomato|veg(?:gie)?|masala|chilli|magic|mint|pudina|spicy) (?:twist|chatka|tadka|punch|blast)|"
    r"(?:choco|chocolate|vanilla|strawberry|orange|mango|lemon|coffee) *(?:cr[eè]me|cream|chunk(?: nut)?)|"
    r"(?:classic|dark|milk) chocolate|crispy (?:and|&) creamy|(?:simply|lightly) salted|"
    r"(?:sweet |smok(?:ed|y) |spicy )?paprika|peach|lychee|cardamom|imli|tamarind|"
    r"(?:[a-z]+ ){1,2}(?:tadka|masala|chatpata|achari|cheese|chilli|barbecue))", re.I)
FRUIT_BLEND = re.compile(
    r"(?:apple|peach|grape|mango|banana|pineapple|carrot|berry|orange|strawberry|pear|blueberry)", re.I)
LOGO_PREFIX = re.compile(r"(?:dark|bright|golden|red|blue|green|yellow|black|white|\w+['’]s)", re.I)
NOISE = re.compile(
    r"₹|@|https?://|www\.|\b[a-z0-9-]+\.(?:com|in|net|org|me)\b|"
    r"\b(?:flavou?ring\s+(?:substances?|agents?)|free gift|diy|collect all|"
    r"mrp|rs\.?|inr|price|net\s*(?:wt|weight|qty|quantity|contents?)|"
    r"mfg|mfd|pkd|batch|lot|exp|expiry|best before|use by|date|barcode|"
    r"manufactur\w*|pack(?:ed|er|aging)|marketed|import\w*|address|pvt|ltd|"
    r"customer|consumer|care|helpline|contact|origin|made in|product of|fssai|"
    r"licence|license|nutrition\w*|ingredients?|calories|kcal|sodium|sugars|proteins|"
    r"protein(?!\s+(?:bars?|oats|shake|powder|drink|muesli|cereal|granola)\b)|"
    r"serving|vitamins?|fat|allergens?|contains|added|storage|store in|recycl\w*|warning|"
    r"free|offer|save|buy|bonus|off|new|improved|since|delicious|goodness|more|up\s*to|"
    r"the original|taste|only|quality|per\s*serve|choicest|minerals?|"
    r"original filled|also try|handcrafted|scan (?:the |this )?qr|for (?:feedback|illustration)|"
    r"world['’]?s|no\.?\s*1|celebrating|refrigerated|makers|shake well|"
    r"creative visuali[sz]ation|combination of|blend of|deliciously|"
    r"best\s*before|total\s*fat|carbohydrates?|energy\s*value|taxes|all rights|"
    r"tasty(?!\s+nuts\b)|shot on|made\s*with|fortified|enriched|illustration|"
    r"farm\s*fresh|source\s*of|suggested\s*(?:garnish\w*|serving)|"
    r"our\s+(?:promise|bold)|chef['’]?s special|minutes|seconds|est\.?\s*(?:19|20)\d\d|"
    r"cut\s*[/&]\s*tear|per\s*(?:pack|100)|nutrients?|daily\s+value|"
    r"(?:saver|big|value|family|economy|jumbo)\s*pack|multipack|outmore|zipp?er\s*lock|"
    r"for\s*healthy\s*teeth|plaque\s*acids|mouthwatering\s*mix(?:of)?|streaming|watch now|"
    r"restores?\s+(?:electrolytes|energy)|instant hydration|low\s*calorie|now\s*more\s*refreshing|"
    r"energy\s*per|per\s*portion|reference\s*intake|saturated|saturates|"
    r"reg(?:istered|d\.?)\s*office|industrial\s*(?:estate|area)|plot\s*no|"
    r"district|colony|pincode|postal\s*code|ssai|"
    r"ready[- ]to[- ]serve|artificial|preservatives?|trans\s*fat|brand\s*owner|caloric|"
    r"made\s*from|any\s*time\s+snack|daily needs|clinically tested|immunity)\b|"
    r"\b(?:since\s*\d{3,4}|mrpincl\w*|alltax\w*|\d+\s*extra\b|per\s*\d+\s*(?:g|ml)\b)|"
    r"\b(?:contains|ingredients|manufactured|address|perserve)[a-z]{3,}|\d+\s*%(?!\s*whole\b)|"
    r"\b\d+[-/]\d+[-/]\d+|\d\s*(?:kg|mg|g|ml|l|pcs?|kcal|kj)\b|\d{5,}", re.I)
LABEL = re.compile(r"\b(brand(?: name)?|product(?: name)?|name of (?:the )?(?:product|commodity)|"
                   r"generic name|flavou?r)\s*(?:[:=-]\s*|$)", re.I)
SUFFIX = re.compile(r"^(.+?)\s+flavou?r(?:ed)?$", re.I)
TRADEMARK = re.compile(r"^(.{2,32}?)(?:[®™]|\s+\(TM\))\s*(.*)$")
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
    for index, row in enumerate(rows):
        group = []
        for box in sorted(row, key=lambda b: b.bbox[0]):
            if group:
                last = group[-1]
                gap = box.bbox[0] - last.bbox[2]
                size = min(_height(last), _height(box))
                if (not -.24 * size <= gap <= 1.35 * size
                        or (gap >= .9 * size and _logo_word(last.text) and MODIFIER.match(box.text)
                            and any(CATEGORY.search(b.text) and _stacked(box, b)
                                    for following in rows[index+1:index+3] for b in following))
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
            and not re.match(r"^(?:with\s+|[a-z]{1,4}\s+(?:18|19|20)\d\d$)", text, re.I)
            and not re.search(r"\bwith$", text, re.I)
            and not re.search(r"[:=|;,]|\bE\d{3}\b", text, re.I)
            and text.casefold() not in {"with", "flavour", "flavor", "brand", "tm", "extra",
                                        "good for", "great for", "no.1", "saver", "super"})


def _space_title(text):
    """Restore one lost space only for an unambiguous descriptor + known word."""
    def expand(word):
        if len(word) > 64 or CATEGORY.fullmatch(word) or MODIFIER.fullmatch(word):
            return word
        parts = re.split(r"(?<=[a-z])(?=[A-Z])", word)
        if (len(parts) >= 3 and CATEGORY.fullmatch(parts[-1])
                and all(MODIFIER.fullmatch(p) for p in parts[:-1])):
            return " ".join(parts)
        splits = [i for i in range(3, len(word)-1)
                  if MODIFIER.fullmatch(word[:i]) and
                  (CATEGORY.fullmatch(word[i:]) or MODIFIER.fullmatch(word[i:]))]
        if len(splits) != 1:
            return word
        i = splits[0]
        return word[:i] + " " + word[i:]

    return " ".join(expand(word) for word in text.split())


def title_after_logo(text, brand):
    """Require a word boundary and a plausible remaining product description."""
    def key(value):
        return "".join(c for c in value.casefold() if c.isalnum())

    words = (text or "").split()
    for i in range(1, min(4, len(words))):
        if key(" ".join(words[:i])) != key(brand):
            continue
        rest = " ".join(words[i:]).strip(" •-–")
        if _usable(rest) and (CATEGORY.search(rest) or len(rest) >= 4 and not TASTE.fullmatch(rest)):
            return rest
    return None


def _display_text(text):
    """Join letterspaced words without joining initials, units or unrelated lines."""
    text = " ".join(text.split())
    spaced = re.fullmatch(r"([A-Z](?: [A-Z]){3,17})(\s*[™®].*)?", text)
    if spaced:
        return spaced[1].replace(" ", "") + (spaced[2] or "")
    # Separate a serving description from a complete flavour banner.
    taste = re.sub(r"\s+(?:veg|non-veg)\s+meal$", "", text, flags=re.I)
    if taste != text and TASTE.fullmatch(taste):
        return taste
    fused = re.fullmatch(r"(choco(?:late)?)(chips)", text, re.I)
    if fused:
        return fused[1] + " " + fused[2]
    return text


def _marked_logo(text, box, markers):
    """A separately detected superscript must be small and at the upper right."""
    if not markers or box.confidence < .8 or not _logo_word(text) or not _usable(text):
        return None
    h = _height(box)
    _, top, right, _ = box.bbox
    for mark in markers:
        x, y, end, bottom = mark.bbox
        if (max(bottom - y, end - x) <= .55*h and -.22*h <= x - right <= .4*h
                and top - .4*h <= y < top + .35*h):
            return evidence([box, mark])
    return None


def _stacked(top, bottom):
    h = _height(bottom)
    left, y, right, edge = top.bbox
    x, start, end, _ = bottom.bbox
    overlap = min(end, right) - max(left, x)
    if (overlap < .55 * min(right - left, end - x) or not -.8*h <= start - edge <= .85*h
            or not .23*h <= edge - y <= 3.2*h):
        return False
    if .45*h <= edge - y <= 2.5*h and start - edge >= -.55*h:
        return True
    return bool(MODIFIER.match(top.text) or
                (len(top.text) <= 32 and MODIFIER.match(_space_title(top.text))))


def _heading_order(titles):
    """A small descriptor can start inside the top of a tall printed noun."""
    ordered = []
    for item in titles:
        text, box = item
        if ordered and MODIFIER.match(text) and CATEGORY.search(ordered[-1][0]):
            last = ordered[-1][1]
            if (box.bbox[3] <= last.bbox[1] + .45 * _height(last)
                    and box.bbox[0] >= last.bbox[0] and box.bbox[2] <= last.bbox[2]):
                ordered.insert(-1, item)
                continue
        ordered.append(item)
    return ordered


def _overlapping_heading(boxes):
    """Separate two large overlapping display words from the smaller line below."""
    words = sorted((b for b in boxes if b.confidence >= .85 and _usable(b.text)
                    and b.text.isalpha()), key=lambda b: b.bbox[1])
    for i, (mark, first, second) in enumerate(zip(words, words[1:], words[2:])):
        if (abs(mark.bbox[1] - first.bbox[1]) <= .1 * _height(mark)
                and _height(first) < .55 * _height(mark)):
            mark, first = first, mark
        h = _height(first)
        center = (second.bbox[0] + second.bbox[2]) / 2
        if (not _logo_word(mark.text) or not _logo_word(second.text)
                or _height(mark) >= .55*h or not .55*h <= _height(second) <= 1.25*h
                or not first.bbox[0] <= center <= first.bbox[2]
                or not -.75*h <= first.bbox[1] - mark.bbox[3] <= .4*h
                or not first.bbox[0] <= (mark.bbox[0] + mark.bbox[2]) / 2 <= first.bbox[2]
                or not second.bbox[1] < first.bbox[3] < second.bbox[3]):
            continue
        for last in words[i+3:i+6]:
            if (not second.bbox[0] <= (last.bbox[0] + last.bbox[2]) / 2 <= second.bbox[2]
                    or _height(last) > .8 * _height(second)
                    or not second.bbox[3] < last.bbox[3] <= second.bbox[3] + _height(second)):
                continue
            if TASTE.fullmatch(_display_text(last.text)):
                source = evidence([first, second])
            elif CATEGORY.fullmatch(last.text):
                source = evidence([first, second, last])
            else:
                continue
            return source.text, source, h
    return None


def _range_heading(boxes):
    """Use a repeated word on a side panel to confirm a stacked display name."""
    words = sorted((b for b in boxes if b.confidence >= .8 and _usable(b.text)
                    and b.text.isalpha()), key=lambda b: b.bbox[1])
    for i, first in enumerate(words):
        if not _logo_word(first.text):
            continue
        # Work with the original rectangles so the adjacent pack cannot
        # enter the evidence crop even when row grouping joins its text.
        nearby = words[i + 1:i + 7]
        for second in nearby:
            if not _logo_word(second.text) or not _stacked(first, second):
                continue
            name = (first.text + second.text).casefold()
            if len(name) < 8 or not any(
                    other.bbox[0] >= second.bbox[2]
                    and abs(other.bbox[1] - second.bbox[1]) < _height(second)
                    and other.text.casefold().endswith(name[1:])
                    and len(other.text) <= len(name) for other in nearby):
                continue
            for style in nearby:
                if (style.text.casefold() in {"digestive", "crunchy", "smooth", "classic"}
                        and 0 <= style.bbox[1] - second.bbox[3] <= .7 * _height(second)
                        and second.bbox[0] <= (style.bbox[0] + style.bbox[2]) / 2 <= second.bbox[2]):
                    source = evidence([first, second, style])
                    return source.text, source, _height(first)
    return None


def _style_heading(titles):
    """A style name in large type may frame a smaller category line."""
    for i, (text, first) in enumerate(titles):
        if text.casefold() not in ("original", "classic", "traditional"):
            continue
        nearby = titles[i + 1:i + 5]
        style = next((b for t, b in nearby if t.casefold() == "style" and _stacked(first, b)), None)
        if not style:
            continue
        for category, box in nearby:
            if (CATEGORY.search(category)
                    and first.bbox[1] < box.bbox[1] <= style.bbox[3] + _height(box)
                    and style.bbox[0] <= (box.bbox[0] + box.bbox[2]) / 2 <= style.bbox[2]
                    and min(first.confidence, box.confidence, style.confidence) >= .85):
                return text + " " + style.text + " " + category, evidence([first, style, box]), _height(first)
    return None


def _logo_word(text):
    return (len(text) >= 3 and len(text.split()) <= 2
            and not re.search(r'^[0-9]+\s|[!%"*#]', text)
            and text.casefold() not in {"original", "classic", "style", "real", "new", "now", "refresh"}
            and not (CATEGORY.search(text) or MODIFIER.match(text) or TASTE.fullmatch(text)))


def _has_logo(titles, prefix):
    """A wordmark, then a distinct range name, then a smaller description."""
    return any(_logo_word(name) and not LOGO_PREFIX.fullmatch(name)
               and box.confidence >= .85 and _height(box) >= .7 * _height(prefix)
               and box.bbox[1] < prefix.bbox[1] and _stacked(box, prefix)
               for name, box in titles)


def _caption(text):
    return re.fullmatch(r"(?:indian|traditional|assorted) (?:snacks|sweets)", text, re.I)


def _heading_score(titles, i):
    text, box = titles[i]
    score = _height(box) * box.confidence * min(1, len(text) / 5)
    if _caption(text) or re.match(r"^(?:no|zero|low)\s+(?:added\s+)?(?:salt|sugar|fat)\b", text, re.I):
        return score * .25
    if not CATEGORY.search(text):
        # Repeated words in a stacked name can dominate a small caption.
        if i and _logo_word(text) and text.casefold() == titles[i - 1][0].casefold():
            previous = titles[i - 1][1]
            if (_stacked(previous, box) and .8 <= _height(previous) / _height(box) <= 1.25
                    and box.bbox[1] - previous.bbox[3] <= .2 * _height(box)):
                # Treat the pair as one display heading with the same
                # priority as a prominent category printed on one line.
                return score * 2.3
        return score
    # A smaller category below a large modifier completes the same title.
    descriptive = len(text.split()) > 1
    # A word in a large logo may recur in the actual title below it.
    if CATEGORY.fullmatch(text) and any(
            text.casefold() in other.casefold().split() and MODIFIER.match(other)
            and .75 * _height(box) < other_box.bbox[1] - box.bbox[3] <= 2.5 * _height(box)
            for other, other_box in titles[i+1:]):
        return score
    for prefix, above in reversed(titles[:i]):
        if (MODIFIER.match(prefix) and (not CATEGORY.search(prefix) or MODIFIER.fullmatch(prefix))
                and _stacked(above, box)):
            # Two aligned lines support the title more than a lone caption.
            score = max(score, (_height(above) + .3 * _height(box))
                        * min(box.confidence, above.confidence))
            descriptive = True
            break
    return score * (3.6 if descriptive else 2.3)

def _title(titles):
    """Build in reading order around a category or a dominant display line."""
    styled = _style_heading(titles)
    if styled:
        return styled

    # A conjunction printed on the middle line joins two ingredients
    # to the category below, even when one ingredient is itself a noun.
    for (first, a), (middle, b), (last, c) in zip(titles, titles[1:], titles[2:]):
        if (middle.startswith("&") and CATEGORY.fullmatch(last)
                and MODIFIER.fullmatch(middle[1:].strip())
                and (CATEGORY.fullmatch(first.replace("'", "")) or MODIFIER.fullmatch(first))
                and _stacked(a, b) and _stacked(b, c)):
            return f"{first} & {middle[1:].strip()} {last}", evidence([a, b, c]), _height(a)

    # A hyphenated extension of a printed logo often sits above the
    # generic description. Preserve that name when the logo corroborates it.
    for i, (text, box) in enumerate(titles):
        if not re.fullmatch(r"[^\W\d_]{3,}-[A-Za-z0-9]{1,6}", text) or box.confidence < .9:
            continue
        if (any(brand.casefold() == text.split("-")[0].casefold() and mark.confidence >= .9
                for brand, mark in titles[:i]) and any(
                    CATEGORY.search(t) and _stacked(box, b) and _height(box) > _height(b)
                    for t, b in titles[i+1:i+3])):
            return text, box, _height(box)

    # A small descriptive subtitle can repeat the last word of a stacked
    # name. Keep the two larger lines, including their original coordinates.
    for (first, a), (last, b), (caption, c) in zip(titles, titles[1:], titles[2:]):
        if (len(last) >= 4 and len(last.split()) == 1 and len(caption.split()) >= 3
                and last.casefold() in caption.casefold().split() and CATEGORY.search(caption)
                and min(_height(a), _height(b)) >= 1.3 * _height(c)
                and _stacked(a, b) and _stacked(b, c) and _usable(first + " " + last)):
            return first + " " + last, evidence([a, b]), _height(a)

    index = max(range(len(titles)), key=lambda i: _heading_score(titles, i))
    text, anchor = titles[index]
    parts = [anchor]
    # The largest word can be in the middle. Small intervening logos and
    # side columns must not interrupt aligned lines in the same heading.
    for prefix, box in reversed(titles[:index]):
        if not _stacked(box, parts[0]):
            continue
        if CATEGORY.search(prefix) and not MODIFIER.fullmatch(prefix):
            break
        if re.search(r"['’]s$", prefix, re.I):
            break
        if (TASTE.fullmatch(prefix) and _logo_word(text)
                and _height(box) < .5 * _height(parts[0])):
            break
        range_name = (len(parts) == 1 and len(prefix.split()) == 1 and _logo_word(prefix)
                      and CATEGORY.search(text) and len(text.split()) > 1
                      and _height(box) >= _height(anchor) and _has_logo(titles[:index], box))
        if not range_name and not MODIFIER.match(prefix) and (len(text.split()) > 1 or
                (not CATEGORY.search(text) and _height(box) < .8 * _height(parts[0])) or
                parts[0].bbox[1] - box.bbox[3] > .28 * _height(parts[0]) or
                _height(box) > 1.3 * _height(parts[0]) or CATEGORY.search(prefix)
                or _height(box) < .65 * _height(parts[0])):
            break
        if not _usable(prefix + " " + text):
            break
        text = prefix + " " + text
        parts.insert(0, box)
        if range_name or len(parts) >= 4:
            break
    for suffix, box in titles[index + 1:]:
        finish = suffix.casefold() in {"crunchy", "smooth", "chunky", "fresh", "creamy"}
        if len(parts) >= 4:
            break
        if CATEGORY.search(text) and not MODIFIER.fullmatch(text) and not finish:
            continue
        if not _stacked(parts[-1], box) or _caption(suffix):
            continue
        if box.confidence < .7:
            break
        if not _usable(text + " " + suffix) or TASTE.fullmatch(suffix):
            break
        if (CATEGORY.search(suffix) and _logo_word(text) and
                (re.search(r"['’]s$", text, re.I) or _height(parts[-1]) > 1.65 * _height(box)
                 or box.bbox[1] - parts[-1].bbox[3] > .28 * _height(box))):
            # A second mark above the main word makes that word a range name.
            if not _has_logo(titles[:index], anchor):
                text, parts = suffix, [box]
                continue
        if (_height(box) < .45 * _height(parts[-1]) and len(suffix.split()) >= 3
                and not MODIFIER.fullmatch(text)):
            break
        if _height(box) < .65 * _height(parts[-1]) and not CATEGORY.search(suffix) and not finish:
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
    """Separate a distinct variant, retaining integral product words."""
    # A variant can follow a complete category without a dash. Keep integral
    # names such as "Peanut Butter" and "Milk Chocolate" together.
    for category in CATEGORY.finditer(text):
        tail = text[category.end():].strip()
        variant = re.sub(r"\s+(?:veg|non-veg)\s+meal$", "", tail, flags=re.I)
        if (tail and TASTE.fullmatch(variant) and not CATEGORY.fullmatch(variant)
                and (category.start() or len(variant.split()) >= 2)):
            return text[:category.end()], variant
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
    best = None
    for i in range(index - 1, max(-1, index - 4), -1):
        line = lines[i]
        # A tiny suffix can sit inside the larger slanted badge's rectangle.
        inset = (len(parts) == 1 and _height(marker) < .75 * _height(line)
                 and line.bbox[0] <= (marker.bbox[0] + marker.bbox[2]) / 2 <= line.bbox[2]
                 and line.bbox[1] < marker.bbox[1] <= line.bbox[3] + _height(marker))
        if not (inset or _stacked(line, parts[0])) or not _usable(line.text):
            break
        # The general taste pattern also accepts arbitrary words before
        # "Masala" or "Cheese". Do not absorb a brand or the product heading.
        if best and not re.fullmatch(
                r"magic|chatpata|spicy|classic|smoky|smoked|tangy|green|sweet|hot|"
                r"dark|milk|nacho|honey|zesty|juicy|salt|choco(?:late)?|hazelnut|almond",
                line.text.strip(), re.I):
            break
        parts.insert(0, line)
        value = " ".join(b.text.strip() for b in parts[:-1])
        value = re.sub(r"\s*&\s*", " & ", value)
        if TASTE.fullmatch(value) and not (i and LABEL.fullmatch(lines[i-1].text)):
            # The last word can itself be a flavour. Keep looking for a
            # complete, aligned phrase immediately above the printed marker.
            best = i, value, evidence(parts)
    return best


def _variant_below(product, titles):
    """Prefer the complete badge to an isolated word like 'Masala'."""
    for i, (text, box) in enumerate(titles):
        gap = box.bbox[1] - product.bbox[3]
        # Decorative lettering can overlap a small badge along its lower edge.
        overlap = .38 if box.confidence >= .9 and TASTE.fullmatch(text) else .18
        if (gap < -overlap * _height(product) or gap > 2 * _height(product)
                or box.bbox[3] <= product.bbox[3]):
            continue
        center = (box.bbox[0] + box.bbox[2]) / 2
        aligned = (product.bbox[0] <= center <= product.bbox[2]
                   or box.bbox[0] <= product.bbox[0] < product.bbox[2] <= box.bbox[2])
        if not aligned and not (0 <= product.bbox[0] - box.bbox[2] <= _height(product)):
            continue
        if i + 1 < len(titles):
            next_text, other = titles[i + 1]
            phrase = text + " " + next_text
            if _stacked(box, other) and TASTE.fullmatch(phrase):
                return phrase, evidence([box, other])
        if not aligned:
            continue
        if (text.casefold() in ("original", "classic") and _height(box) < _height(product)
                and gap <= .6 * _height(product) and not any(
                    CATEGORY.search(other) and adjacent(box, b) for other, b in titles[i+1:])):
            return text, box
        words = text.split()
        if (2 <= len(words) <= 3 and all(FRUIT_BLEND.fullmatch(w) for w in words)
                and _height(box) < .7 * _height(product) and gap <= .4 * _height(product)):
            return text, box
        if TASTE.fullmatch(text) and (adjacent(product, box) or gap <= .4 * _height(product)):
            return text, box
    return None


def _stacked_logo(titles, index, product, h):
    """Join a colour, possessive or small inset mark to the second word."""
    text, box = titles[index]
    if (not _logo_word(text) or len(text.split()) != 1 or box.confidence < .9
            or text.casefold() in product.value.casefold()):
        return None
    left, top, right, _ = product.box.bbox
    if (not left <= (box.bbox[0] + box.bbox[2]) / 2 <= right
            or not -.25*h <= top - box.bbox[3] <= 2*h):
        return None
    for prefix, above in reversed(titles[max(0, index - 3):index]):
        inset = (_logo_word(prefix) and len(prefix.split()) == 1
                 and box.bbox[0] <= above.bbox[0] < above.bbox[2] <= box.bbox[2]
                 and .25 <= _height(above) / _height(box) <= .55
                 and box.bbox[1] <= above.bbox[3] <= box.bbox[1] + .3 * _height(box))
        if above.confidence < .9 or not (LOGO_PREFIX.fullmatch(prefix) or inset):
            continue
        center = (above.bbox[0] + above.bbox[2]) / 2
        size = max(_height(above), _height(box))
        if (box.bbox[0] <= center <= box.bbox[2] and above.bbox[1] < box.bbox[1]
                and (inset or -.22*size <= box.bbox[1] - above.bbox[3] <= .16*size)
                and min(_height(above), _height(box)) >= .25*size):
            return prefix + " " + text, evidence([above, box])
    return None


def _logo_weight(text, box, product, h):
    """Give a nearby wordmark priority over a smaller parent-company mark."""
    if not _logo_word(text) or box.confidence < .75:
        return 0
    left, top, right, bottom = product.box.bbox
    x, y, end, edge = box.bbox
    size = _height(box)
    center = (x + end) / 2
    gap = top - edge
    if (box == product.box or text.casefold() in product.value.casefold().split()
            or product.value.casefold().startswith(text.casefold())
            or product.value.casefold().endswith(" " + text.casefold())):
        return 0
    if left <= center <= right and y < top and -.5*h <= gap <= 3*h and size >= .16*h:
        # A large aligned mark should outrank a much smaller sponsor logo.
        if (size >= .85*h and end - x >= .5*(right - left) and gap <= .6*h
                and len(text.split()) == 1 and CATEGORY.search(product.value)):
            return .8
        if box.confidence < .8:
            return 0
        if re.search(r"['’]s$", text, re.I) and box.confidence >= .9:
            return .74
        return .7 if gap <= .55*h and size >= .45*h and box.confidence >= .9 else .62
    # OCR rectangles for a curved title can enclose a separate logo.
    if (left <= x < end <= right and top <= y and edge <= top + .35*h
            and .12*h <= size <= .32*h and box.confidence >= .92):
        return .56
    # Horizontal layouts place the logo to the left of a stack of words.
    if (CATEGORY.search(product.value) and 0 < left - end <= 2.5*h and
            top <= (y + edge) / 2 <= bottom and .6*h <= size <= 2*h
            and box.confidence >= .9 and len(text.split()) == 1):
        return .56
    return 0


def _logos(titles, product, h):
    # A repeated small wordmark above the product is more reliable than a
    # nearby tagline. Both occurrences must be separate from the title.
    seen = set()
    for i, (text, box) in enumerate(titles):
        gap = product.box.bbox[1] - box.bbox[3]
        center = (box.bbox[0] + box.bbox[2]) / 2
        compound = _stacked_logo(titles, i, product, h)
        if compound:
            yield (*compound, .86)
        weight = _logo_weight(text, box, product, h)
        if (box.confidence >= .9 and 0 <= gap <= 6*h and _logo_word(text)
                and len(text.split()) == 1 and product.box.bbox[0] <= center <= product.box.bbox[2]
                and text.casefold() not in product.value.casefold()):
            if text.casefold() in seen:
                weight = .78
            seen.add(text.casefold())
        if weight:
            yield text, box, weight
        elif (i == 1 and 3*h < gap <= 6*h and CATEGORY.search(product.value)
              and _stacked(titles[0][1], box) and _height(titles[0][1]) >= .6*h
              and product.box.bbox[0] <= center <= product.box.bbox[2]):
            logo = evidence([titles[0][1], box])
            if len(logo.text.split()) == 2 and logo.confidence >= .85 and _logo_word(logo.text):
                yield logo.text, logo, .52


def _variants(titles, product, h):
    # A small flavour ribbon can overlap the top edge of a wordmark.
    if _logo_word(product.value):
        left, top, right, _ = product.box.bbox
        for text, box in titles:
            if (TASTE.fullmatch(text) and .15*h <= _height(box) < .5*h
                    and left <= (box.bbox[0] + box.bbox[2]) / 2 <= right
                    and top - .2*h <= box.bbox[3] <= top + .3*h and box.confidence >= .9):
                yield text, box, .7
    variant = _variant_below(product.box, titles)
    if variant:
        yield (*variant, .72)


def _title_weight(text, found):
    # A claim, a bare ingredient or a single category can be perfectly legible
    # on the wrong panel. Keep the reading and crop but require confirmation.
    if (_caption(text) or re.search(r"\b(?:zero|low|no|real)\b|[.!]\s+\w", text, re.I)
            or text.casefold() in {"sugar", "bar", "cookies", "chocolates", "cocoa beans", "cream"}
            or (not found.get("brand") and re.search(r"\bsnacks?\b.*\bwith\b", text, re.I))):
        return .52
    return .8 if CATEGORY.search(text) else .68 if len(text.split()) > 1 else .52


def _read_photo(boxes):
    lines = list(_lines(boxes))
    markers = [b for b in boxes if b.text.strip() in {"®", "™", "TM", "(TM)"} and b.confidence >= .85]
    found = {}
    titles = []

    def remember(key, value, box, weight):
        value = value.strip(" .,-–")
        if key == "brand":
            value = value.strip("?·")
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
        text = _display_text(line.text)
        # An ingredients paragraph is never a continuation of its heading.
        if re.match(r"^ingredients?(?:\s*[:\-]|$)", text, re.I):
            in_ingredients = True
            continue
        if in_ingredients and not LABEL.match(text):
            continue
        # A wrapped flavour can end its first line with a connector. Read it
        # before the ordinary title filter drops the unfinished first line.
        if (index + 1 < len(lines) and re.search(r"(?:\swith|[&+])$", text, re.I)
                and titles and _stacked(line, lines[index + 1])):
            below = lines[index + 1]
            combined = re.sub(r"\s*([&+])\s*", r" \1 ", text + " " + below.text.strip())
            if TASTE.fullmatch(combined) and adjacent(titles[-1][1], line):
                remember("flavour", combined, evidence([line, below]), .78)
                skip.add(index + 1)
                continue
        # Allow "protein" only in a complete heading, never from a nutrient row.
        if text.casefold() == "high" and index + 2 < len(lines):
            middle, noun = lines[index + 1:index + 3]
            if (middle.bbox[0] >= line.bbox[2] and middle.bbox[3] <= line.bbox[3]
                    and re.fullmatch(r"protein\s+(?:oats|bars?|shake|powder|cereal)", noun.text, re.I)
                    and _stacked(line, noun)):
                titles.append((text + " " + noun.text, evidence([line, noun])))
                skip.update((index + 1, index + 2))
                continue
            phrase = f"{text} {middle.text} {noun.text}"
            if (middle.text.casefold() == "protein" and CATEGORY.fullmatch(noun.text.rstrip("+"))
                    and _stacked(line, middle) and _stacked(middle, noun) and _usable(phrase)):
                titles.append((phrase, evidence([line, middle, noun])))
                skip.update((index + 1, index + 2))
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
        # A tight badge can lose the spaces around '&' or before 'Flavour'.
        if "&" in text:
            spaced = re.sub(r"\s*&\s*", " & ", text)
            if TASTE.fullmatch(spaced):
                text = spaced
        compact = re.fullmatch(r"(.{3,32}?)(flavou?r(?:ed)?)", text, re.I)
        if compact and TASTE.fullmatch(compact[1]):
            text = compact[1] + " " + compact[2]
        # A trademark can precede the product and its variant in the same
        # OCR line. Parse it before splitting off the trailing flavour.
        mark = TRADEMARK.fullmatch(text)
        if mark and not LABEL.search(mark[1]):
            remember("brand", mark[1], line, .88)
            text = mark[2] or ""
        elif not LABEL.search(text):
            logo = _marked_logo(text, line, markers)
            if logo:
                remember("brand", text, logo, .82)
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
                    value = _space_title(value)
                elif key == "flavour":
                    suffix = SUFFIX.fullmatch(value)
                    if suffix:
                        value = suffix[1]
                remember(key, value, source, .95)
            continue
        if not _usable(text) or line.bbox[2] - line.bbox[0] < _height(line):
            continue
        titles.append((_space_title(text), line))

    first_height = None
    if titles and "product_name" not in found:
        titles = _heading_order(titles)
        # A separate flavour ribbon above a named nut spread is distinct
        # from a flavour integral to the name, such as Chocolate Milk.
        for i, (variant, ribbon) in enumerate(titles[:-1]):
            if not TASTE.fullmatch(variant) or ribbon.confidence < .8:
                continue
            base, below = titles[i + 1]
            if i + 2 < len(titles) and _stacked(below, titles[i + 2][1]):
                base += " " + titles[i + 2][0]
            if (re.match(r"^(?:peanut|almond|cashew|nut)\s+(?:butter|spread)\b", base, re.I)
                    and _stacked(ribbon, below) and _height(ribbon) <= _height(below)):
                remember("flavour", variant, ribbon, .78)
                titles.pop(i)
                break
        display = None if in_ingredients else _overlapping_heading(boxes) or _range_heading(boxes)
        text, source, first_height = display or _title(titles)
        if CATEGORY.search(text) or (len(text) >= 4 and text.casefold() not in {"energy", "high"}):
            # A lone display word can be a logo even when both OCR passes agree.
            remember("product_name", text, source, _title_weight(text, found))

    product = found.get("product_name")
    if product:
        h = first_height or _height(product.box)
        if "brand" not in found:
            for reading in _logos(titles, product, h):
                remember("brand", *reading)
        if "flavour" not in found:
            for reading in _variants(titles, product, h):
                remember("flavour", *reading)
    return found


def _oriented_photo(boxes):
    """Rescue a single sideways title without guessing the order of rotated lines."""
    result = _read_photo(boxes)
    title = result.get("product_name")
    if (any(reading.weight >= .68 for reading in result.values())
            or any(re.match(r"^ingredients?\b", b.text, re.I) for b in boxes)):
        return result
    vertical = [b for b in boxes if _height(b) > 1.5 * (b.bbox[2] - b.bbox[0]) > 0
                and b.confidence >= .8 and len(b.text) >= 3]
    # Some bottles print the category vertically below a horizontal logo.
    # Only associate these two words when their geometry and prints agree.
    if title and len(vertical) == 1 and _logo_word(title.value) and title.box.confidence >= .9:
        noun = vertical[0]
        x, y, end, _ = noun.bbox
        left, _, right, bottom = title.box.bbox
        if (CATEGORY.fullmatch(noun.text) and noun.confidence >= .9
                and x <= (left + right) / 2 <= end and end - x >= 1.5 * _height(title.box)
                and -.3 <= (y - bottom) / _height(title.box) <= 1):
            return {"brand": Reading(title.value, title.box, .7),
                    "product_name": Reading(noun.text, noun, .52)}
    # On a rotated pack the only large readable word may be the name.
    # Require a dominant, high-quality word. Never replace a labelled field.
    if not result and vertical:
        best = max(vertical, key=lambda b: b.bbox[2] - b.bbox[0])
        width = best.bbox[2] - best.bbox[0]
        others = [min(b.bbox[2] - b.bbox[0], _height(b)) for b in boxes
                  if b is not best and b.confidence >= .55]
        if (best.confidence >= .92 and width >= 1.8 * max(others, default=0)
                and _usable(best.text) and _logo_word(best.text) and len(best.text) >= 4):
            return {"product_name": Reading(best.text, best, .48)}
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
    # A coined name can have excellent OCR but weak semantic confidence.
    # Prefer it to incidental rear text without raising its screening score.
    supported = (view == "front" and title.get("ocr_status") == "agree"
                 and title.get("ocr_confidence", 0) >= .85
                 and (fields.get("brand", {}).get("confidence", 0) >= .55
                      or (not title.get("ocr_disputed") and not _caption(title.get("value") or ""))))
    # An unreadable title on the front does not turn a stray back-panel
    # word into a product name. Explicit or well-supported titles still win.
    partial_front = view == "front" and any(
        (fields.get(key) or {}).get("detected") for key in ("brand", "flavour"))
    priority = 3 if detected and (confidence >= .55 or supported) else (
        2 if partial_front else int(detected))
    return (priority, detected, detected or supplemental > 0,
            view == "front", confidence, supplemental)
