"""Replay synthetic OCR output. This suite does not estimate real image accuracy."""
import unittest

from app.compliance import evaluate, load_rules
from app.config import RULES_PATH
from app.ocr import OCRBox

RULES = load_rules(RULES_PATH)


def photo(*lines, face="front", quality=90):
    boxes = [
        OCRBox(line, .96, [10, 10 + i * 32, 260, 30 + i * 32],
               image_id=face, original_text=line)
        for i, line in enumerate(lines)
    ]
    return dict(image_id=face, boxes=boxes, quality={
        k: quality for k in ("sharpness_score", "contrast_score",
                             "glare_score", "quality_score")
    })


def package(price="120", date="08/2026", contact="18001234567"):
    return photo("TOMATO KETCHUP", "Manufactured by: ABC Foods Pvt Ltd",
                 "Address: 12 Market Road, Delhi 110001", "NET WT 70G",
                 "MRP Rs " + price, "MFD: " + date, "Consumer Care: " + contact)


def check(result, key):
    return next(c for c in result["checks"] if c["id"] == key)


class ScreeningTests(unittest.TestCase):
    def test_plain_price(self):
        result = evaluate([package()], RULES)
        self.assertEqual(result["fields"]["mrp"]["normalized_value"], 120.0)

    def test_split_price(self):
        result = evaluate([photo("MRP", "Rs 120")], RULES)
        self.assertEqual(result["fields"]["mrp"]["normalized_value"], 120.0)

    def test_price_on_front_and_weight_on_back(self):
        result = evaluate([photo("MRP", "Rs 120"), photo("NET WT 70G", face="back")], RULES)
        self.assertEqual(result["fields"]["mrp"]["normalized_value"], 120.0)

    def test_thousands_separator(self):
        result = evaluate([package(price="1,299")], RULES)
        self.assertEqual(result["fields"]["mrp"]["normalized_value"], 1299.0)

    def test_weight_is_not_price(self):
        self.assert_no_price("NET WT 70G")

    def test_date_is_not_price(self):
        self.assert_no_price("MFD 08/2026")

    def test_batch_is_not_price(self):
        self.assert_no_price("Batch 101")

    def assert_no_price(self, text):
        result = evaluate([photo("MRP", text)], RULES)
        self.assertIsNone(result["fields"]["mrp"]["value"])
        self.assertNotEqual(check(result, "mrp")["status"], "PASS")

    def test_impossible_month(self):
        result = evaluate([package(date="13/2026")], RULES)
        self.assertNotEqual(check(result, "date")["status"], "PASS")
        self.assertNotEqual(result["overall_status"], "COMPLIANT")

    def test_placeholder_contact(self):
        result = evaluate([package(contact="NA")], RULES)
        self.assertNotEqual(check(result, "consumer_care")["status"], "PASS")
        self.assertNotEqual(result["overall_status"], "COMPLIANT")

    def test_screening_and_capture_agree(self):
        result = evaluate([package()], RULES)
        if result["overall_status"] == "COMPLIANT":
            self.assertTrue(result["inspection_ready"], result["capture_recommendation"])

    def test_poor_photo_alone_does_not_prove_violation(self):
        p = package()
        # Synthetic quality inputs clear the upload threshold but score 44 for readability.
        p["quality"].update(sharpness_score=30, contrast_score=30,
                            glare_score=100, text_visibility_score=20, quality_score=43)
        result = evaluate([p], RULES)
        self.assertNotIn(result["overall_status"], ("COMPLIANT", "NON-COMPLIANT"))


if __name__ == "__main__":
    unittest.main()
