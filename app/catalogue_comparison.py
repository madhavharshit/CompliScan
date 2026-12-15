"""Advisory comparisons against the initial OCR readings, never officer edits."""
from decimal import Decimal
import unicodedata
import re

from .barcodes import valid_ean13
from .declarations.validation import PLACEHOLDER, QUANTITY
from .open_food_facts import Catalogue

# Only convert within a physical dimension. Multipacks and bonus quantities
# without one explicit total need a human interpretation.
UNITS = {
    "mg": ("mass", 1), "g": ("mass", 1000), "kg": ("mass", 1000000),
    "ml": ("volume", 1), "cl": ("volume", 10), "l": ("volume", 1000),
    **{unit: ("count", 1) for unit in ("pc", "pcs", "piece", "pieces")},
}


def _quantity(text):
    match = QUANTITY.fullmatch(text.casefold())
    if not match:
        return None
    dimension, factor = UNITS[match[2]]
    value = Decimal(match[1]) * factor
    if value <= 0 or (dimension == "count" and value != value.to_integral_value()):
        return None
    return dimension, value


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
        left, right = _quantity(value), _quantity(reference)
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
        comparisons = {}
        for key, attribute in (("product_name", "product_name"), ("net_quantity", "quantity")):
            field = fields.get(key) or {}
            reference = result["product"].get(attribute)
            comparisons[key] = {
                "ocr": field.get("value"), "image_id": field.get("image_id"),
                "catalogue": reference, "status": _compare(key, field, reference),
            }
        result["comparisons"] = comparisons
    return result
