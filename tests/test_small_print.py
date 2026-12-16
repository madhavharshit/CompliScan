"""Isolation, independent annotation review and small-print inference contracts."""
from copy import deepcopy
from collections import Counter
import json
import hashlib
from pathlib import Path
import random
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from app import detector
from scripts import small_print as sp
from scripts import annotation_review as review
from scripts import evaluate_small_print as replay
from scripts.audit_closeups import audit
from scripts.evaluate_small_print import score, VALUES


class CloseupTests(unittest.TestCase):
    def setUp(self):
        self.prior, self.rows = sp.load()

    def test_real_photos_disjoint_and_transcriptions_cover_only_test(self):
        self.assertEqual(sp.CLASSES, detector.SMALL_CLASSES)
        test = {r["product"]+"-"+r["photo"]: r for r in self.rows if r["split"] == "test"}
        values = json.loads(VALUES.read_text())
        self.assertEqual(set(test), set(values))
        for key, row in test.items():
            self.assertEqual(set(row["regions"]), {k for k, v in values[key].items() if v is not None})
        report = json.loads((sp.base.LABELS / "closeup-results.json").read_text())["test"]
        self.assertEqual(report["manifest"], sp.digest())
        self.assertEqual(report["values_sha256"], hashlib.sha256(VALUES.read_bytes()).hexdigest())
        self.assertEqual(report["specialist"], detector.SMALL_DIGEST)
        self.assertEqual(report["baseline"], detector.DIGEST)
        self.assertEqual(report["threshold"], detector.MIN_SCORE)
        for counts in report["iou50"].values():
            for key in sp.CLASSES:
                self.assertEqual(counts[key]["targets"], sum(key in r["regions"] for r in test.values()))
        for totals in report["ocr"].values():
            scored = sum(totals.get(k, 0) for k in ("exact", "missed", "wrong", "correct_absence", "false_positive"))
            self.assertEqual(scored, sum(map(len, values.values())))
        for split in sp.base.SPLITS:
            self.assertEqual({k for r in self.rows if r["split"] == split for k in r["regions"]},
                             set(sp.CLASSES))
        self.assertFalse({r["sha256"] for r in self.rows} & {r["sha256"] for r in self.prior})

    def test_supplement_must_respect_existing_brands_and_digests(self):
        for changed in [dict(self.rows[0], split="test"), self.prior[0]]:
            with self.assertRaises(ValueError):
                sp.base.validate(self.prior+[changed])

    def test_zoom_uses_real_pixels_and_reprojects_whole_neighbours(self):
        image = Image.new("RGB", (1000, 800), "white")
        boxes = {"mrp": [.1, .1, .33, .18], "date": [.12, .19, .31, .23]}
        crops = list(sp.contextual_crops(image, boxes, random.Random(57)))
        self.assertTrue(crops)
        for crop, labels in crops:
            for name, (x, y, r, b) in labels.items():
                self.assertTrue(0 <= x < r <= 1 and 0 <= y < b <= 1)
                self.assertAlmostEqual((r-x)*crop.width, 1000*(boxes[name][2]-boxes[name][0]))
                self.assertAlmostEqual((b-y)*crop.height, 800*(boxes[name][3]-boxes[name][1]))
        self.assertEqual(list(sp.contextual_crops(image, {}, random.Random(57))), [])

    def test_review_filter_excludes_disputed_images_and_never_augments_evaluation(self):
        subset = [next(r for r in self.rows if r["split"] == s and r["regions"]) for s in sp.base.SPLITS]
        excluded = next(r for r in self.rows if r["regions"] and r not in subset)
        records = {r["sha256"]: r["regions"] for r in subset}
        records[excluded["sha256"]] = {}
        packet = dict(manifest=sp.digest(), reviewer="fixture", independent=True, records=records)
        with TemporaryDirectory() as tmp, patch.object(sp, "load", return_value=([], subset+[excluded])), \
                patch.object(sp.base, "_verified_bytes"), \
                patch.object(sp.base, "source", side_effect=lambda _: Image.new("RGB", (900, 700))):
            out = Path(tmp) / "export"
            sp.build(out, review=packet)
            info = json.loads((out/"sources.json").read_text())
            self.assertEqual(info["reviewer"], "fixture")
            self.assertTrue(info["review_filter"])
            self.assertNotIn(excluded["sha256"], info["included"])
            self.assertEqual(len(info["included"]), 3)
            for split in ("val", "test"):
                self.assertEqual(len(list((out/"images"/split).glob("*.jpg"))), 1)
                self.assertNotIn("zoom", info["counts"][split])
            with self.assertRaises(FileExistsError):
                sp.build(out)
            with self.assertRaises(ValueError):
                sp.build(out/"other", review=dict(packet, records={}))


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.rows = sp.load()[1][:4]
        self.first = self.rows[0]
        self.key = self.first["sha256"]
        self.packet = dict(manifest=sp.digest(), reviewer="fixture", independent=True,
                           records={self.key: deepcopy(self.first["regions"])})

    def test_export_hides_first_labels(self):
        with TemporaryDirectory() as tmp, patch.object(sp.base, "source", return_value=Image.new("RGB", (100, 90))):
            dest = Path(tmp)/"packet"
            review.packet([self.first], dest)
            html = (dest/"index.html").read_text()
            self.assertIn(self.key, html)
            for secret in (self.first["product"], self.first["group"], self.first["annotator"],
                           json.dumps(self.first["regions"]), "__BUNDLE__"):
                self.assertNotIn(secret, html)
            with self.assertRaises(FileExistsError):
                review.packet([self.first], dest)

    def test_reject_same_reviewer_missing_attestation_stale_and_malformed(self):
        with self.assertRaises(ValueError):
            review.read_review('{"records":{"a":{},"a":null}}')
        for change in [dict(reviewer=" CODEX "), dict(reviewer=""), dict(independent=False),
                       dict(independent=1), dict(manifest="stale"), dict(records={"other": {}}),
                       dict(records={self.key: {"bad": [0, 0, 1, 1]}}),
                       dict(records={self.key: {"mrp": [0, 0, True, .5]}}),
                       dict(records={self.key: {"mrp": [.5, 0, .1, .5]}})]:
            with self.assertRaises(ValueError):
                review.compare(self.rows, dict(self.packet, **change))

    def test_agreement_requires_identical_class_sets_and_overlap(self):
        original = deepcopy(self.rows)
        self.packet["records"][self.rows[1]["sha256"]] = None
        report = review.compare(self.rows, self.packet)
        self.assertEqual(report[self.key]["status"], "agreed")
        self.assertEqual(report[self.rows[1]["sha256"]]["status"], "uncertain")
        self.assertEqual(report[self.rows[2]["sha256"]]["status"], "pending")
        for boxes in ({}, {"mrp": [0, 0, .1, .1]}, {**self.first["regions"], "date": [0, 0, .5, .5]}):
            self.packet["records"][self.key] = boxes
            self.assertEqual(review.compare(self.rows, self.packet)[self.key]["status"], "disputed")
        self.assertEqual(self.rows, original)

    def test_ocr_cues_do_not_approve_boxes(self):
        check = audit(dict(mrp=[0, 0, .2, .2], date=[0, 0, .3, .3], net_quantity=[.1, .1, .2, .2]),
                      [("mrp", .1, .1), ("date", .8, .7), ("manufacturer", .5, .5)])
        self.assertEqual(check, dict(mrp="cue_inside", date="cue_outside", manufacturer="unlabelled_cue",
                                     net_quantity="no_cue"))
        saved = json.loads((sp.base.LABELS/"closeup-audit.json").read_text())
        self.assertEqual(saved["manifest"], sp.digest())
        self.assertEqual(set(saved["photos"]), {r["sha256"] for r in sp.load()[1]})

    def test_oversized_source_is_only_resized_for_ocr_and_not_written_back(self):
        row = next(r for r in sp.load()[1] if r["split"] == "test" and not r["regions"])
        image = Image.new("RGB", (100, 150))
        ok = dict(status="ok", detections={})
        with patch.object(replay, "MAX_DIMENSION", 90), \
                patch.object(replay, "FINETUNEOCR_URL", "http://localhost:8001"), \
                patch.object(sp, "load", return_value=([], [row])), \
                patch.object(sp.base, "source", return_value=image), \
                patch.object(detector, "detect_small_print", return_value=ok) as specialist, \
                patch.object(detector, "detect", return_value=ok) as baseline, \
                patch.object(replay, "recognize_image", return_value=[]) as service:
            result = replay.evaluate("test", True)
        self.assertEqual(specialist.call_args.args[0].shape, (150, 100, 3))
        self.assertEqual(baseline.call_args_list[0].args[0].shape, (150, 100, 3))
        self.assertEqual(baseline.call_args.args[0].shape, (90, 60, 3))
        self.assertEqual(service.call_args.args[0].shape, (90, 60, 3))
        self.assertEqual(image.size, (100, 150))
        self.assertEqual(len(result["resized_for_ocr"]), 1)


