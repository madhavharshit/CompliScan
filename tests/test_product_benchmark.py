from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

from app.declarations.extractor import extract_fields
from app.declarations.spatial import nearby_quantity
from app.ocr import OCRBox
from scripts.product_benchmark import (
    ROOT, build_review, checked_photo, export_yolo, outcome, score, source_url, validate,
)


def box(text, x, y, width, height=20, photo="back"):
    return OCRBox(text, .95, [x, y, x+width, y+height], image_id=photo,
                  original_text=text, normalized_text=text)


class SpatialTests(unittest.TestCase):
    def test_quantity_under_label_ignores_neighbouring_column(self):
        fields = extract_fields([box("NETQUANTITY:", 10, 10, 180),
                                 box("Nutrition", 400, 10, 120), box("250ml", 20, 35, 90)])
        self.assertEqual(fields["net_quantity"]["normalized_value"], "250 ml")
        self.assertEqual(fields["net_quantity"]["source_text"], "NETQUANTITY: 250ml")
        self.assertEqual(fields["net_quantity"]["bbox"], [10, 10, 190, 55])

    def test_spatial_pairing_rejects_ambiguous_or_unrelated_values(self):
        label = box("Net Weight", 10, 10, 140)
        for values in ([box("10g", 170, 10, 50), box("50g", 10, 35, 50)],
                       [box("10g", 170, 10, 50, photo="front")],
                       [box("10g", 800, 10, 50)]):
            self.assertEqual(nearby_quantity([label, *values]), (None, None))

    def test_bonus_needs_printed_and_consistent_total(self):
        for text, value in [("80g+10gEXTRA=90g", "90 g"), ("80g + 10g", None),
                            ("80g + 10g = 95g", None), ("80g + 10ml = 90g", None)]:
            fields = extract_fields([box("NET WEIGHT:", 0, 0, 150), box(text, 160, 0, 300)])
            self.assertEqual(fields["net_quantity"]["normalized_value"], value, text)

    def test_compact_price_origin_and_month(self):
        fields = extract_fields([box("MRPRS.", 0, 0, 80), box("10.00", 95, 0, 50),
                                 box("MadeInIndia", 0, 40, 130), box("Packaging:", 0, 80, 120),
                                 box("JUN/25", 135, 80, 100)])
        self.assertEqual(fields["mrp"]["normalized_value"], 10)
        self.assertEqual(fields["country_of_origin"]["normalized_value"], "India")
        self.assertEqual(fields["date"]["normalized_value"], "06/2025")
        expiry = extract_fields([box("Expiry:", 0, 0, 110), box("JUN/25", 120, 0, 100)])
        self.assertIsNone(expiry["date"]["value"])

    def test_overlapping_detection_with_price_and_split_unit(self):
        fields = extract_fields([box("total MRP 10.00", 0, 0, 220), box("80g", 20, 0, 50)])
        self.assertEqual(fields["mrp"]["normalized_value"], 10)
        fields = extract_fields([box("MRP 100", 0, 0, 180), box("g", 120, 0, 30)])
        self.assertIsNone(fields["mrp"]["value"])

    def test_preserve_horizontal_and_stacked_titles(self):
        fine = [box("Nutrition", 0, 150, 100), box("Net weight", 0, 200, 100),
                box("MRP 15", 0, 250, 100)]
        for second in (box("Milk", 135, 0, 100, 40), box("Milk", 0, 45, 100, 40)):
            fields = extract_fields([box("River", 0, 0, 120, 40), second, *fine])
            self.assertEqual(fields["product_name"]["value"], "River Milk")


