import json
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np

from app import logos


class WordmarkTests(unittest.TestCase):
    def test_descriptors_only_use_annotated_development_images(self):
        base = Path(__file__).resolve().parents[1] / "benchmarks" / "india"
        dev = {r["product"]: r["expected"].get("brand") for n in (1, 2)
               for r in json.loads((base / f"identity-round{n}.json").read_text())
               if r["split"] == "dev"}
        crops = json.loads((base / "logo-regions.json").read_text())
        self.assertEqual([t[0] for t in logos._templates()], [c[1] for c in crops])
        for (code, name, box), (_, points, desc) in zip(crops, logos._templates(True)):
            self.assertEqual(dev[code], name)
            x, y, end, bottom = box
            self.assertTrue(0 <= x < end <= 1 and 0 <= y < bottom <= 1)
            self.assertEqual(points.shape, (len(desc), 2))
            self.assertGreaterEqual(len(points), 6)
            self.assertTrue(np.isfinite(desc).all())
            np.testing.assert_allclose(np.linalg.norm(desc, axis=1), 1, atol=1e-5)

    def test_fine_pass_only_retries_an_unmatched_large_front(self):
        image = np.zeros((900, 800, 3), np.uint8)
        match = (9, np.array([-3, 110, 302, 216]))
        with patch.object(logos, "_candidates", side_effect=[{}, {"Peak": match}]) as search:
            result = logos.wordmark(image, front=True)
            self.assertEqual(result, {"brand": "Peak", "bbox": [0, 110, 302, 216], "inliers": 9})
            self.assertEqual(search.call_args.kwargs, {"fine": True})
        for frame, front, candidates in [(image, False, {}), (image[:400, :400], True, {}),
                                         (image, True, {"Peak": match, "Bay": match})]:
            with patch.object(logos, "_candidates", return_value=candidates) as search:
                self.assertIsNone(logos.wordmark(frame, front=front))
                self.assertEqual(search.call_count, 1)

    def test_fine_pass_projects_matches_to_original_coordinates(self):
        image = np.zeros((990, 1000, 3), np.uint8)
        points = np.array([[0, 0], [30, 2], [60, 1], [0, 30], [30, 29], [60, 30]], np.float32)
        desc = np.eye(6, 128, dtype=np.float32)
        with patch.object(logos, "features", return_value=(points + 50, desc, .5)), \
                patch.object(logos, "_templates", return_value=[("Peak", points, desc)]):
            hits, rect = logos._candidates(image, fine=True)["Peak"]
        self.assertEqual(hits, 6)
        np.testing.assert_allclose(rect, [100, 100, 220, 160])

    def test_blank_frames_and_failed_optional_model_do_not_suggest_a_brand(self):
        blank = np.zeros((220, 280, 3), np.uint8)
        self.assertIsNone(logos.wordmark(blank, front=True))
        with patch.object(logos, "_candidates", side_effect=OSError):
            self.assertIsNone(logos.wordmark(blank))
