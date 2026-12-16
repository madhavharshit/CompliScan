"""Unseen product exclusions and published benchmark consistency."""
from collections import Counter
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

from scripts import evaluate_tiles as benchmark


class BenchmarkTests(unittest.TestCase):
    def test_reject_leakage_and_invalid_manifest(self):
        rows = json.loads(benchmark.MANIFEST.read_text())
        benchmark.validate(rows)
        prior = json.loads(benchmark.dataset.MANIFEST.read_text())[0]
        for data in ([], rows + rows[:1], [dict(rows[0], product=prior["product"])],
                     [dict(rows[0], sha256=prior["sha256"])], [dict(rows[0], stamp=["absent"])],
                     [dict(rows[0], expected=dict(date="13/2027"))]):
            with self.assertRaises(ValueError):
                benchmark.validate(data)

    @patch("scripts.evaluate_tiles.FINETUNEOCR_URL", "https://example.org")
    def test_replay_rejects_remote_service(self):
        with self.assertRaisesRegex(ValueError, "local"):
            benchmark.evaluate(json.loads(benchmark.MANIFEST.read_text()))

    def test_published_counts_recompute_from_predictions(self):
        data = benchmark.MANIFEST.read_bytes()
        rows = json.loads(data)
        report = json.loads((benchmark.dataset.LABELS / "tile-results.json").read_text())
        self.assertEqual(report["manifest_sha256"], sha256(data).hexdigest())
        self.assertEqual(report["products"], len({r["product"] for r in rows}))
        self.assertEqual(report["photos"], len(rows))
        self.assertEqual(len(report["cases"]), len(rows))
        self.assertEqual(report["tile_reads"], sum(case["reads"] for case in report["cases"]))
        for mode, groups in report["totals"].items():
            counts = {key: Counter() for key in groups}
            for row, case in zip(rows, report["cases"]):
                self.assertEqual(case["id"], row["product"] + "-" + row["photo"])
                self.assertLessEqual(case["reads"], 5)
                for k, target in row["expected"].items():
                    status = benchmark.outcome(k, target, case[mode][k])
                    counts[k][status] += 1
                    counts["all"][status] += 1
                    if k in row["stamp"]:
                        counts["stamp"][status] += 1
            self.assertEqual(counts, groups)