class BenchmarkTests(unittest.TestCase):
    def setUp(self):
        self.rows = json.loads((ROOT / "benchmarks/india/pilot.json").read_text())

    def test_new_fronts_are_distinct_and_match_the_reported_scores(self):
        base = ROOT / "benchmarks/india"
        products, hashes = set(), set()
        for name in ("pilot", "holdout", "identity-round1", "identity-round2", "identity-unseen",
                     "identity-review", "closeups", "detector", "ink", "tiles"):
            for row in json.loads((base / f"{name}.json").read_text()):
                products.add(row["product"])
                hashes.add(row["sha256"])
        for split in ("independent", "development"):
            for row in json.loads((base / "identity-release" / f"{split}.json").read_text()):
                products.add(row["code"])
                hashes.update(v["sha256"] for v in row["photos"])
        for split, count, scores in (
                ("development", 28, {"before": (7, 8, 2), "first_pass": (9, 8, 2), "revised": (14, 13, 6)}),
                ("independent", 14, {"before": (3, 2, 1), "revised": (4, 2, 1)})):
            rows = json.loads((base / "identity-fronts" / f"{split}.json").read_text())
            self.assertEqual(len(rows), count)
            for row in rows:
                self.assertNotIn(row["product"], products)
                self.assertNotIn(row["sha256"], hashes)
                self.assertRegex(row["upload_sha256"], r"^[0-9a-f]{64}$")
                self.assertTrue(row["credit"] and row["source"].startswith("https://images.openfoodfacts.org/"))
                products.add(row["product"])
                hashes.add(row["sha256"])
            for version, expected in scores.items():
                actual = tuple(sum(outcome(key, row["expected"][key], row[version][key]) == "exact"
                                   for row in rows if key in row["expected"])
                               for key in ("brand", "product_name", "flavour"))
                self.assertEqual(actual, expected)

    def test_frozen_front_views_are_separate_from_development(self):
        manifest = ROOT / "benchmarks/india/holdout.json"
        rows = json.loads(manifest.read_text())
        validate(self.rows + rows)
        self.assertEqual(len(rows), 50)
        self.assertEqual(len({r["product"] for r in rows}), 50)
        self.assertEqual({r["split"] for r in rows}, {"test"})
        for row in rows:
            self.assertTrue(row["credit"] and source_url(row))
        results = json.loads((manifest.parent / "holdout-results.json").read_text())
        self.assertEqual(results["manifest_sha256"], sha256(manifest.read_bytes()).hexdigest())
        for run in results["runs"].values():
            self.assertEqual(sum(run["overall"].values()), sum(len(r["expected"]) for r in rows))
        adaptive = json.loads((manifest.parent / "adaptive-results.json").read_text())
        self.assertEqual(adaptive["manifest_sha256"], results["manifest_sha256"])
        regional = json.loads((manifest.parent / "region-results.json").read_text())
        self.assertEqual(regional["manifest_sha256"], adaptive["manifest_sha256"])
        self.assertEqual(regional["version"], adaptive["version"])
        self.assertEqual(sum(regional["overall"].values()), sum(len(r["expected"]) for r in rows))
        self.assertEqual(sum(regional["title_screening"]["selected"].values()), len(rows))
        corrected = json.loads((manifest.parent / "corrected-results.json").read_text())
        self.assertEqual(corrected["manifest_sha256"], regional["manifest_sha256"])
        self.assertEqual(corrected["version"], regional["version"])
        counts = corrected["corrections"]
        self.assertEqual(counts["applied"] + counts["unchanged"], len(rows))
        self.assertEqual(sum(corrected["title_screening"]["selected"].values()), len(rows))
        screening = adaptive["title_screening"]
        for key in ("selected", "comparison"):
            self.assertEqual(sum(screening[key].values()), len(rows))
        for label, total in adaptive["by_field"]["product_name"].items():
            self.assertEqual(sum(screening[status].get(label, 0)
                                 for status in ("PASS", "REVIEW", "NOT_ASSESSABLE")), total)

    def test_preview_cache_is_separate_and_only_reliable_readings_count(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "images").mkdir()
            (folder / "preview-ocr").mkdir()
            row = dict(self.rows[0], expected={"mrp": 25})
            path = folder / "images" / row["image"]
            Image.new("RGB", (200, 100)).save(path)
            row["sha256"] = sha256(path.read_bytes()).hexdigest()
            cache = folder / "preview-ocr" / (row["sha256"] + ".json")
            payload = dict(sha256=row["sha256"], engine={}, seconds=1,
                           boxes=[dict(text="MRP 25", bbox=[5, 5, 80, 20], confidence=.3)])
            cache.write_text(json.dumps(payload))
            with self.assertRaisesRegex(ValueError, "cache mismatch"):
                score([row], folder, "preview")
            payload["endpoint"] = "/api/preview"
            for confidence, label in ((.3, "missed"), (.99, "exact")):
                payload["boxes"][0]["confidence"] = confidence
                cache.write_text(json.dumps(payload))
                self.assertEqual(score([row], folder, "preview")["overall"], {label: 1})
            with self.assertRaises(FileNotFoundError):
                score([row], folder, "rapid")

    def test_adaptive_scoring_requires_matched_passes_and_records_review(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name in ("images", "ocr", "preview-ocr"):
                (folder / name).mkdir()
            row = dict(self.rows[0], expected={"product_name": "Green Tea"})
            path = folder / "images" / row["image"]
            Image.new("RGB", (400, 220)).save(path)
            row["sha256"] = sha256(path.read_bytes()).hexdigest()
            name = row["sha256"] + ".json"
            full = dict(sha256=row["sha256"], engine={"version": "1"}, seconds=1,
                        boxes=[dict(text="Black Tea", bbox=[20, 5, 300, 60], confidence=.8)])
            (folder / "ocr" / name).write_text(json.dumps(full))
            reduced = dict(full, endpoint="/api/preview",
                           boxes=[dict(text="Green Tea", bbox=[20, 5, 300, 60], confidence=.99)])
            cache = folder / "preview-ocr" / name
            for override, error in ((dict(endpoint="/api/analyze"), "cache mismatch"),
                                    (dict(sha256="wrong"), "cache mismatch"),
                                    (dict(engine={"version": "2"}), "Mixed RapidOCR")):
                cache.write_text(json.dumps(dict(reduced, **override)))
                with self.assertRaisesRegex(ValueError, error):
                    score([row], folder, "adaptive")
            cache.write_text(json.dumps(reduced))
            result = score([row], folder, "adaptive")
            self.assertEqual(result["title_screening"]["REVIEW"], {"exact": 1})
            self.assertEqual(result["title_screening"]["selected"], {"preview": 1})

    def test_regions_use_ocr_and_view_only_and_do_not_score_failed_inference(self):
        row = dict(self.rows[0], expected={"product_name": "Green Tea"}, view="front",
                   regions={"product_name": [0, 0, .1, .1]})
        with TemporaryDirectory() as tmp, patch("scripts.product_benchmark.FINETUNEOCR_URL",
                                                "http://127.0.0.1:8001"):
            folder = Path(tmp)
            (folder / "images").mkdir()
            path = folder / "images" / row["image"]
            Image.new("RGB", (400, 200)).save(path)
            row["sha256"] = sha256(path.read_bytes()).hexdigest()
            for cache, endpoint in (("ocr", "/api/analyze"), ("preview-ocr", "/api/preview")):
                (folder / cache).mkdir()
                payload = dict(sha256=row["sha256"], engine={"version": "fixture"},
                               endpoint=endpoint, boxes=[], seconds=0)
                (folder / cache / (row["sha256"] + ".json")).write_text(json.dumps(payload))
            with patch("app.regions.recognize_reduced") as service:
                service.return_value = ([box("Green Tea", 10, 5, 300)], (400, 150))
                result = score([row], folder, "regions")
                self.assertEqual(result["version"], {"version": "fixture"})
                self.assertEqual(result["title_screening"]["REVIEW"], {"exact": 1})
                self.assertEqual(result["region_counts"]["product_name"]["selected"], 1)
                self.assertEqual(service.call_args.args[0].shape[:2], (450, 1200))
                with patch("scripts.product_benchmark.capture_corrected") as correction:
                    correction.return_value = {"preprocessing": {"status": "unchanged", "steps": []}}
                    self.assertEqual(score([row], folder, "corrected")["corrections"], {"unchanged": 1})
                    correction.return_value = {"preprocessing": {"status": "unavailable"}}
                    with self.assertRaisesRegex(RuntimeError, "Incomplete corrected inference"):
                        score([row], folder, "corrected")
                service.side_effect = RuntimeError("busy")
                with self.assertRaisesRegex(RuntimeError, "Incomplete region inference"):
                    score([row], folder, "regions")

    def test_manifest_and_cross_split_guards(self):
        validate(self.rows)
        for key in ("group", "product", "sha256", "image", "id"):
            a, b = deepcopy(self.rows[:2])
            b["split"] = "test"
            b[key] = a[key]
            with self.assertRaises(ValueError, msg=key):
                validate([a, b])

    def test_invalid_region_and_image_path(self):
        for bad in ([-.1, 0, .9, .8], [.2, .4, .1, .7], [0, 0, 1, 1.1]):
            row = deepcopy(self.rows[0])
            row["regions"]["mrp"] = bad
            with self.assertRaises(ValueError):
                validate([row])
        with self.assertRaises(ValueError):
            validate([dict(self.rows[0], image="../photo.jpg")])

    def test_visible_and_absence_outcomes_are_separate(self):
        self.assertEqual(outcome("net_quantity", "1 L", "1l"), "exact")
        self.assertEqual(outcome("product_name", "Rice-Cakes", "rice cakes"), "exact")
        self.assertEqual(outcome("mrp", 5, 3), "wrong")
        self.assertEqual(outcome("mrp", 5, None), "missed")
        self.assertEqual(outcome("mrp", None, 5), "false_positive")
        self.assertEqual(outcome("mrp", None, None), "correct_absence")

    def test_new_identity_sets_have_distinct_product_codes_and_images(self):
        directory = ROOT / "benchmarks/india"
        prior = []
        for name in ("pilot", "holdout", "detector", "closeups", "tiles", "ink", "identity-review"):
            prior.extend(json.loads((directory / (name + ".json")).read_text()))
        for name, split in (("identity-round1", "dev"), ("identity-round2", "dev"),
                            ("identity-unseen", "test")):
            rows = json.loads((directory / (name + ".json")).read_text())
            validate(rows)
            self.assertEqual({row["split"] for row in rows}, {split})
            for key in ("product", "sha256"):
                ids = {row[key] for row in rows}
                self.assertEqual(len(rows), len(ids))
                self.assertTrue(ids.isdisjoint(row[key] for row in prior), (name, key))
            prior.extend(rows)

    def test_optional_identity_labels_and_paired_title_results(self):
        row = dict(self.rows[0], expected={"brand": "North Star", "flavour": "Mint"}, regions={})
        validate([row])
        self.assertEqual(outcome("brand", "North Star", "NORTHSTAR"), "exact")
        self.assertEqual(outcome("flavour", "Mint", "Lime"), "wrong")
        directory = ROOT / "benchmarks/india"
        baseline = json.loads((directory / "holdout-results.json").read_text())
        replay = json.loads((directory / "identity-results.json").read_text())
        self.assertEqual(replay["manifest_sha256"], baseline["manifest_sha256"])
        for mode, result in replay["runs"].items():
            self.assertEqual(result["before"], baseline["runs"][mode]["by_field"]["product_name"])
            self.assertEqual(sum(result["after"].values()), result["photos"])
            self.assertEqual(result["after"]["exact"] - result["before"]["exact"],
                             result["gained"] - result["lost"])

    def test_partial_labels_are_excluded_and_absences_export_empty(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "images").mkdir()
            rows = deepcopy(self.rows[:3])
            for n, row in enumerate(rows):
                path = folder / "images" / row["image"]
                Image.new("RGB", (100+n, 120)).save(path)
                row["sha256"] = sha256(path.read_bytes()).hexdigest()
            rows[1].update(expected={"mrp": 10}, regions={"mrp": [0, 0, .5, .5]})
            rows[2].update(expected={"mrp": None, "net_quantity": None}, regions={})
            validate(rows)
            dest = folder / "out"
            self.assertEqual(export_yolo(rows, folder, dest)["exported"], 2)
            labels = dest / "labels/dev"
            self.assertEqual(len((labels / (rows[0]["id"]+".txt")).read_text().splitlines()), 2)
            self.assertFalse((labels / (rows[1]["id"]+".txt")).exists())
            self.assertEqual((labels / (rows[2]["id"]+".txt")).read_text(), "")
            path.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                checked_photo(rows[2], folder)

    def test_review_escapes_inline_json(self):
        with TemporaryDirectory() as tmp:
            page = build_review([{"note": "</script><script>bad()"}], {}, Path(tmp))
            self.assertNotIn("</script><script>", page.read_text())


if __name__ == "__main__":
    unittest.main()
