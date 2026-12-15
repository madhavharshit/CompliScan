"""Evidence mapping, optional service failures and independent declaration review."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import numpy as np

from app.compliance import correct_declaration, evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.declarations.extractor import extract_fields
from app.ocr import OCRBox
from app.preprocessing import _original_box, _transform, apply_corrected, capture_corrected

RULES = load_rules(RULES_PATH)


def boxes(*lines, confidence=.99):
    return [OCRBox(line, confidence, [20, 10 + i*50, 180, 40 + i*50], "front", original_text=line)
            for i, line in enumerate(lines)]


def photo(full, corrected):
    # Corrected JPEG is a quarter turn of a 400 x 300 reduced image.
    meta = _transform(dict(steps=["orientation"], size=[300, 400], rotation_degrees=90,
                           inverse=[[0, -1, 399], [1, 0, 0], [0, 0, 1]]), (400, 300), (800, 600))
    quality = dict(width=800, height=600, sharpness_score=95, contrast_score=95, glare_score=95)
    return dict(image_id="front", boxes=full, corrected_boxes=corrected, preprocessing=meta, quality=quality)


def check(report, key):
    return next(c for c in report["checks"] if c["id"] == key)


class CorrectedReadings(unittest.TestCase):
    def test_rotation_preserves_native_boxes_and_reprojects_after_extraction(self):
        image = photo([], boxes("MRP", "Rs 25"))
        before = deepcopy(image)
        fields, audit = apply_corrected(extract_fields([]), image)
        self.assertEqual(fields["mrp"]["value"], "25")
        self.assertEqual(fields["mrp"]["bbox"], [618, 40, 778, 360])
        self.assertEqual(fields["mrp"]["image_id"], "front")
        self.assertEqual(audit["mrp"]["corrected_bbox"], [20, 10, 180, 90])
        self.assertEqual(image, before)

    def test_perspective_uses_all_four_corners_clips_and_rejects_degenerate_boxes(self):
        transform = dict(to_original=[[1, -1, 40], [1, 1, 0], [.001, 0, 1]])
        quality = dict(width=100, height=140)
        self.assertEqual(_original_box([0, 0, 100, 100], transform, quality), [0, 0, 100, 140])
        self.assertIsNone(_original_box([2, 0, 2, 1], transform, quality))
        self.assertIsNone(_original_box([300, 300, 310, 320], transform, quality))

    def test_sideways_match_prefers_tighter_high_confidence_box(self):
        raw = boxes("MRP 25")
        raw[0].bbox = [0, 0, 799, 599]
        image = photo(raw, boxes("MRP 25", confidence=.92))
        item = check(evaluate([image], RULES), "mrp")
        self.assertEqual(item["status"], "PASS")
        self.assertEqual(item["field"]["ocr_source"], "corrected")
        self.assertEqual(item["field"]["bbox"], [718, 40, 778, 360])
        self.assertEqual(raw[0].bbox, [0, 0, 799, 599])

    def test_sideways_company_line_detaches_unrelated_declarations_for_review(self):
        mixed = boxes("Packed by Oak Foods MRP 30 Net Weight 40g")
        image = photo(mixed, boxes("Packed by Oak Foods", confidence=.94))
        item = check(evaluate([image], RULES), "manufacturer")
        self.assertEqual(item["field"]["value"], "Packed by Oak Foods")
        self.assertEqual(item["status"], "REVIEW")

    def test_recovery_requires_review_and_does_not_invent_another_price(self):
        image = photo([], boxes("MRP 25", "MFD 08/2026", "Net wt 70g", "Imported by: Company"))
        assessment = evaluate([image], RULES)
        self.assertTrue(assessment["import_evidence"])
        for key in ("mrp", "date", "net_quantity", "manufacturer"):
            item = check(assessment, key)
            self.assertEqual(item["status"], "REVIEW")
            self.assertEqual(item["field"]["ocr_status"], "corrected_only")
        later = photo(boxes("MRP 30"), [])
        combined = reassess(assessment, [image], [later], RULES, "mrp")
        self.assertFalse(combined["conflicts"])
        self.assertEqual(check(combined, "mrp")["status"], "REVIEW")

    def test_preserve_disagreement_and_officer_edits_across_retake(self):
        image = photo(boxes("MRP 25", confidence=.77), boxes("MRP 35"))
        report = evaluate([image], RULES)
        self.assertEqual(check(report, "mrp")["status"], "REVIEW")
        self.assertEqual(report["fields"]["mrp"]["value"], "35")
        self.assertFalse(report["conflicts"])
        before = deepcopy(image)
        updated, _ = correct_declaration(dict(images=[image], compliance=report), RULES, "mrp", "25", "u", "now")
        later = reassess(updated, [image], [photo(boxes("MRP 40"), [])], RULES, "mrp")
        self.assertEqual(later["fields"]["mrp"]["value"], "25")
        self.assertEqual(later["conflicts"][0]["values"], [25, 40])
        self.assertEqual(image, before)

    def test_weak_corrected_value_cannot_override_original_or_clear_preview_conflict(self):
        image = photo(boxes("MRP 25"), boxes("MRP 80", confidence=.4))
        image.update(preview_boxes=boxes("MRP 35"), preview_size=[400, 300])
        item = check(evaluate([image], RULES), "mrp")
        self.assertEqual(item["field"]["value"], "25")
        self.assertEqual(item["status"], "REVIEW")

    @patch("app.preprocessing.recognize_reduced")
    def test_errors_and_malformed_geometry_fail_closed(self, service):
        image = np.zeros((64, 64, 3), np.uint8)
        valid = dict(steps=["contrast"], rotation_degrees=0, size=[64, 64], inverse=np.eye(3).tolist())
        for invalid in (None, {}, dict(valid, steps=["unknown"]), dict(valid, inverse=np.zeros((3, 3))),
                        dict(valid, inverse=np.full((3, 3), np.nan)), dict(valid, rotation_degrees=300)):
            service.return_value = (boxes("MRP 25"), invalid, (64, 64))
            self.assertEqual(capture_corrected(image, "a"), {"preprocessing": {"status": "unavailable"}})
        service.side_effect = RuntimeError("private")
        self.assertEqual(capture_corrected(image, "a"), {"preprocessing": {"status": "unavailable"}})

    @patch("app.preprocessing.recognize_reduced")
    def test_noop_cannot_contribute_readings(self, service):
        service.return_value = (boxes("MRP 99"), dict(steps=[], rotation_degrees=0, size=[64, 64],
                                                     inverse=np.eye(3).tolist()), (64, 64))
        result = capture_corrected(np.zeros((64, 64, 3), np.uint8), "a")
        self.assertNotIn("corrected_boxes", result)
        self.assertEqual(result["preprocessing"]["status"], "unchanged")
