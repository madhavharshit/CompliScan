"""Replay package photos at the OCR-to-compliance boundary, without an OCR service."""
import unittest
from copy import deepcopy
from unittest.mock import Mock

from app.compliance import evaluate, load_rules
from app.config import RULES_PATH
from app.declarations.extractor import extract_fields
from app.ocr import OCRBox


RULES = load_rules(RULES_PATH)


def photo(image_id, *lines, top=10, confidence=0.96):
    boxes = []
    for index, text in enumerate(lines):
        y = top + index * 32
        boxes.append(
            OCRBox(text, confidence, [10, y, 180, y + 20], image_id=image_id, original_text=text)
        )
    return {
        "image_id": image_id,
        "boxes": boxes,
        "fields": extract_fields(boxes),
        "quality": {
            "sharpness_score": 90,
            "contrast_score": 90,
            "glare_score": 90,
            "quality_score": 90,
        },
    }


class MultiImageEvidenceTests(unittest.TestCase):
    def test_weight_on_back_cannot_become_price_on_front(self):
        front = photo("front", "MRP")
        back = photo("back", "NET WT 70G", top=42)
        for images in ([front, back], [back, front]):
            with self.subTest(first=images[0]["image_id"]):
                result = evaluate(images, RULES)
                mrp = next(c for c in result["checks"] if c["id"] == "mrp")
                self.assertEqual(mrp["status"], "NOT_ASSESSABLE")
                self.assertIsNone(mrp["field"]["value"])
                self.assertIn("mrp", result["capture_recommendation"]["expected_fields"])
                self.assertEqual(result["fields"]["net_quantity"]["value"], "70 g")

    def test_boxes_without_cached_fields_stay_on_their_own_photo(self):
        images = [photo("front", "MRP"), photo("back", "Rs 120", top=42)]
        for image in images:
            del image["fields"]
        result = evaluate(images, RULES)
        self.assertFalse(result["fields"]["mrp"]["detected"])
        self.assertFalse(result["conflicts"])

    def test_split_price_on_one_photo_and_quantity_on_another(self):
        front = photo("front", "MRP", "Rs 120")
        back = photo("back", "NET WT 70G")
        original = deepcopy([front["fields"], back["fields"]])
        fields = evaluate([front, back], RULES)["fields"]
        self.assertEqual(fields["mrp"]["normalized_value"], 120.0)
        self.assertEqual(fields["mrp"]["image_id"], "front")
        self.assertEqual(fields["net_quantity"]["image_id"], "back")
        self.assertEqual([front["fields"], back["fields"]], original)

    def test_strongest_evidence_wins_without_hiding_a_price_conflict(self):
        weak = photo("front", "MRP Rs 20", confidence=0.50)
        strong = photo("back", "MRP Rs 25", top=85)
        result = evaluate([weak, strong], RULES)
        price = result["fields"]["mrp"]
        self.assertEqual(price["value"], "25")
        self.assertEqual(price["image_id"], "back")
        self.assertEqual(price["source_text"], "MRP Rs 25")
        self.assertEqual(price["bbox"], strong["boxes"][0].bbox)
        self.assertEqual(result["overall_status"], "NON-COMPLIANT")
        self.assertEqual(len(result["conflicts"]), 1)
        self.assertEqual(result["conflicts"][0]["type"], "MRP_CONFLICT")
        self.assertEqual(result["conflicts"][0]["values"], [20.0, 25.0])

    def test_equal_prices_keep_first_source_without_a_conflict(self):
        result = evaluate([photo("front", "MRP Rs 20"), photo("back", "MRP 20.00")], RULES)
        self.assertEqual(result["fields"]["mrp"]["image_id"], "front")
        self.assertEqual(result["conflicts"], [])

    def test_two_prices_on_one_photo_are_both_checked(self):
        image = photo("front", "MRP Rs 25", "MRP Rs 20")
        del image["fields"]
        result = evaluate([image], RULES)
        self.assertEqual(result["conflicts"][0]["values"], [20.0, 25.0])

    def test_optional_display_hint_cannot_change_the_verdict(self):
        image = photo("front", "MFD")
        resolver = Mock(enabled=True)
        resolver.classify_label.return_value = {"field": "manufacturer"}
        image["fields"] = extract_fields(image["boxes"], resolver)
        self.assertTrue(image["fields"]["manufacturer"]["detected"])
        result = evaluate([image], RULES)
        self.assertFalse(result["fields"]["manufacturer"]["detected"])

    def test_empty_scan_still_reports_missing_fields(self):
        result = evaluate([], RULES)
        self.assertFalse(result["fields"]["mrp"]["detected"])
        self.assertTrue(result["capture_recommendation"]["capture_required"])
        self.assertEqual(result["conflicts"], [])
