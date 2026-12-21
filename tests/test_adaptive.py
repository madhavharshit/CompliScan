"""Paired OCR screening, source coordinates and audit preservation."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import cv2
import numpy as np

from app import preview
from app.adaptive import readings, select_fields
from app.compliance import correct_declaration, evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.declarations.extractor import extract_fields
from app.ocr import OCRBox

RULES = load_rules(RULES_PATH)


def boxes(lines, confidence=.99):
    return [OCRBox(line, confidence, [10, i*60, 190, i*60+28], image_id="front", original_text=line)
            for i, line in enumerate(lines)]


def photo(full, reduced, confidence=.99, other=.99):
    quality = dict(width=1000, height=800, sharpness_score=90, contrast_score=90, glare_score=90)
    image = dict(boxes=boxes(full, confidence), preview_boxes=boxes(reduced, other),
                 preview_size=[500, 400], image_id="front", quality=quality)
    image["fields"], image["adaptive_ocr"] = readings(image)
    return image


def check(report, key="mrp"):
    return next(c for c in report["checks"] if c["id"] == key)


class AdaptiveOCR(unittest.TestCase):
    def test_close_title_tie_prefers_brand_support_but_keeps_both_readings(self):
        image = photo(["Herbal Tea"], ["Brand: Alpine", "Spiced Tea"])
        reading = image["fields"]["product_name"]
        self.assertEqual((reading["value"], reading["ocr_source"]), ("Spiced Tea", "preview"))
        self.assertEqual(image["fields"]["brand"]["value"], "Alpine")
        pair = image["adaptive_ocr"]["fields"]["product_name"]
        self.assertEqual(pair["full"]["value"], "Herbal Tea")
        self.assertEqual(pair["preview"]["value"], "Spiced Tea")
        self.assertEqual(check(evaluate([image], RULES), "product_name")["status"], "REVIEW")

    def test_agreement_on_claim_does_not_auto_pass_as_title(self):
        image = photo(["Zero Sugar"], ["Zero Sugar"])
        self.assertEqual(image["fields"]["product_name"]["ocr_status"], "agree")
        self.assertEqual(check(evaluate([image], RULES), "product_name")["status"], "REVIEW")

    def test_close_title_tie_retains_complete_identity_and_disagreement(self):
        image = photo(["Lime Sparkling Water", "Lemon Flavour"], ["Spring Water"])
        fields = image["fields"]
        self.assertEqual(fields["product_name"]["value"], "Lime Sparkling Water")
        self.assertEqual(fields["flavour"]["value"], "Lemon")
        self.assertEqual(fields["product_name"]["ocr_status"], "disagree")
        self.assertEqual(image["adaptive_ocr"]["fields"]["product_name"]["preview"]["value"], "Spring Water")
        self.assertEqual(check(evaluate([image], RULES), "product_name")["status"], "REVIEW")

    def test_equivalent_fields_and_native_coordinates(self):
        image = photo(["MRP 1,000.00", "Net weight 0.5 kg", "MFD 2026/08"],
                      ["MRP 1000", "Net weight 500g", "MFD 8-26"], .74)
        before = deepcopy(image)
        report = evaluate([image], RULES)
        for key in ("mrp", "net_quantity", "date"):
            item = check(report, key)
            self.assertEqual(item["status"], "PASS")
            field = item["field"]
            self.assertEqual((field["ocr_status"], field["ocr_source"]), ("agree", "preview"))
            pair = image["adaptive_ocr"]["fields"][key]
            self.assertEqual(field["confidence"], pair["preview"]["confidence"])
            self.assertEqual(field["bbox"], [v * 2 for v in pair["preview"]["bbox"]])
            self.assertEqual(field["image_id"], "front")
        self.assertEqual(image, before)

    def test_malformed_date_loses_even_at_higher_confidence(self):
        image = photo(["MFD 13/26"], ["MFD 08/26"], .99, .7)
        item = check(evaluate([image], RULES), "date")
        self.assertEqual(item["status"], "REVIEW")
        self.assertEqual(item["field"]["ocr_source"], "preview")
        self.assertEqual(item["field"]["ocr_status"], "disagree")

    def test_dates_with_different_precision_and_incompatible_units(self):
        image = photo(["MFD 01/08/2026", "Net wt 500g"], ["MFD 08/26", "Net wt 500ml"])
        for key in ("date", "net_quantity"):
            self.assertEqual(image["fields"][key]["ocr_status"], "disagree")
            self.assertEqual(image["fields"][key]["ocr_source"], "full")

    def test_preview_only_requires_review_and_triggers_origin_check(self):
        report = evaluate([photo(["MRP 20"], ["Net wt 50g", "Imported by: ABC Ltd"])], RULES)
        self.assertEqual(check(report)["field"]["ocr_status"], "full_only")
        self.assertEqual(check(report)["status"], "PASS")
        self.assertEqual(check(report, "net_quantity")["status"], "REVIEW")
        self.assertEqual(check(report, "country_of_origin")["status"], "NOT_ASSESSABLE")
        self.assertFalse(report["inspection_ready"])

    def test_weak_agreement_gets_no_boost_or_cross_pass_join(self):
        image = photo(["MRP 10", "Net wt"], ["MRP 10", "50g"], .46, .5)
        report = evaluate([image], RULES)
        self.assertEqual(check(report)["status"], "REVIEW")
        self.assertEqual(check(report)["field"]["ocr_status"], "agree")
        self.assertFalse(report["fields"]["net_quantity"]["detected"])

    def test_title_disagreement_keeps_identity_together(self):
        full, reduced = extract_fields([]), extract_fields([])
        for key, value in (("product_name", "Tea"), ("brand", "Star"), ("flavour", "Mint")):
            full[key].update(value=value, detected=True, confidence=.91)
        reduced["product_name"].update(value="Green Tea", detected=True, confidence=.89)
        reduced["brand"].update(value="Leaf", detected=True, confidence=.7)
        selected, audit = select_fields(full, reduced, (200, 100), (100, 50))
        self.assertEqual(selected["brand"]["value"], "Leaf")
        self.assertEqual(selected["product_name"]["ocr_source"], "preview")
        self.assertIsNone(selected["flavour"]["value"])
        self.assertEqual(audit["fields"]["flavour"]["full"]["value"], "Mint")
        reduced["product_name"]["confidence"] = .53
        selected, _ = select_fields(full, reduced, (200, 100), (100, 50))
        self.assertEqual(selected["product_name"]["ocr_source"], "full")
        self.assertEqual(selected["flavour"]["value"], "Mint")

    def test_wrong_preview_price_never_becomes_an_extra_sticker(self):
        image = photo(["MRP 25"], ["MRP 35"], .8)
        report = evaluate([image], RULES)
        self.assertEqual(check(report)["status"], "REVIEW")
        self.assertEqual(report["conflicts"], [])
        self.assertEqual(report["fields"]["mrp"]["normalized_value"], 35)
        result = dict(images=[image], compliance=report)
        before = deepcopy(result)
        corrected, event = correct_declaration(result, RULES, "mrp", "25", "officer", "now")
        self.assertEqual(event["before"], "35")
        self.assertEqual(result, before)
        self.assertEqual(check(corrected)["status"], "PASS")
        for value, conflict in (("25", []), ("35", [25, 35])):
            later = reassess(corrected, [image], [photo(["MRP " + value], [])], RULES, "mrp")
            self.assertEqual([p for c in later["conflicts"] for p in c["values"]], conflict)
            self.assertEqual(later["fields"]["mrp"]["value"], "25")

    def test_multiple_prices_and_disputes_survive_selection(self):
        image = photo(["MRP 25"], ["MRP 25", "MRP 35"], .75, .8)
        del image["adaptive_ocr"]  # Screening recomputes the comparison from raw boxes.
        del image["fields"]
        report = evaluate([image, photo(["MRP 25"], ["MRP 25"])], RULES)
        self.assertEqual(report["conflicts"], [])
        self.assertEqual(check(report)["status"], "REVIEW")
        multiple = photo(["MRP 25", "MRP 35"], ["MRP 25"])
        self.assertEqual(evaluate([multiple], RULES)["conflicts"][0]["values"], [25, 35])

    def test_weak_full_price_in_a_retake_survives_stronger_preview_on_another_photo(self):
        original = photo(["MRP 10"], [])
        weak = photo(["MRP 25"], [], .6)
        single = photo([], ["MRP 40"])
        result = reassess(evaluate([original], RULES), [original], [weak, single], RULES, "mrp")
        self.assertEqual(result["conflicts"][0]["values"], [10, 25])

    def test_disagreement_on_another_photo_survives_retake_until_verified(self):
        original = photo(["MRP 10"], ["MRP 10"])
        extra = photo(["MRP 10"], ["MRP 40"], .7, .8)
        result = reassess(evaluate([original], RULES), [original], [extra], RULES, "date")
        self.assertEqual(result["fields"]["mrp"]["value"], "10")
        self.assertTrue(check(result)["field"]["ocr_disputed"])
        self.assertEqual(check(result)["status"], "REVIEW")
        self.assertFalse(result["conflicts"])
        verified, _ = correct_declaration(dict(images=[original, extra], compliance=result),
                                           RULES, "mrp", "10", "id", "now")
        self.assertEqual(check(verified)["status"], "PASS")

    def test_server_preview_is_bounded_rebound_and_releases_capacity(self):
        raw = boxes(["MRP 25"])
        image = np.zeros((900, 1800, 3), dtype=np.uint8)
        with patch.object(preview, "recognize_preview", side_effect=[RuntimeError(), raw]) as service:
            with self.assertRaises(RuntimeError):
                preview.recognize_reduced(image, "b")
            result, size = preview.recognize_reduced(image, "b")
            jpeg = service.call_args.args[0]
            self.assertLessEqual(len(jpeg), preview.MAX_BYTES)
            self.assertEqual(cv2.imdecode(np.frombuffer(jpeg, np.uint8), 1).shape[:2], (640, 1280))
            self.assertEqual(size, (1280, 640))
            self.assertEqual(result[0].image_id, "b")
            self.assertEqual(raw[0].image_id, "front")
            with patch.object(preview, "MAX_BYTES", 1), self.assertRaises(ValueError):
                preview.recognize_reduced(image, "c")
            self.assertEqual(service.call_count, 2)
