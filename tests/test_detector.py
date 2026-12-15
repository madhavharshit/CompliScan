"""Real artifact smoke test, split isolation and optional proposal behavior."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import random
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

from app import detector
from app.adaptive import readings
from app.ocr import OCRBox
from app.regions import apply_regions, capture_regions
from scripts import detector_dataset as dataset


class CorpusTests(unittest.TestCase):
    def setUp(self):
        self.rows = json.loads(dataset.MANIFEST.read_text())

    def test_manifest_is_disjoint_and_supported(self):
        dataset.validate(self.rows)
        self.assertEqual(dataset.CLASSES, detector.CLASSES)
        for split in dataset.SPLITS:
            rows = [row for row in self.rows if row["split"] == split]
            self.assertEqual({key for row in rows for key in row["regions"]}, set(dataset.CLASSES))
            if split == "test":
                self.assertTrue(all(row.get("expected") for row in rows))

    def test_evaluation_matches_manifest_and_runtime_model(self):
        report = json.loads((dataset.LABELS / "detector-results.json").read_text())
        self.assertEqual(report["manifest_sha256"], hashlib.sha256(dataset.MANIFEST.read_bytes()).hexdigest())
        self.assertEqual(report["model_sha256"], detector.DIGEST)
        self.assertEqual(report["threshold"], detector.MIN_SCORE)
        test = [row for row in self.rows if row["split"] == "test"]
        self.assertEqual(report["photos"], len(test))
        for key, result in report["detection_iou50"].items():
            self.assertEqual(result["targets"], sum(key in r["regions"] for r in test))
        for score in report["ocr"].values():
            total = sum(score.get(key, 0) for key in ("wrong", "exact", "missed", "correct_absence", "false_positive"))
            self.assertEqual(total, sum(len(row["expected"]) for row in test))

    def test_reject_overlap_duplicates_invalid_geometry_and_reserved_photos(self):
        row = self.rows[0]
        for change in (dict(split="test"), dict(regions={"mrp": [0, 1, 1, .5]}),
                       dict(product="../tmp"), dict(group="amul"), dict(regions={"other": [0, 0, 1, 1]})):
            with self.assertRaises(ValueError):
                dataset.validate([dict(row, **change)])
        with self.assertRaises(ValueError):
            dataset.validate([row, row])
        other = next(r for r in self.rows if r["split"] == "val")
        with self.assertRaises(ValueError):
            dataset.validate([other, dict(row, group=other["group"])])

    def test_source_rejects_changed_bytes_without_overwriting(self):
        with TemporaryDirectory() as tmp, patch.object(dataset, "DATA", Path(tmp)):
            row = self.rows[0]
            folder = Path(tmp) / "images"
            folder.mkdir()
            source = folder / f"{row['product']}-{row['photo']}.jpg"
            source.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                dataset.source(row, True)
            self.assertEqual(source.read_bytes(), b"changed")

    def test_render_and_export(self):
        with TemporaryDirectory() as tmp:
            out = Path(tmp)
            for folder in ("images", "labels"):
                (out / folder / "train").mkdir(parents=True)
            rng = random.Random(dataset.SEED)
            for _ in range(20):
                image, regions = dataset.synthetic(rng, [None])
                dataset.validate([dict(self.rows[0], regions=regions)])
            dataset.write_sample(out, "train", "test", image, {"mrp": [0, .25, .5, .75]})
            values = (out / "labels/train/test.txt").read_text().split()
            self.assertEqual(list(map(float, values)), [0, .25, .5, .5, .5])


class DetectorTests(unittest.TestCase):
    def test_real_model_is_loadable_and_thread_safe(self):
        pixels = np.full((240, 320, 3), 127, dtype=np.uint8)
        with ThreadPoolExecutor(max_workers=3) as workers:
            results = list(workers.map(detector.detect, [pixels]*3))
        self.assertEqual(results[0]["status"], "ok")
        self.assertEqual(results, [results[0]]*3)
        self.assertTrue((pixels == 127).all())

    def test_failure_does_not_expose_paths_or_keep_using_an_invalid_file(self):
        with TemporaryDirectory() as tmp, patch.object(detector, "MODEL", Path(tmp)/"bad"):
            detector._network.cache_clear()
            for body in (None, b"wrong digest"):
                if body:
                    detector.MODEL.write_bytes(body)
                audit = detector.detect(np.zeros((25, 30, 3), np.uint8))
                self.assertEqual(audit["status"], "unavailable")
                self.assertEqual(audit["detections"], {})
                self.assertNotIn(tmp, str(audit))

    def test_letterboxing_rgb_and_padding_on_both_axes(self):
        for w, h in [(800, 400), (400, 800)]:
            image = np.zeros((h, w, 3), np.uint8)
            image[:, :, 2] = 255
            blob, pad = detector.letterbox(image)
            self.assertEqual(blob[0, :, detector.SIZE//2, detector.SIZE//2].tolist(), [1, 0, 0])
            self.assertAlmostEqual(float(blob[0, 0, 0, 0]), 114/255, places=5)
            x, y, rw, rh = pad
            head = np.zeros((1, 9, 7), np.float32)
            head[0, :4, :] = np.array([x+rw/2, y+rh/2, rw/2, rh/2])[:, None]
            head[0, 4, :3] = [.4, .9, .8]
            head[0, 4:, 3:] = .01
            head[0, 6, 4:] = [.95, .96, .99]
            head[0, 0, 4:] = [np.nan, -500, 5000]
            found = detector.decode(head, (w, h), pad)
            self.assertEqual(found, {"mrp": dict(bbox=[w//4, h//4, 3*w//4, 3*h//4], score=.9)})
        with self.assertRaises(ValueError):
            detector.decode(np.zeros((1, 6, 100)), (w, h), pad)

    @patch("app.regions.recognize_reduced")
    def test_proposals_obey_bounds_preserve_anchors_and_require_ocr(self, service):
        detections = {key: dict(bbox=[100, 10+i*90, 280, 50+i*90], score=.96)
                      for i, key in enumerate(detector.CLASSES)}
        photo = dict(quality=dict(width=800, height=600), image_id="a",
                     boxes=[OCRBox("MRP 25", .88, [10, 80, 180, 120], "a")],
                     detector=dict(detections=detections))
        pixels = np.zeros((600, 800, 3), dtype=np.uint8)
        full, _ = readings(photo)
        before = deepcopy(photo)
        service.return_value = ([], (500, 200))
        plans, raw = capture_regions(pixels, photo, full)
        self.assertNotIn("proposal", plans["mrp"])
        self.assertEqual(len(plans), 4)
        self.assertEqual(service.call_count, 4)
        self.assertEqual(apply_regions(full, dict(regions=plans, region_boxes=raw))[0], full)
        self.assertEqual(photo, before)
        service.return_value = ([OCRBox("Manufactured by: Sunrise Foods Ltd", .86, [0, 0, 400, 50], "a")],
                                (500, 200))
        plans, raw = capture_regions(pixels, photo, full, use_context=False)
        self.assertNotIn("mrp", plans)
        selected, audit = apply_regions(full, dict(regions=plans, region_boxes=raw))
        self.assertEqual(audit["manufacturer"]["proposal"], detections["manufacturer"])
        self.assertEqual(selected["manufacturer"]["ocr_status"], "region_only")
        self.assertLess(selected["manufacturer"]["confidence"], .96)
        self.assertEqual(selected["mrp"], full["mrp"])
