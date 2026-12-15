"""Advisory comparisons against photographed readings, never officer edits."""
import unicodedata
import re

from .adaptive import REVIEW_STATUSES
from .barcodes import valid_ean13
from .declarations.identity import identity_rank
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
    if (field.get("confidence", 0) < .55 or field.get("ocr_disputed")
            or field.get("ocr_status") in REVIEW_STATUSES):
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
        if key == "brand":
            names = {_name(name) for name in reference.split(",")}
            if left in names:
                return "match"
            if len(names) > 1:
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
    for key, attribute in (("product_name", "product_name"), ("net_quantity", "quantity"), ("brand", "brands")):
        field = fields.get(key) or {}
        reference = product.get(attribute)
        status = _compare(key, field, reference)
        # Catalogue titles sometimes include a logo or variant. Only allow
        # complete, independently read tokens from the same photograph.
        if key == "product_name" and status == "different" and field.get("image_id"):
            parts = []
            for extra in ("brand", "flavour"):
                item = fields.get(extra) or {}
                if (item.get("detected") and item.get("image_id") == field["image_id"]
                        and item.get("confidence", 0) >= .55 and not item.get("ocr_disputed")
                        and item.get("ocr_status") not in REVIEW_STATUSES):
                    parts.append(_name(item["value"]))
                else:
                    parts.append("")
            brand, flavour = parts
            title = _name(field["value"])
            if _name(reference) in {
                " ".join(filter(None, (b, *words)))
                for b in ("", brand)
                for words in ((title,), (title, flavour), (flavour, title))
            }:
                status = "match"
        comparisons[key] = {
            "ocr": field.get("value"), "image_id": field.get("image_id"),
            "catalogue": reference, "status": status,
        }
    return comparisons


def compare_recapture(result, additions):
    """Compare new photographic readings locally, retaining prior readings for absent fields."""
    snapshot = result["catalogue"]
    previous = (result.get("recaptures") or [{}])[-1].get("comparisons", snapshot["comparisons"])
    if not additions:
        return dict(previous)
    source = max(additions, key=lambda im: identity_rank(im["fields"], im.get("view")))
    readings = dict(source["fields"])
    quantities = [im["fields"]["net_quantity"] for im in additions
                  if im["fields"].get("net_quantity", {}).get("detected")]
    if quantities:
        readings["net_quantity"] = max(quantities, key=lambda field: field["confidence"])
    current = compare_fields(readings, snapshot["product"])
    return {**previous, **{key: item for key, item in current.items() if readings.get(key, {}).get("detected")}}
