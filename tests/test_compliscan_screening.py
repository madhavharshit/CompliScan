"""Replay synthetic OCR output. This suite does not estimate real image accuracy."""
import unittest
from copy import deepcopy

from app.compliance import correct_declaration, evaluate, load_rules, reassess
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


class RecaptureTests(unittest.TestCase):
    def test_new_readings_fill_gaps_without_joining_lines_across_photos(self):
        old = [photo("MRP", "MFD 13/2026")]
        previous = evaluate(old, RULES)
        original = deepcopy(previous)
        new = [photo("Rs 80", "MFD 11/2026", "NET WT 70G", face="bottom")]
        result = reassess(previous, old, new, RULES, "date")
        self.assertEqual(check(result, "date")["status"], "PASS")
        self.assertEqual(result["fields"]["date"]["image_id"], "bottom")
        self.assertFalse(result["fields"]["mrp"]["detected"])
        self.assertEqual(check(result, "net_quantity")["status"], "PASS")
        self.assertEqual(previous, original)

    def test_verified_field_and_all_printed_prices_survive_multiple_batches(self):
        old = [package()]
        initial = evaluate(old, RULES)
        verified, _ = correct_declaration({"compliance": initial, "images": old},
                                          RULES, "mrp", "100", "owner", "today")
        second = [photo("MRP Rs 80", face="sticker")]
        revised = reassess(verified, old, second, RULES, "mrp")
        final = reassess(revised, old + second, [photo("MRP Rs 75")], RULES, "mrp")
        self.assertEqual(final["fields"]["mrp"], verified["fields"]["mrp"])
        self.assertEqual(final["conflicts"][0]["values"], [75, 80, 120])
        self.assertEqual(final["capture_recommendation"]["expected_fields"][0], "mrp")
        self.assertFalse(final["inspection_ready"])

    def test_quantity_units_conflicts_and_officer_resolution(self):
        first = [photo("NET WT 1 kg"), photo("NET WT 1000 g", face="back")]
        initial = evaluate(first, RULES)
        self.assertEqual(check(initial, "net_quantity")["status"], "PASS")
        next_view = [photo("NET WT 900 g", face="side")]
        revised = reassess(initial, first, next_view, RULES, "net_quantity")
        for result in [revised, evaluate(first + next_view, RULES)]:
            self.assertEqual(check(result, "net_quantity")["status"], "REVIEW")
            self.assertEqual(len(result["fields"]["net_quantity"]["alternatives"]), 2)
            self.assertEqual(result["summary"]["failed"], 0)
        verified, _ = correct_declaration({"compliance": revised, "images": first + next_view},
                                          RULES, "net_quantity", "900 g", "owner", "today")
        final = reassess(verified, first + next_view, [photo("NET WT 1 kg")], RULES, "package")
        self.assertEqual(check(final, "net_quantity")["status"], "PASS")
        self.assertEqual(final["fields"]["net_quantity"], verified["fields"]["net_quantity"])

    def test_invalid_closeup_does_not_displace_good_date_and_import_is_retained(self):
        old = [photo("MFD 09/2026", "Imported by: ABC Ltd")]
        previous = evaluate(old, RULES)
        updated = reassess(previous, old, [photo("MFD 13/2026", "Made in Japan")], RULES, "date")
        self.assertEqual(previous["fields"]["date"], updated["fields"]["date"])
        self.assertEqual(check(updated, "country_of_origin")["status"], "PASS")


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
