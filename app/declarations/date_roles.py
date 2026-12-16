"""Match printed dates to their headings within a single OCR pass."""
import re

from .extractor import make_field
from .spatial import evidence
from .stamps import _date
from .validation import normalized_date

HEADING = re.compile(
    r"(?<![a-z])(?P<expiry>exp(?:iry|ires)?(?:\.?\s*(?:dt|date))?|use\s*by|best\s*before)"
    r"|(?<![a-z])(?P<date>(?:m[. ]?f[. ]?[gd]|p[. ]?k[. ]?d)\.?(?:\s*(?:date|dt|on))?"
    r"|(?:manufacturing|packing)\s*date|packed\s*on|date\s*of\s*(?:packing|manufacture))",
    re.I)
TOKEN = re.compile(
    r"(?<![\w./-])(?:(?:\d{1,2}[./-])?\d{1,2}[./-](?:\d{4}|\d{2})"
    r"|(?:\d{1,2}[./ -]*)?(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[./ -]*(?:\d{4}|\d{2}))"
    r"(?![\w./-])", re.I)
NOT_VALUE = re.compile(r"\b(?:by\s*:|lic(?:ence)?|see|refer|months?|weeks?|days?|from|after)\b", re.I)


def headings(text):
    for match in HEADING.finditer(text):
        tail = text[match.end():]
        if re.match(r"[a-z]|[. :]*(?:by\b|lic|no\b|see\b|refer\b)", tail, re.I):
            continue
        if NOT_VALUE.search(tail) and not TOKEN.search(tail):
            continue
        yield match


def tokens(text):
    for match in TOKEN.finditer(text.upper()):
        value = _date(match[0])
        # A standalone decimal price has no calendar precision.
        if re.fullmatch(r"\d{1,2}\.\d{2}", match[0]) or not normalized_date(value):
            continue
        yield match, value


def _near(label, other):
    x, y, r, b = label.bbox
    u, v, s, t = other.bbox
    h = max(b-y, t-v)
    same_row = -.3*h <= u-r <= 10*h and abs(v+t-y-b) <= 1.7*h
    below = min(s, r) > max(u, x) and -.2*h <= v-b <= 1.4*h
    return same_row or below


def _reading(label, box, value):
    parts = [label] if box is label else [label, box]
    return make_field(value, evidence(parts), .85)


def classify(boxes):
    """Return complete readings. Two offset columns require both ordered headings."""
    labels, values = [], []
    for box in boxes:
        if box.confidence < .72:
            continue
        text = re.sub(r"\b(MFD|PKD|MFG|EXP)(?=\d)", r"\1 ", box.text.strip(), flags=re.I)
        marks = list(headings(text))
        dates = list(tokens(text))
        if marks and dates:
            for i, mark in enumerate(marks):
                end = marks[i+1].start() if i+1 < len(marks) else len(text)
                matches = [(m, v) for m, v in dates if mark.end() <= m.start() < end]
                if len(matches) == 1 and not text[mark.end():matches[0][0].start()].strip(" .:-"):
                    yield mark.lastgroup, _reading(box, box, matches[0][1])
        elif (len(marks) == 1 and not NOT_VALUE.search(text)
              and not text[marks[0].end():].strip(" .:-")):
            labels.append((marks[0].lastgroup, box))
        elif not marks and dates and not re.search(r"\b(?:batch|lot|mrp|rs)\b|₹", text, re.I):
            for match, value in dates:
                if not text[:match.start()].strip(" .:-") or len(dates) > 1:
                    values.append((box, value))
    if len(labels) == 2 and len(values) == 2 and {k for k, _ in labels} == {"date", "expiry"}:
        labels.sort(key=lambda pair: pair[1].bbox[1])
        values.sort(key=lambda pair: pair[0].bbox[1])
        (first, top), (_, bottom) = labels
        (a, start), (b, end) = values
        h = max(box.bbox[3] - box.bbox[1] for box in (top, bottom, a, b))
        if (first == "date" and bottom.bbox[1] - top.bbox[1] > .4*h
                and abs(top.bbox[0]-bottom.bbox[0]) < 2*h
                and abs(a.bbox[0]-b.bbox[0]) < 2*h
                and (a is b or b.bbox[1] - a.bbox[1] > .25*h)
                and all(-.4*h <= val.bbox[0]-lbl.bbox[2] <= 12*h
                        and abs(val.bbox[1]-lbl.bbox[1]) <= 5*h for lbl, val in ((top, a), (bottom, b)))):
            if normalized_date(start) < normalized_date(end):
                yield "date", _reading(top, a, start)
                yield "expiry", _reading(bottom, b, end)
            return
    for role, label in labels:
        close = [(box, v) for box, v in values if _near(label, box)]
        if len(close) == 1:
            box, value = close[0]
            if not any(key != role and _near(other, box) for key, other in labels):
                yield role, _reading(label, box, value)
