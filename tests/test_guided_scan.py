"""Ordinary OCR on complete label lines, without enabling supplementary reads."""
import unittest

from app.compliance import evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.declarations.extractor import extract_fields
from app.ocr import OCRBox
from app.preview import hints_from_boxes

RULES = load_rules(RULES_PATH)


def panel(*texts, name="front"):
    boxes = [OCRBox(text, .97, [10, i*45, 310, i*45+25], image_id=name, original_text=text)
             for i, text in enumerate(texts)]
    return dict(boxes=boxes, image_id=name, view=name, fields=extract_fields(boxes),
                quality=dict(sharpness_score=93, contrast_score=90, glare_score=91))


def check(result, key):
    return next(row for row in result["checks"] if row["id"] == key)


class GuidedScanTests(unittest.TestCase):
    def test_inline_dates_on_normal_scan_keep_original_evidence_and_precision(self):
        for text, expected in [
            ("PKD. 22 APR 24", "22/04/2024"), ("MFG. DATE: 07.2025", "07/2025"),
            ("MFD 03.09.25 EXP 02.09.26", "03/09/25"), ("EXP01/26 PKD02/25", "02/25"),
        ]:
            with self.subTest(text=text):
                photo = panel(text, name="bottom")
                field = evaluate([photo], RULES)["fields"]["date"]
                self.assertEqual(field["value"], expected)
                self.assertEqual(field["source_text"], text)
                self.assertEqual(field["image_id"], "bottom")
                self.assertEqual(field["bbox"], [10, 0, 310, 25])
                self.assertEqual(hints_from_boxes(photo["boxes"])["fields"]["date"]["value"], expected)

    def test_expiry_relative_dates_and_ambiguous_stamps_do_not_pass(self):
        for text in ("EXP 12.2026", "MFD BY: 02/2025", "Use by 12/2025",
                     "Best before 3 months from packing date", "PKD 31 FEB 24",
                     "PKD 04/24 05/26", "PKD SEE BASE 02/25", "PKD 11.50"):
            self.assertFalse(panel(text)["fields"]["date"]["detected"], text)
        photo = panel("PKD 03/25", "MFD 01/25")
        self.assertEqual(check(evaluate([photo], RULES), "date")["status"], "REVIEW")
        self.assertFalse(hints_from_boxes(photo["boxes"])["fields"]["date"]["reliable"])

    def test_manufacturer_does_not_absorb_address_date_or_price(self):
        fields = panel("Mfg. by", "Orchard Foods Ltd", "123 Market Road, Delhi",
                       "Country of origin: India")["fields"]
        self.assertEqual(fields["manufacturer"]["value"], "Mfg. by Orchard Foods Ltd")
        self.assertEqual(fields["manufacturer"]["bbox"], [10, 0, 310, 70])
        self.assertEqual(fields["address"]["value"], "123 Market Road, Delhi")
        self.assertEqual(fields["address"]["bbox"], [10, 90, 310, 115])
        for label in ("MRP Rs 99", "PKD 08/26", "Batch 173", "Consumer service 1800000000"):
            other = panel("Manufactured by ABC Ltd", label)["fields"]
            self.assertEqual(other["manufacturer"]["value"], "Manufactured by ABC Ltd")
            self.assertFalse(other["address"]["detected"])
        dated = panel("Manufactured on: 08/2025")["fields"]
        self.assertFalse(dated["manufacturer"]["detected"])
        self.assertEqual(dated["date"]["value"], "08/2025")

    def test_print_variants(self):
        for text, expected in (("NET VOL. 100ml", "100 ml"), ("Net Wt.: 85g", "85 g"),
                               ("Net volume: 0.5L", "0.5 l")):
            self.assertEqual(panel(text)["fields"]["net_quantity"]["value"], expected)
        self.assertEqual(panel("MRP. : Rs. 89")["fields"]["mrp"]["value"], "89")
        self.assertEqual(panel("MRP (Incl.of all taxes) Rs 149")["fields"]["mrp"]["value"], "149")

    def test_unlabelled_amount_requires_review_until_back_label_arrives(self):
        front = panel("Orchard apple juice", "250ml")
        prior = evaluate([front], RULES)
        quantity = check(prior, "net_quantity")
        self.assertEqual(quantity["status"], "REVIEW")
        self.assertEqual(quantity["field"]["value"], "250 ml")
        self.assertEqual(quantity["field"]["source_text"], "250ml")
        self.assertFalse(hints_from_boxes(front["boxes"])["fields"]["net_quantity"]["reliable"])
        back = panel("Net volume: 250 ml", name="back")
        updated = reassess(prior, [front], [back], RULES, "package")
        self.assertEqual(check(updated, "net_quantity")["status"], "PASS")
        self.assertEqual(updated["fields"]["net_quantity"]["image_id"], "back")
        self.assertEqual(prior["fields"]["net_quantity"]["image_id"], "front")

    def test_ambiguous_amounts_are_not_suggested(self):
        for other in ("Per", "Nutrition facts", "100 g", "Serving size", "Sugar",
                      "2 x", "Sodium", "plus 50g", "Free", "Extra", "0.5L"):
            self.assertFalse(panel(other, "250ml")["fields"]["net_quantity"]["detected"], other)
        self.assertFalse(panel("250ml")["fields"]["net_quantity"]["detected"])
