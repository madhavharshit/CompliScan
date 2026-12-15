"""Advisory comparisons against photographed readings, never officer edits."""
import unicodedata
import re

from .barcodes import valid_ean13
from .declarations.validation import PLACEHOLDER, normalized_quantity
from .open_food_facts import Catalogue


def _name(text):
    # Keep accents, combining marks and digits, including variant numbers.
    normalized = unicodedata.normalize("NFKC", text).casefold()
    # Preserve meaningful boundaries and decimal points in product variants.
    normalized = re.sub(r"(?<=\d)\.(?=\d)", " decimal ", normalized)
    spaced = "".join(c if unicodedata.category(c)[0] in "LMN" or c in "+%" else " "
                     for c in normalized)
    return " ".join(spaced.split())


def _compare(key, field, reference):
    value = field.get("value")
    if not field.get("detected") or not value or not reference:
        return "missing"
    if field.get("confidence", 0) < .55:
        return "uncertain"
    if PLACEHOLDER.fullmatch(value) or PLACEHOLDER.fullmatch(reference):
        return "missing"
    if key == "net_quantity":
        left, right = normalized_quantity(value), normalized_quantity(reference)
        if not left or not right or left[0] != right[0]:
            return "incomparable"
    else:
        left, right = _name(value), _name(reference)
        if not left or not right:
            return "incomparable"
    return "match" if left == right else "different"


def compare_catalogue(images: list[dict], fields: dict, catalogue: Catalogue) -> dict:
    codes = {code for image in images for code in image["barcodes"].get("ean13", [])
             if valid_ean13(code)}
    if not codes:
        return {"status": "no_code"}
    if len(codes) > 1:
        return {"status": "mixed_codes"}
    code = codes.pop()
    result = {
        "code": code, "provider": catalogue.host,
        "barcode_images": [image["image_id"] for image in images
                           if code in image["barcodes"].get("ean13", [])],
        **catalogue.lookup(code),
    }
    if result["status"] == "found":
        result["comparisons"] = compare_fields(fields, result["product"])
    return result


def compare_fields(fields, product):
    comparisons = {}
    for key, attribute in (("product_name", "product_name"), ("net_quantity", "quantity")):
        field = fields.get(key) or {}
        reference = product.get(attribute)
        comparisons[key] = {
            "ocr": field.get("value"), "image_id": field.get("image_id"),
            "catalogue": reference, "status": _compare(key, field, reference),
        }
    return comparisons


def compare_recapture(result, additions):
    """Compare new photographic readings locally, retaining prior readings for absent fields."""
    snapshot = result["catalogue"]
    previous = (result.get("recaptures") or [{}])[-1].get("comparisons", snapshot["comparisons"])
    readings = {}
    for key in previous:
        candidates = [im["fields"][key] for im in additions if im["fields"][key]["detected"]]
        if candidates:
            readings[key] = max(candidates, key=lambda field: field["confidence"])
    current = compare_fields(readings, snapshot["product"])
    return {**previous, **{key: current[key] for key in readings}}
