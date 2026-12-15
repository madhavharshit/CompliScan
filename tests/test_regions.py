"""Crop planning, independent extraction, provenance and conservative screening."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import numpy as np

from app.adaptive import readings
from app.compliance import correct_declaration, evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.ocr import OCRBox
from app.regions import capture_regions, photo_readings, plan_regions

RULES = load_rules(RULES_PATH)


def lines(*texts, confidence=.98):
    return [OCRBox(s, confidence, [20, 10+i*60, 380, 48+i*60], "a", original_text=s)
            for i, s in enumerate(texts)]


def photo(*texts, view="unknown", confidence=.85):
    return dict(boxes=lines(*texts, confidence=confidence), image_id="a", view=view,
                quality=dict(width=1000, height=800, sharpness_score=95, contrast_score=95, glare_score=95))


def region(image, key, *texts, confidence=.98):
    image.setdefault("regions", {})[key] = {"bbox": [100, 80, 300, 200], "size": [400, 240]}
    image.setdefault("region_boxes", {})[key] = lines(*texts, confidence=confidence)
    return image


def check(report, key):
    return next(c for c in report["checks"] if c["id"] == key)


class RegionTests(unittest.TestCase):
    def test_plan_clips_to_pixels_and_uses_label_cues_even_with_no_value(self):
        image = photo("Product name:", "M.R.P.", "Net wt.", "MFG Date")
        planned = plan_regions(image, readings(image)[0])
        self.assertEqual(set(planned), {"mrp", "product_name", "date", "net_quantity"})
        for x, y, r, b in planned.values():
            self.assertTrue(0 <= x < r <= 1000 and 0 <= y < b <= 800)
        self.assertGreater(planned["mrp"][2], 380)
        self.assertEqual(planned["product_name"][1], 0)

    def test_preview_anchor_projected_before_cropping(self):
        image = photo("EXP 05/28", "MFD BY ACME", "Serving size 100 g")
        self.assertNotIn("date", plan_regions(image, readings(image)[0]))
        image.update(preview_boxes=lines("MRP"), preview_size=[500, 400])
        planned = plan_regions(image, readings(image)[0])
        self.assertGreaterEqual(planned["mrp"][2], 760)
        self.assertNotIn("net_quantity", planned)

    @patch("app.regions.recognize_reduced")
    def test_no_unanchored_guess_and_shared_back_panel(self, service):
        image = photo()
        pixels = np.zeros((800, 1000, 3), dtype=np.uint8)
        fields = readings(image)[0]
        self.assertEqual(capture_regions(pixels, image, fields), ({}, {}))
        service.assert_not_called()
        image["view"] = "front"
        self.assertEqual(set(plan_regions(image, fields)), {"product_name"})
        image["view"] = "back"
        service.return_value = (lines("MRP 25", "MFD 08/26", "Net quantity 70 g"), [1280, 684])
        plans, raw = capture_regions(pixels, image, fields)
        service.assert_called_once()
        self.assertLessEqual(max(service.call_args.args[0].shape[:2]), 1280)
        self.assertEqual(set(raw), {"mrp", "date", "net_quantity"})
        self.assertEqual(len(plans), 3)

    @patch("app.regions.recognize_reduced", side_effect=RuntimeError("busy"))
    def test_outage_stops_additional_requests_and_keeps_prior(self, service):
        image = photo("MRP 25", "MFD 08/26", "NET WT 40g")
        fields = readings(image)[0]
        plans, raw = capture_regions(np.zeros((800, 1000, 3), dtype=np.uint8), image, fields)
        service.assert_called_once()
        image.update(regions=plans, region_boxes=raw)
        selected, _, audit = photo_readings(image)
        self.assertEqual(selected, fields)
        self.assertEqual(audit["date"]["status"], "unavailable")
        self.assertEqual(audit["date"]["prior"]["value"], "08/26")

    def test_all_fields_have_reversible_evidence_and_require_review_when_recovered(self):
        for key, text, value in (("product_name", "Product name: Green Tea", "Green Tea"),
                                 ("date", "MFG. DATE: 08/2026", "08/2026"),
                                 ("date", "PKD 12/25", "12/25"),
                                 ("mrp", "MRP Rs. 25", "25"),
                                 ("net_quantity", "Net wt. 70g", "70 g")):
            with self.subTest(key=key, text=text):
                image = region(photo(), key, text)
                original = deepcopy(image)
                item = check(evaluate([image], RULES), key)
                self.assertEqual(item["status"], "REVIEW")
                field = item["field"]
                self.assertEqual((field["value"], field["source_text"]), (value, text))
                self.assertEqual(field["ocr_status"], "region_only")
                self.assertEqual(field["ocr_source"], "region")
                self.assertEqual(field["bbox"], [110, 85, 290, 104])
                self.assertEqual(field["image_id"], "a")
                self.assertEqual(image, original)

    def test_no_unlabelled_or_mixed_expiry_promotion(self):
        for key, text in (("date", "EXP 08/2026"), ("date", "MFG 10/26 EXP 01/27"),
                          ("date", "MFD 31/02/25"), ("mrp", "Rs 30"), ("mrp", "MRP 0"),
                          ("net_quantity", "Serving size 20g")):
            self.assertFalse(photo_readings(region(photo(), key, text))[0][key]["detected"], text)

    def test_weak_readings_and_fragments_cannot_replace_or_complete_fields(self):
        image = region(photo("MRP 45"), "mrp", "MRP 50", confidence=.43)
        selected, _, audit = photo_readings(image)
        self.assertEqual(audit["mrp"]["status"], "weak")
        self.assertEqual(selected["mrp"]["value"], "45")
        self.assertFalse(photo_readings(region(photo("MRP"), "mrp", "25"))[0]["mrp"]["detected"])

    def test_multi_line_title_and_rejection_of_truncated_title(self):
        image = region(photo("Tea"), "product_name", "Green", "Tea")
        fields, _, audit = photo_readings(image)
        self.assertEqual(fields["product_name"]["value"], "Green Tea")
        self.assertEqual(audit["product_name"]["prior"]["value"], "Tea")
        image = region(photo("Green Tea"), "product_name", "Tea")
        item = check(evaluate([image], RULES), "product_name")
        self.assertEqual(item["field"]["value"], "Green Tea")
        self.assertEqual(item["status"], "REVIEW")

    def test_confirmation_does_not_clear_preview_disagreement(self):
        image = region(photo("MRP 25"), "mrp", "MRP 35")
        image.update(preview_boxes=lines("MRP 35"), preview_size=[500, 400])
        fields, comparison, audit = photo_readings(image)
        self.assertEqual(comparison["fields"]["mrp"]["status"], "disagree")
        self.assertEqual(audit["mrp"]["status"], "agree")
        self.assertEqual(fields["mrp"]["ocr_status"], "disagree")
        self.assertEqual(check(evaluate([image], RULES), "mrp")["status"], "REVIEW")

    def test_crop_price_does_not_add_a_sticker_or_hide_a_real_conflict(self):
        image = region(photo("MRP 25"), "mrp", "MRP 30")
        image["fields"], _, image["regions"] = photo_readings(image)
        report = evaluate([image], RULES)
        self.assertEqual(check(report, "mrp")["status"], "REVIEW")
        self.assertFalse(report["conflicts"])
        before = deepcopy(image)
        verified, _ = correct_declaration(dict(images=[image], compliance=report), RULES, "mrp", "25", "u", "now")
        same = reassess(verified, [image], [photo("MRP 25")], RULES, "mrp")
        self.assertFalse(same["conflicts"])
        other = reassess(verified, [image], [photo("MRP 40")], RULES, "mrp")
        self.assertEqual(other["conflicts"][0]["values"], [25, 40])
        self.assertEqual(other["fields"]["mrp"]["value"], "25")
        self.assertEqual(image, before)
        multi = region(photo(), "mrp", "MRP 5", "MRP 8")
        self.assertEqual(check(evaluate([multi], RULES), "mrp")["status"], "REVIEW")
        self.assertFalse(evaluate([multi], RULES)["conflicts"])

    def test_crop_only_price_on_another_photo_requires_review_in_either_order(self):
        original = photo("MRP 45")
        extra = region(photo(), "mrp", "MRP 50")
        for first, second in ((original, extra), (extra, original)):
            previous = evaluate([first], RULES)
            for report in (evaluate([first, second], RULES), reassess(previous, [first], [second], RULES, "mrp")):
                self.assertEqual(report["fields"]["mrp"]["value"], "45")
                self.assertEqual(check(report, "mrp")["status"], "REVIEW")
                self.assertFalse(report["conflicts"])

    def test_quantity_dimensions_and_cross_photo_dispute(self):
        image = region(photo("NET WT 500g"), "net_quantity", "Net wt 0.5kg")
        self.assertEqual(check(evaluate([image], RULES), "net_quantity")["status"], "PASS")
        other = region(photo("NET WT 500g"), "net_quantity", "Net wt 500ml")
        item = check(evaluate([image, other], RULES), "net_quantity")
        self.assertEqual(item["status"], "REVIEW")
        self.assertTrue(item["field"]["ocr_disputed"])