class SpecialistTests(unittest.TestCase):
    def test_runtime_specialist_has_distinct_class_order_and_no_title(self):
        blob, pad = detector.letterbox(np.zeros((200, 200, 3), np.uint8), 512)
        self.assertEqual(blob.shape, (1, 3, 512, 512))
        head = np.zeros((1, 8, 1))
        head[0, :, 0] = [256, 256, 256, 256, 0, 0, 0, .78]
        detections = detector.decode(head, (200, 200), pad, detector.SMALL_CLASSES)
        self.assertEqual(detections["manufacturer"]["bbox"], [50, 50, 150, 150])
        counts = {k: Counter() for k in sp.CLASSES}
        score(counts, {"manufacturer": [.25, .25, .75, .75]}, detections, (200, 200))
        self.assertEqual(counts["manufacturer"], dict(targets=1, proposals=1, matched=1))

    def test_supplement_never_replaces_a_prior_proposal(self):
        box = dict(bbox=[10, 20, 100, 35], score=.34)
        stronger = dict(bbox=[100, 20, 200, 35], score=.96)
        with patch.object(detector, "_detect", return_value=dict(status="ok", detections={"mrp": box})), \
                patch.object(detector, "detect_small_print", return_value=dict(
                    status="ok", detections={"mrp": stronger, "date": stronger})) as model:
            detector.detect(None)
            model.assert_not_called()
            result = detector.detect(None, supplement=True)
        self.assertEqual(result["detections"]["mrp"], box)
        self.assertEqual(result["detections"]["date"]["model_sha256"], detector.SMALL_DIGEST)
        self.assertNotIn("model_sha256", stronger)

    def test_base_outage_is_explicit_and_does_not_discard_the_specialist(self):
        price = dict(bbox=[20, 20, 180, 40], score=.6)
        with patch.object(detector, "_detect", side_effect=[
                dict(status="unavailable", detections={}),
                dict(status="ok", detections={"mrp": price})]):
            result = detector.detect(None, supplement=True)
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["detections"]["mrp"]["model_sha256"], detector.SMALL_DIGEST)
        self.assertEqual(result["small_print"]["detections"]["mrp"], price)

    def test_packaged_model_runs_and_damaged_specialist_keeps_baseline(self):
        pixels = np.zeros((400, 300, 3), np.uint8)
        self.assertEqual(detector.detect_small_print(pixels)["status"], "ok")
        original = detector.detect(pixels)
        with patch.object(detector, "SMALL_DIGEST", "bad"):
            result = detector.detect(pixels, supplement=True)
        self.assertEqual(result.pop("small_print")["status"], "unavailable")
        self.assertEqual(result, original)
