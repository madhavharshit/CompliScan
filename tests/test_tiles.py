"""Small-print evidence isolation, geometry, ambiguity and held-out scoring."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import numpy as np

from app.adaptive import readings
from app.compliance import correct_declaration, evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.ocr import OCRBox
from app.tiles import apply_tiles, capture_tiles, tile_rects

RULES = load_rules(RULES_PATH)


def box(text, x=30, y=40, confidence=.98, image_id="a", width=120):
    return OCRBox(text, confidence, [x, y, x + width, y + 40], image_id, original_text=text)


def photo(*tiles, full=()):
    return dict(image_id="a", boxes=list(full),
                quality=dict(width=1600, height=1200, sharpness_score=95, contrast_score=95, glare_score=95),
                tiles={str(i): dict(bbox=[200, 100, 800, 500], size=[1200, 800]) for i in range(len(tiles))},
                tile_boxes={str(i): boxes for i, boxes in enumerate(tiles)})


def apply(image):
    return apply_tiles(readings(image)[0], image)


def check(report, key):
    return next(c for c in report["checks"] if c["id"] == key)


class TileTests(unittest.TestCase):
    def test_full_coverage_overlap_and_bounded_cost(self):
        self.assertEqual(tile_rects(500, 430), [])
        self.assertEqual(tile_rects(120, 2000), [])
        for w, h, count in [(803, 701, 5), (2010, 883, 3), (805, 2401, 3), (1280, 1280, 5)]:
            cover = np.zeros((h, w), np.uint8)
            plans = tile_rects(w, h)
            self.assertEqual(len(plans), count)
            for x, y, r, b in plans:
                self.assertTrue(0 <= x < r <= w and 0 <= y < b <= h)
                cover[y:b, x:r] += 1
            self.assertTrue(cover.all())
            self.assertGreater(cover.max(), 1)

    @patch("app.tiles.recognize_reduced")
    def test_no_mutation_or_requests_for_complete_coverage(self, service):
        image = np.random.default_rng(58).integers(20, 180, (850, 1200, 3), dtype=np.uint8)
        before = image.copy()
        fields = readings(photo(full=[box("MRP 22"), box("MFD 09/2025", y=160),
                                      box("NET WT 30g", y=280)]))[0]
        self.assertEqual(capture_tiles(image, "a", fields), {})
        service.assert_not_called()
        service.side_effect = lambda crop, name: ([], crop.shape[1::-1])
        raw = capture_tiles(image, "a", readings(photo())[0])
        self.assertEqual(len(raw["tile_boxes"]), 5)
        for call in service.call_args_list:
            crop, name = call.args
            self.assertEqual(name, "a")
            self.assertLessEqual(max(crop.shape), 1280)
            self.assertFalse(np.shares_memory(crop, image))
        np.testing.assert_array_equal(image, before)

    @patch("app.tiles.recognize_reduced", side_effect=[([box("Net Wt. 25g")], (600, 480)), RuntimeError()])
    def test_busy_stops_later_requests_but_keeps_successes(self, service):
        item = photo(full=[box("MRP 80")])
        item.update(capture_tiles(np.zeros((1200, 1600, 3), np.uint8), "a", readings(item)[0]))
        self.assertEqual(service.call_count, 2)
        self.assertEqual(item["tiles"]["1"]["status"], "unavailable")
        result = evaluate([item], RULES)
        self.assertEqual(result["fields"]["net_quantity"]["value"], "25 g")
        self.assertEqual(check(result, "mrp")["status"], "PASS")

    def test_offset_stamp_projection_and_raw_text(self):
        item = photo([box("PKD."), box("22JUN24", 310, 55)])
        before = deepcopy(item)
        selected, audit = apply(item)
        date = selected["date"]
        self.assertEqual(date["value"], "22/06/2024")
        self.assertEqual(date["bbox"], [215, 120, 415, 148])
        self.assertEqual((date["source_text"], date["tile"], date["image_id"]), ("PKD. 22JUN24", "0", "a"))
        self.assertTrue(audit["date"]["selected"])
        self.assertEqual(item, before)
        self.assertEqual(check(evaluate([item], RULES), "date")["status"], "REVIEW")

    def test_valid_labels_and_named_months(self):
        for key, label, value in [
                ("mrp", "Max. Retail Price : ₹5/-", "5"),
                ("mrp", "M.R.P. Rs. 1,250.50 (incl. of all taxes)", "1250.50"),
                ("date", "MFG.DATE MAR.2026", "03/2026"),
                ("date", "PKD. ON 05.2025", "05/2025"),
                ("date", "MFD: 30 MAY 26", "30/05/2026"),
                ("net_quantity", "N.QTY:400g", "400 g"),
                ("net_quantity", "Net Vol. 100ml (3.38 FL.OZ)", "100 ml")]:
            with self.subTest(label=label):
                self.assertEqual(apply(photo([box(label)]))[0][key]["value"], value)

    def test_reject_weak_clipped_foreign_or_unlabelled_fragments(self):
        for boxes in ([box("MRP 45", confidence=.74)], [box("MRP 45", image_id="b")],
                      [box("MRP 45", x=1079)], [box("MRP 45", x=-5)], [box("MRP 45", width=0)],
                      [box("MRP"), box("54.00", x=850)], [box("MRP"), box("12345678", x=240)],
                      [box("05/03/26")], [box("MFD BY"), box("04/25", x=220)],
                      [box("NET QTY 50g + 10g")], [box("MRP3")], [box("MRP 19.999")],
                      [box("Net Wt."), box("Serving", y=85), box("30g", x=210, y=85)],
                      [box("MRP"), box("Unit sale price", y=80), box("0.20", x=300, y=80)],
                      [box("MFD 29/02/25")], [box("Best before 10/2027")]):
            with self.subTest(boxes=boxes):
                self.assertFalse(apply(photo(boxes))[1])
        self.assertFalse(apply(photo([box("MRP")], [box("100.00", x=280)]))[1])

    def test_use_by_guard_and_explicit_ordered_pair(self):
        self.assertFalse(apply(photo([box("MFD"), box("EXP", y=80), box("05/2025", 250, 80)]))[1])
        for text in ("09/2026", "10/26 & 01/25", "01/25 & 01/25", "03/25 & 14/25"):
            self.assertFalse(apply(photo([box("MFD & USE BY"), box(text, 200)]))[1])
        fields, _ = apply(photo([box("MFD & USE BY"), box("05/2025 & 06/2026", 200)]))
        self.assertEqual(fields["date"]["value"], "05/2025")

    @patch("app.tiles.recognize_reduced")
    def test_multiple_printed_dates_flag_existing_reading_without_replacing_it(self, service):
        item = photo(full=[box("MFD 10/02/26 09/08/26"), box("MRP 100", y=140),
                           box("Net weight 125g", y=240)])
        fields = readings(item)[0]
        capture = capture_tiles(np.zeros((800, 800, 3), np.uint8), "a", fields)
        service.assert_not_called()
        self.assertEqual(capture["tiles"], {})
        selected, audit = apply_tiles(fields, dict(item, **capture))
        self.assertEqual(audit["date"]["values"], ["10/02/26", "09/08/26"])
        self.assertEqual(selected["date"]["value"], fields["date"]["value"])
        self.assertNotIn("ocr_disputed", fields["date"])
        self.assertEqual(check(evaluate([item], RULES), "date")["status"], "REVIEW")
        fields["date"]["officer_verified"] = True
        self.assertFalse(apply_tiles(fields, item)[1])

    def test_repeated_or_invalid_date_is_not_a_second_date(self):
        for text in ("MFD 10/02/26 10-02-2026", "MFD 10/02/26 31/02/26"):
            self.assertNotIn("date", apply(photo(full=[box(text)]))[1])

    def test_overlap_is_one_observation_and_conflict_is_unresolved(self):
        item = photo([box("MRP 20.00")], [box("MRP 20")], [box("MRP 20")])
        fields, audit = apply(item)
        self.assertEqual(fields["_mrp_values"], [])
        self.assertIsNone(fields["mrp"]["full_mrp"])
        self.assertEqual(fields["mrp"]["confidence"], .833)
        self.assertTrue(audit["mrp"]["selected"])
        item["tile_boxes"]["2"] = [box("MRP 30")]
        fields, audit = apply(item)
        self.assertFalse(fields["mrp"]["detected"])
        self.assertEqual(len(audit["mrp"]["candidates"]), 2)
        result = evaluate([item], RULES)
        self.assertEqual(check(result, "mrp")["status"], "REVIEW")
        self.assertFalse(result["conflicts"])

    def test_new_pass_does_not_overwrite_prior_or_officer_decisions(self):
        item = photo([box("MRP 47"), box("PKD 02/26", y=120)], full=[box("MRP 25")])
        fields, audit = apply(item)
        self.assertEqual(fields["mrp"]["value"], "25")
        self.assertNotIn("mrp", audit)
        old = evaluate([item], RULES)
        confirmed, _ = correct_declaration(dict(compliance=old, images=[item]), RULES,
                                            "date", "01/26", "owner", "now")
        new = reassess(confirmed, [item], [photo([box("PKD 03/26")])], RULES, "date")
        self.assertEqual(new["fields"]["date"]["value"], "01/26")
        self.assertEqual(old["fields"]["date"]["value"], "02/26")

    def test_derived_price_is_not_a_second_sticker_on_retake(self):
        item = photo([box("MRP 47")])
        old = evaluate([item], RULES)
        result = reassess(old, [item], [photo(full=[box("MRP 25")])], RULES, "mrp")
        self.assertFalse(result["conflicts"])
        self.assertEqual(result["fields"]["mrp"]["value"], "25")
        self.assertEqual(check(result, "mrp")["status"], "REVIEW")

    def test_full_stamp_parser_has_distinct_provenance(self):
        item = photo(full=[box("PKD."), box("JAN.2025", x=260)])
        fields, _ = apply(item)
        self.assertEqual(fields["date"]["ocr_source"], "stamp")
        self.assertEqual(fields["date"]["tile"], "full")
