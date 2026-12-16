"""Date-role, geometry, custody and benchmark invariants."""
from copy import deepcopy
import json
import unittest
from unittest.mock import patch

import numpy as np

from app import ink
from app.declarations.date_roles import classify
from app.declarations.extractor import extract_fields
from app.ocr import OCRBox
from scripts import evaluate_ink as scoring


def line(text, x=40, y=40, w=100, h=20, confidence=.98, photo="a"):
    return OCRBox(text, confidence, [x, y, x+w, y+h], photo, original_text=text)


def photo(*boxes):
    return dict(image_id="a", quality=dict(width=800, height=600), boxes=list(boxes),
                ink_regions={}, ink_boxes={})


def values(*boxes):
    return [(role, field["value"]) for role, field in classify(boxes)]


class TestInk(unittest.TestCase):
    def test_inline_named_numeric_and_calendar(self):
        self.assertEqual(values(line("MFD 29 FEB 24 EXP 01/03/2025")),
                         [("date", "29/02/2024"), ("expiry", "01/03/2025")])
        self.assertEqual(values(line("EXP01/26 PKD02/25")), [("expiry", "01/26"), ("date", "02/25")])
        self.assertEqual(values(line("Packed on: MAY 25")), [("date", "05/2025")])
        for text in ("MFG 29/02/23", "MFD 11.50", "MFD BY: 02/25", "MFD 03/24 05/24",
                     "Best before 6 months from packing date", "PKD see neck 05/24",
                     "Lot 12/25", "MFG LIC 04/25", "01/24 03/25"):
            self.assertFalse(values(line(text)), text)

    def test_spatial_pair_requires_clear_order(self):
        labels = [line("PKD"), line("USE BY", y=80)]
        dates = [line("01/24", 180, 43), line("10/25", 180, 83)]
        self.assertEqual(values(*labels, *reversed(dates)), [("date", "01/24"), ("expiry", "10/25")])
        self.assertFalse(values(*labels, line("02/26", 180, 43), dates[1]))
        self.assertFalse(values(*labels, line("01/24", 180, 60)))
        self.assertFalse(values(labels[0], line("01/24", 180, confidence=.5)))
        self.assertFalse(values(labels[0], line("01/24", 600)))

    def test_ambiguous_and_officer_values_keep_prior(self):
        fields = extract_fields([line("MFD 01/25")])
        before = deepcopy(fields)
        image = photo(line("MFG 02/25"), line("EXP 01/24"))
        result, audit = ink.apply_ink(fields, image)
        self.assertTrue(result["date"]["ocr_disputed"])
        self.assertEqual(audit["status"], "ambiguous")
        self.assertEqual(fields, before)
        fields["date"]["officer_verified"] = True
        self.assertIs(ink.apply_ink(fields, image)[0], fields)

    def test_conflicting_expiry_cannot_fill_manufacture(self):
        fields = extract_fields([line("MFG 02/25")])
        result, audit = ink.apply_ink(fields, photo(line("EXP 02/25")))
        self.assertEqual(audit["prior"], fields["date"])
        self.assertTrue(audit["prior"]["detected"])
        self.assertFalse(result["date"]["detected"])
        result, audit = ink.apply_ink(fields, photo(line("MFD 04/24 EXP 02/25")))
        self.assertEqual(result["date"]["value"], "04/24")
        self.assertEqual(result["date"]["ocr_status"], "small_print_only")

    def test_separate_passes_photos_and_overlap_cannot_vote(self):
        image = photo(line("PKD"), line("EXP 04/26", photo="other"))
        image.update(preview_boxes=[line("01/24", 170)], preview_size=[800, 600])
        result, audit = ink.apply_ink(extract_fields([]), image)
        self.assertFalse(audit["date"] or audit["expiry"])
        image.update(boxes=[line("MFG 01/24")], preview_boxes=[line("MFD 01/2024")])
        _, audit = ink.apply_ink(extract_fields([]), image)
        self.assertEqual(len(audit["date"]), 1)
        image["preview_boxes"] = [line("MFG 02/24")]
        self.assertEqual(ink.apply_ink(extract_fields([]), image)[1]["status"], "ambiguous")

    def test_faint_strokes_and_no_source_mutation(self):
        pixels = np.full((120, 360, 3), 205, np.uint8)
        pixels[30:70, 60:62] = 190
        original = pixels.copy()
        enhanced = ink._enhance(pixels)
        self.assertGreater(np.ptp(enhanced), 40)
        np.testing.assert_array_equal(pixels, original)

    @patch("app.ink.recognize_reduced")
    def test_sideways_regions_project_back_and_skip_on_outage(self, service):
        pixels = np.zeros((600, 800, 3), np.uint8)
        image = photo(line("MFD", 200, 230, 20, 80))
        service.return_value = ([], (360, 260))
        captured = ink.capture_ink(pixels, image)
        self.assertEqual(service.call_count, 2)
        a, b = captured["ink_regions"].values()
        self.assertEqual(a["bbox"], [80, 0, 340, 550])
        for plan, expected in ((a, [100, 450, 120, 490]), (b, [300, 60, 320, 100])):
            self.assertEqual(ink._map([60, 20, 100, 40], dict(plan, size=[550, 260]),
                                      image["quality"]), expected)
        service.reset_mock()
        service.side_effect = RuntimeError("private")
        failed = ink.capture_ink(pixels, image)
        self.assertEqual(failed["ink_regions"]["0"]["status"], "unavailable")
        self.assertFalse(failed["ink_boxes"])
        ink.capture_ink(pixels, photo(line("no cues here")))
        ink.capture_ink(pixels, dict(image, tiles={"0": {"status": "unavailable"}}))
        service.assert_called_once()

    def test_benchmark_rejects_leaks_bad_panels_and_remote_ocr(self):
        rows = json.loads(scoring.MANIFEST.read_bytes())
        scoring.validate(rows)
        for change in ({"panel": [0, 0, 2, 2]}, {"product": rows[1]["product"]},
                       {"sha256": rows[1]["sha256"]}, {"expiry": "31/02/2025"}):
            with self.assertRaises(ValueError):
                scoring.validate([dict(rows[0], **change), *rows[1:]])
        with patch.object(scoring.baseline, "FINETUNEOCR_URL", "https://example.invalid"):
            with self.assertRaises(ValueError):
                scoring.evaluate(rows)
        self.assertFalse(scoring.localized([0, 0, 100, 100], rows[0]["panel"], (100, 100)))
