"""FastAPI request tests with isolated storage and deterministic OCR fixtures."""
import json
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch, Mock

from fastapi.testclient import TestClient
from app import main, db
from app.ocr import OCRBox
from app.compliance import evaluate, load_rules
from app.config import RULES_PATH

RULES = load_rules(RULES_PATH)


def photo(*lines):
    boxes = [OCRBox(text, .99, [0, 40*i, 200, 40*i+25], image_id="front", original_text=text)
             for i, text in enumerate(lines)]
    return dict(image_id="front", boxes=boxes, quality=dict(
        sharpness_score=90, contrast_score=90, glare_score=90, quality_score=90))


def assessment(*lines):
    return evaluate([photo(*lines)], RULES)


class DeclarationChecks(unittest.TestCase):
    def test_import_evidence_requests_origin(self):
        result = assessment("Imported by: ABC Ltd")
        self.assertIn("country_of_origin", result["capture_recommendation"]["expected_fields"])
        result = assessment("Imported by: ABC Ltd", "Made in Japan")
        self.assertNotIn("country_of_origin", result["capture_recommendation"]["expected_fields"])

    def test_amount_grouping(self):
        for price, amount in [("1,23,456.75", 123456.75), ("123,456", 123456), ("10.50", 10.5)]:
            with self.subTest(price=price):
                result = assessment("MRP Rs " + price)
                self.assertEqual(result["fields"]["mrp"]["normalized_value"], amount)

    def test_malformed_price_does_not_produce_partial_amount(self):
        for price in ["12,34", "1,299.999", "20 kg", "12/2026", "0", "20g"]:
            with self.subTest(price=price):
                result = assessment("MRP Rs " + price)
                self.assertNotEqual(next(c for c in result["checks"] if c["id"] == "mrp")["status"], "PASS")

    def test_leap_days(self):
        for value, status in [("29/02/2024", "PASS"), ("29/02/2025", "REVIEW")]:
            result = assessment("MFD " + value)
            self.assertEqual(next(c for c in result["checks"] if c["id"] == "date")["status"], status)


class InspectionAPI(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.client = TestClient(main.app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)
        self.headers = {"Authorization": "Bearer owner"}
        self.route = "/api/inspection/r1/verify-field"
        self.change = {"field": "date", "value": "09/2026", "revision": 0}
        current = assessment("TOMATO KETCHUP", "Manufactured by: Foods Ltd",
                             "Address: 12 Road Delhi 110001", "NET WT 70G", "MRP Rs 120",
                             "MFD: 13/2026", "Consumer care: 18001234567")
        self.row = {"run_id": "r1", "officer_id": "owner", "submitted": 0,
                    "result": {"compliance": current, "revision": 0,
                               "images": [{"original_url": "/files/r1/original_1.jpg"}]}}
        self.collection = Mock()
        self.collection.update_one.return_value.matched_count = 1
        sessions = {k: {"user_id": k, "role": "supervisor" if k == "sup" else "officer"}
                    for k in ("owner", "other", "sup")}
        for target in [patch.object(main, "RUN_DIR", self.folder),
                       patch.object(main, "UPLOAD_DIR", self.folder / "uploads"),
                       patch.object(db, "_scans", return_value=self.collection),
                       patch.object(db, "get_session", side_effect=sessions.get),
                       patch.object(db, "get_scan", side_effect=lambda _: deepcopy(self.row))]:
            target.start()
            self.addCleanup(target.stop)

    def prepare_recapture(self, **options):
        samples = RULES_PATH.parents[1] / "sample_images"
        self.first = ("front.png", (samples / "sample_compliant.png").read_bytes(), "image/png")
        self.second = ("side.png", (samples / "sample_missing_fields.png").read_bytes(), "image/png")

        def recognize(image, filename, image_id):
            boxes = photo("MRP Rs 25" if filename == "front.png" else "NET WT 70 g")["boxes"]
            for box in boxes:
                box.image_id = image_id
            return boxes

        def mock(obj, name, **kwargs):
            replacement = patch.object(obj, name, **kwargs)
            self.addCleanup(replacement.stop)
            return replacement.start()

        self.ocr = mock(main, "recognize_via_ocr_service", side_effect=recognize)
        self.codes = mock(main, "read_codes", return_value={"ean13": ["8906010502232"]})
        self.lookup = mock(main.catalogue, "lookup", return_value={
            "status": "found", "product": {"quantity": "70 g"}})
        mock(main.cloud_store, "is_cloudinary_enabled", return_value=False)
        mock(main, "GeminiSemanticResolver", return_value=Mock(enabled=False))
        mock(db, "upsert_officer")
        insert = mock(db, "insert_scan")
        response = self.client.post("/api/scan", headers=self.headers, files={"files": self.first},
                                    data={"compare_food": "true", **options})
        self.assertEqual(response.status_code, 200, response.text[:150])
        self.row = insert.call_args.args[0]
        self.run = self.row["run_id"]
        self.path = self.folder / self.run
        self.original_files = {p.name: p.read_bytes() for p in self.path.iterdir()}
        self.ocr.reset_mock()
        return response.json()

    def append(self, *photos, token="owner", **data):
        return self.client.post(f"/api/inspection/{self.run}/recapture",
                                headers={"Authorization": "Bearer " + token},
                                files=[("files", f) for f in photos or [self.second]],
                                data={"revision": 0, "target": "net_quantity", **data})

    @patch("app.ink.recognize_reduced")
    @patch("app.tiles.recognize_reduced")
    def test_stamp_scan_and_recapture_replay(self, tiles, ink):
        def read(text):
            def recognize(crop, image_id):
                box = OCRBox(text, .96, [40, 40, 240, 75], image_id, original_text=text)
                return [box], crop.shape[1::-1]
            return recognize

        tiles.side_effect = read("MFD")
        ink.side_effect = read("MFD 01/25 EXP 05/25")
        first = self.prepare_recapture(tiled_ocr="true")
        item = first["images"][0]
        self.assertEqual(item["ink"]["expiry"][0]["value"], "05/25")
        self.assertEqual(first["compliance"]["fields"]["date"]["ocr_source"], "ink")
        ink.side_effect = read("MFD 02/25 EXP 05/25")
        response = self.append(self.second, tiled_ocr="true")
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["images"][0], item)
        self.assertTrue(result["compliance"]["fields"]["date"]["ocr_disputed"])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        stored = self.row["result"]["images"]
        self.assertNotIn("ink_boxes", stored[0])
        self.assertEqual(main._with_boxes(self.run, dict(first, images=stored))["images"][0]["ink_boxes"],
                         item["ink_boxes"])

    @patch("app.tiles.recognize_reduced")
    def test_tile_scan_and_retake_keep_originals_and_restore_raw_by_id(self, service):
        def read(crop, image_id):
            text = "NET WT 90 g" if image_id == "image_1" else "MRP 42"
            box = OCRBox(text, .95, [40, 40, 250, 80], image_id=image_id, original_text=text)
            return [box], crop.shape[1::-1]

        service.side_effect = read
        first = self.prepare_recapture(tiled_ocr="true")
        response = self.append(self.first, self.second, tiled_ocr="true")
        self.assertEqual(response.status_code, 200, response.text[:150])
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        self.assertFalse(result["compliance"]["conflicts"])
        self.assertEqual(result["compliance"]["fields"]["mrp"]["value"], "25")
        self.assertEqual(first["compliance"]["fields"]["net_quantity"]["ocr_status"], "small_print_only")
        self.assertEqual(result["compliance"]["fields"]["net_quantity"]["value"], "70 g")
        for item, key in zip(result["images"], ("net_quantity", "mrp")):
            self.assertTrue(item["small_print"][key]["selected"])
            self.assertEqual(item["tile_boxes"]["0"][0]["image_id"], item["image_id"])
            self.assertEqual(item["fields"][key]["ocr_source"], "tile")
            self.assertNotEqual(item["tile_boxes"]["0"][0]["text"], item["boxes"][0]["text"])
        self.assertEqual(service.call_count, sum(len(item["tiles"]) for item in result["images"]))
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        update = self.collection.update_one.call_args.args[1]
        stored = self.row["result"]["images"] + update["$push"]["result.images"]["$each"]
        self.assertTrue(all(set(main.RAW_BOXES).isdisjoint(item) for item in stored))
        restored = main._with_boxes(self.run, dict(result, images=stored[::-1]))
        self.assertEqual(restored["images"], result["images"][::-1])

    @patch("app.tiles.recognize_reduced", side_effect=RuntimeError("private detail"))
    def test_tile_ocr_opt_in_and_failure(self, service):
        first = self.prepare_recapture()
        self.assertNotIn("tiles", first["images"][0])
        service.assert_not_called()
        response = self.append(self.second, tiled_ocr="true")
        self.assertEqual(response.status_code, 200)
        service.assert_called_once()
        self.assertNotIn("private detail", response.text)
        self.assertIn("tiles unavailable", response.text)
        self.assertEqual(response.json()["images"][0], first["images"][0])

    def test_corrected_scan_and_retake_keep_raw_native_readings_and_prior_evidence(self):
        def corrected(jpeg, image_id):
            text = "MRP 35" if image_id == "image_1" else "NET WT 90g"
            box = OCRBox(text, .93, [5, 10, 170, 30], image_id=image_id, original_text=text)
            return [box], dict(steps=["contrast"], rotation_degrees=0, size=[1280, 800],
                               inverse=[[1, 0, 0], [0, 1, 0], [0, 0, 1]])

        with patch("app.preview.recognize_corrected", side_effect=corrected) as service:
            first = self.prepare_recapture(preprocess_ocr="true")
            response = self.append(self.first, self.second, preprocess_ocr="true")
        self.assertEqual(response.status_code, 200, response.text[:150])
        self.assertEqual(service.call_count, 2)
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        self.assertFalse(result["compliance"]["conflicts"])
        for item, key in zip(result["images"], ("mrp", "net_quantity")):
            self.assertEqual(item["preprocessing"]["fields"][key]["status"], "disagree")
            self.assertEqual(item["corrected_boxes"][0]["image_id"], item["image_id"])
            self.assertNotEqual(item["corrected_boxes"][0]["text"], item["boxes"][0]["text"])
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        update = self.collection.update_one.call_args.args[1]
        stored = self.row["result"]["images"] + update["$push"]["result.images"]["$each"]
        for item in stored:
            self.assertTrue(set(main.RAW_BOXES).isdisjoint(item))
        restored = main._with_boxes(self.run, dict(result, images=stored[::-1]))
        self.assertEqual(restored["images"], result["images"][::-1])

    def test_corrected_service_outage_preserves_all_existing_passes(self):
        with patch("app.preview.recognize_corrected", side_effect=RuntimeError("private detail")), \
                patch("app.preview.recognize_preview", return_value=photo("MRP 25")["boxes"]):
            result = self.prepare_recapture(preprocess_ocr="true", adaptive_ocr="true", region_ocr="true")
        item = result["images"][0]
        self.assertNotIn("private detail", json.dumps(result))
        self.assertEqual(item["preprocessing"]["status"], "unavailable")
        self.assertEqual(item["regions"]["mrp"]["status"], "agree")
        self.assertTrue(item["preview_boxes"] and item["boxes"] and item["region_boxes"])
        self.assertEqual(result["compliance"]["fields"]["mrp"]["value"], "25")

    def test_region_scan_recapture_and_history_keep_each_pass_separate(self):
        with patch("app.preview.recognize_preview", side_effect=[
                photo("MRP 27")["boxes"], photo("Net wt 90g")["boxes"]]) as service:
            first = self.prepare_recapture(region_ocr="true")
            response = self.append(self.first, self.second, region_ocr="true")
        self.assertEqual(response.status_code, 200, response.text[:150])
        self.assertEqual(service.call_count, 2)
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        self.assertFalse(result["compliance"]["conflicts"])
        self.assertEqual(result["recaptures"][0]["comparisons"]["net_quantity"]["status"], "uncertain")
        for image, key in zip(result["images"], ("mrp", "net_quantity")):
            self.assertEqual(image["regions"][key]["status"], "disagree")
            self.assertEqual(image["region_boxes"][key][0]["image_id"], image["image_id"])
            self.assertNotEqual(image["region_boxes"][key][0]["text"], image["boxes"][0]["text"])
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        update = self.collection.update_one.call_args.args[1]
        stored = self.row["result"]["images"] + update["$push"]["result.images"]["$each"]
        for item in stored:
            self.assertTrue(set(main.RAW_BOXES).isdisjoint(item))
        restored = main._with_boxes(self.run, dict(result, images=stored[::-1]))
        self.assertEqual(restored["images"], result["images"][::-1])
        with patch.object(main, "RUN_DIR", self.folder / "missing"):
            restored = main._with_boxes(self.run, dict(result, images=stored))
        self.assertEqual(restored["images"][0]["regions"], first["images"][0]["regions"])

    def test_detector_only_replays_crop_without_replacing_prior_evidence(self):
        box = {"bbox": [100, 300, 500, 410], "score": .91}
        proposal = {"status": "ok", "detections": {"date": box}}
        with patch.object(main, "detect", return_value=proposal) as detect, \
                patch("app.preview.recognize_preview", return_value=photo("MFD 05/2026")["boxes"]):
            first = self.prepare_recapture(detector_ocr="true")
            response = self.append(self.first, self.second, detector_ocr="true")
        self.assertEqual(response.status_code, 200, response.text[:150])
        self.assertEqual(detect.call_count, 2)
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        for image in result["images"]:
            self.assertEqual(image["detector"], proposal)
            region = image["regions"]["date"]
            self.assertEqual(region["proposal"], box)
            self.assertEqual(region["status"], "region_only")
            self.assertEqual(region["candidate"]["value"], "05/2026")
            self.assertNotEqual(region["candidate"]["confidence"], box["score"])
            self.assertEqual(image["region_boxes"]["date"][0]["image_id"], image["image_id"])
            self.assertNotEqual(image["boxes"][0]["text"], "MFD 05/2026")
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        update = self.collection.update_one.call_args.args[1]
        stored = self.row["result"]["images"] + update["$push"]["result.images"]["$each"]
        restored = main._with_boxes(self.run, dict(result, images=stored))
        self.assertEqual(restored["images"], result["images"])

    def test_small_print_requires_detector_consent_and_retains_model_provenance(self):
        from app import detector
        proposal = dict(bbox=[20, 350, 340, 395], score=.84)
        specialist = dict(status="ok", model_sha256=detector.SMALL_DIGEST, detections={"date": proposal})
        with patch.object(main, "SMALL_PRINT_ENABLED", True), \
                patch.object(detector, "_detect", return_value=dict(status="ok", detections={})), \
                patch.object(detector, "detect_small_print", return_value=specialist) as extra:
            first = self.prepare_recapture()
            extra.assert_not_called()
            with patch("app.preview.recognize_preview", return_value=photo("MFD 06/2026")["boxes"]):
                response = self.append(self.second, detector_ocr="true")
            extra.assert_called_once()
        self.assertEqual(response.status_code, 200, response.text[:120])
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        addition = result["images"][1]
        self.assertEqual(addition["detector"]["small_print"], specialist)
        self.assertEqual(addition["regions"]["date"]["proposal"]["model_sha256"], detector.SMALL_DIGEST)
        self.assertEqual(addition["fields"]["date"]["ocr_status"], "region_only")
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])

    def test_detector_disabled_by_default_and_outage_preserves_context(self):
        with patch.object(main, "detect", return_value=dict(status="unavailable", detections={})) as detect:
            first = self.prepare_recapture()
            detect.assert_not_called()
            self.assertNotIn("detector", first["images"][0])
            with patch("app.preview.recognize_preview", return_value=photo("NET WT 70 g")["boxes"]):
                response = self.append(self.second, detector_ocr="true", region_ocr="true")
        self.assertEqual(response.status_code, 200, response.text[:150])
        image = response.json()["images"][1]
        self.assertEqual(image["detector"]["status"], "unavailable")
        self.assertEqual(image["regions"]["net_quantity"]["status"], "agree")
        self.assertEqual(image["fields"]["net_quantity"]["value"], "70 g")

    def test_region_outage_keeps_preview_and_full_readings(self):
        with patch("app.regions.recognize_reduced", side_effect=RuntimeError("private detail")), \
                patch("app.preview.recognize_preview", return_value=photo("MRP 25")["boxes"]):
            result = self.prepare_recapture(region_ocr="true", adaptive_ocr="true")
        self.assertNotIn("private detail", json.dumps(result))
        image = result["images"][0]
        self.assertEqual(image["regions"]["mrp"]["status"], "unavailable")
        self.assertEqual(image["regions"]["mrp"]["prior"]["value"], "25")
        self.assertEqual(image["adaptive_ocr"]["fields"]["mrp"]["status"], "agree")
        self.assertTrue(image["boxes"] and image["preview_boxes"])
        self.assertTrue(result["warnings"])

    def test_adaptive_recapture_preserves_both_snapshots_and_ids(self):
        with patch("app.preview.recognize_preview", side_effect=[
                photo("MRP Rs 35")["boxes"], photo("Net wt 90 g")["boxes"]]) as service:
            first = self.prepare_recapture(adaptive_ocr="true")
            response = self.append(self.first, self.second, adaptive_ocr="true")
        self.assertEqual(service.call_count, 2)
        self.assertEqual(response.status_code, 200, response.text[:150])
        result = response.json()
        self.assertEqual(result["images"][0], first["images"][0])
        self.assertEqual(result["recaptures"][0]["previous_assessment"], first["compliance"])
        self.assertEqual(result["compliance"]["conflicts"], [])
        self.assertEqual(result["recaptures"][0]["comparisons"]["net_quantity"]["status"], "uncertain")
        self.assertEqual(result["revision"], 1)
        for image, key in zip(result["images"], ("mrp", "net_quantity")):
            self.assertEqual(image["adaptive_ocr"]["fields"][key]["status"], "disagree")
            self.assertEqual(image["preview_boxes"][0]["image_id"], image["image_id"])
            self.assertNotEqual(image["boxes"][0]["text"], image["preview_boxes"][0]["text"])
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        update = self.collection.update_one.call_args.args[1]
        stored = self.row["result"]["images"] + update["$push"]["result.images"]["$each"]
        for item in stored:
            self.assertTrue({"boxes", "preview_boxes"}.isdisjoint(item))
        history = main._with_boxes(self.run, dict(result, images=stored[::-1]))
        self.assertEqual(history["images"], result["images"][::-1])

    def test_preview_failure_is_nonfatal_and_does_not_leak_service_details(self):
        with patch.object(main, "recognize_reduced", side_effect=RuntimeError("private detail")):
            result = self.prepare_recapture(adaptive_ocr="true")
        self.assertNotIn("private detail", json.dumps(result))
        self.assertEqual(result["images"][0]["adaptive_ocr"]["status"], "unavailable")
        self.assertEqual(result["compliance"]["fields"]["mrp"]["value"], "25")
        self.assertIn("preview unavailable", result["warnings"][0])

    def test_legacy_client_skips_preview_and_full_failure_cannot_promote_it(self):
        with patch.object(main, "recognize_reduced") as reduced:
            result = self.prepare_recapture()
            self.assertNotIn("adaptive_ocr", result["images"][0])
            self.assertNotIn("regions", result["images"][0])
            self.assertNotIn("preprocessing", result["images"][0])
            self.ocr.side_effect = RuntimeError("full pass failed")
            self.assertEqual(self.append(adaptive_ocr="true").status_code, 422)
            reduced.assert_not_called()
            self.collection.update_one.assert_not_called()

    def test_recapture_appends_only_new_evidence_and_reuses_catalogue(self):
        first = self.prepare_recapture()
        response = self.append(self.first, self.second, views=["front", "back"])
        self.assertEqual(response.status_code, 200, response.text[:150])
        result = response.json()
        self.ocr.assert_called_once()
        self.lookup.assert_called_once()
        self.assertEqual(result["catalogue"], first["catalogue"])
        self.assertEqual(result["catalogue"]["comparisons"]["net_quantity"]["status"], "missing")
        self.assertEqual(result["images"][0], first["images"][0])
        new = result["images"][1]
        self.assertEqual(new["view"], "back")
        self.assertEqual(new["image_id"], result["compliance"]["fields"]["net_quantity"]["image_id"])
        self.assertTrue(new["boxes"])
        self.assertEqual(result["revision"], 1)
        event = result["recaptures"][0]
        self.assertEqual(event["previous_assessment"], first["compliance"])
        self.assertEqual(event["comparisons"]["net_quantity"]["status"], "match")
        self.assertEqual(event["image_ids"], [new["image_id"]])
        self.assertEqual(event["by"], "owner")
        self.assertIn("Duplicate", event["warnings"][0])
        for name, content in self.original_files.items():
            self.assertEqual((self.path / name).read_bytes(), content)
        selector, update = self.collection.update_one.call_args.args
        self.assertEqual(selector["result.revision"], 0)
        self.assertEqual(selector["submitted"], {"$ne": 1})
        self.assertEqual(update["$inc"]["result.revision"], 1)
        self.assertEqual(update["$set"]["image_count"], 2)
        self.assertTrue({"result.images", "result.catalogue", "follow_up", "result.corrections"}
                        .isdisjoint(update["$set"]))
        self.assertEqual(update["$push"]["result.recaptures"], event)
        self.assertEqual(update["$push"]["result.images"]["$each"],
                         [{k: v for k, v in new.items() if k != "boxes"}])

    def test_recapture_without_local_original_keeps_correction_separate_from_new_ocr(self):
        self.prepare_recapture()
        stored = self.row["result"]
        verified, edit = main.correct_declaration(stored, RULES, "net_quantity", "80 g", "owner", "now")
        stored.update(compliance=verified, corrections=[edit], revision=1)
        # Simulate an ephemeral server restart with the same MongoDB record.
        with patch.object(main, "RUN_DIR", self.folder / "fresh"):
            response = self.append(revision=1)
        self.assertEqual(response.status_code, 200, response.text[:150])
        result = response.json()
        self.assertEqual(result["revision"], 2)
        self.assertEqual(result["corrections"], [edit])
        self.assertEqual(result["compliance"]["fields"]["net_quantity"], verified["fields"]["net_quantity"])
        self.assertEqual(result["images"][0]["boxes"], [])
        self.assertTrue(result["images"][1]["boxes"])
        comparison = result["recaptures"][0]["comparisons"]["net_quantity"]
        self.assertEqual(comparison["ocr"], "70 g")
        self.assertEqual(comparison["status"], "match")
        self.assertEqual(comparison["image_id"], result["images"][1]["image_id"])
        self.lookup.assert_called_once()

    def test_recapture_rejects_wrong_owner_stale_submitted_or_unknown_requests_before_ocr(self):
        self.prepare_recapture()
        for args, code in [({"token": "other"}, 403), ({"token": "sup"}, 403),
                           ({"target": "invented"}, 422), ({"views": "diagonal"}, 422),
                           ({"revision": 1}, 409)]:
            with self.subTest(args=args):
                self.assertEqual(self.append(**args).status_code, code)
        self.row["submitted"] = 1
        self.assertEqual(self.append().status_code, 409)
        self.row["submitted"] = 0
        self.row["result"]["images"] *= 12
        self.assertEqual(self.append().status_code, 422)
        self.row["result"]["compliance"]["rule_set_id"] = "old"
        self.assertEqual(self.append().status_code, 409)
        self.ocr.assert_not_called()
        self.collection.update_one.assert_not_called()

    def test_duplicate_unreadable_and_unrelated_photos_leave_no_changes(self):
        self.prepare_recapture()
        self.assertEqual(self.append(self.first).status_code, 422)
        self.assertEqual(self.append(("bad.png", b"invalid", "image/png")).status_code, 422)
        self.codes.return_value = {"ean13": ["4006381333931"]}
        self.assertEqual(self.append().status_code, 422)
        self.ocr.assert_not_called()
        self.collection.update_one.assert_not_called()
        self.assertEqual({p.name: p.read_bytes() for p in self.path.iterdir()}, self.original_files)

    def test_recapture_losing_revision_race_discards_only_its_files(self):
        self.prepare_recapture()
        self.collection.update_one.return_value.matched_count = 0
        response = self.append()
        self.assertEqual(response.status_code, 409, response.text[:150])
        self.ocr.assert_called_once()
        self.assertEqual({p.name: p.read_bytes() for p in self.path.iterdir()}, self.original_files)

    def test_recompute_without_local_file(self):
        response = self.client.post(self.route, headers=self.headers, json=self.change)
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data["field"]["ai_value"], "13/2026")
        self.assertEqual(data["field"]["value"], "09/2026")
        self.assertEqual(data["compliance"]["overall_status"], "COMPLIANT")
        selector, changes = self.collection.update_one.call_args.args
        self.assertEqual(selector["result.revision"], 0)
        self.assertEqual(changes["$set"]["status"], "COMPLIANT")
        self.assertEqual(changes["$set"]["review"], 0)
        self.assertEqual(changes["$push"]["result.corrections"]["before"], "13/2026")
        self.assertEqual(changes["$inc"]["result.revision"], 1)
        self.assertNotIn("follow_up", changes["$set"])

    def test_correction_preserves_price_conflicts(self):
        self.row["result"]["compliance"] = assessment("MRP 120", "MRP 80")
        response = self.client.post(self.route, headers=self.headers,
                                    json=dict(self.change, field="mrp", value="120"))
        self.assertEqual(response.json()["compliance"]["conflicts"][0]["values"], [80, 120])

    def test_manufacturer_correction_never_relabels_the_brand(self):
        self.row["result"]["compliance"] = assessment("Brand: Vale", "Product: Tea", "Flavor: Mint")
        response = self.client.post(self.route, headers=self.headers,
                                    json=dict(self.change, field="manufacturer", value="North Foods"))
        self.assertEqual(response.status_code, 200)
        changes = self.collection.update_one.call_args.args[1]["$set"]
        self.assertNotIn("brand", changes)
        self.assertEqual(changes["result.compliance"]["fields"]["brand"]["value"], "Vale")

    def test_new_title_recapture_updates_summary_without_rewriting_the_original(self):
        first = self.prepare_recapture()

        def recognize(image, filename, image_id):
            boxes = photo("Brand: Vale", "Product: Tea", "Flavor: Mint")["boxes"]
            for box in boxes:
                box.image_id = image_id
            return boxes

        self.ocr.side_effect = recognize
        response = self.append(target="product_name", views=["front"])
        self.assertEqual(response.status_code, 200)
        current = response.json()
        changes = self.collection.update_one.call_args.args[1]["$set"]
        self.assertEqual((changes["brand"], changes["product"], changes["flavour"]), ("Vale", "Tea", "Mint"))
        self.assertEqual(current["images"][0], first["images"][0])
        self.assertEqual(current["recaptures"][0]["previous_assessment"], first["compliance"])
        self.assertEqual(current["compliance"]["fields"]["brand"]["image_id"], current["images"][1]["image_id"])
        self.lookup.assert_called_once()

    def test_validation_and_revision(self):
        for payload, status in [(dict(self.change, value="31/04/2025"), 422),
                                (dict(self.change, revision=2), 409),
                                (dict(self.change, field="readability"), 422)]:
            self.assertEqual(self.client.post(self.route, headers=self.headers, json=payload).status_code, status)
        self.row["submitted"] = 1
        self.assertEqual(self.client.post(self.route, headers=self.headers, json=self.change).status_code, 409)
        self.collection.update_one.assert_not_called()

    def test_concurrent_edit_does_not_report_success(self):
        self.collection.update_one.return_value.matched_count = 0
        self.assertEqual(self.client.post(self.route, headers=self.headers, json=self.change).status_code, 409)

    def test_unrelated_officer_cannot_read_or_correct(self):
        other = {"Authorization": "Bearer other"}
        for path in ("/api/result/r1", "/files/r1/result.json", "/api/inspection/r1/revisits"):
            self.assertEqual(self.client.get(path, headers=other).status_code, 403)
        self.assertEqual(self.client.post(self.route, headers=other, json=self.change).status_code, 403)
        self.collection.update_one.assert_not_called()
        self.assertEqual(self.client.get("/api/result/r1", headers={"Authorization": "Bearer sup"}).status_code, 200)

    def test_local_evidence_is_scoped(self):
        folder = self.folder / "r1"
        folder.mkdir()
        (folder / "original_1.jpg").write_bytes(b"image bytes")
        (folder / "original_2.jpg").write_bytes(b"excluded")
        path = "/files/r1/original_1.jpg"
        self.assertEqual(self.client.get(path).status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", headers=self.headers).status_code, 200)
        self.assertEqual(self.client.get(path).content, b"image bytes")
        self.assertEqual(self.client.get("/files/r1/original_2.jpg").status_code, 404)

    def test_mixed_identifiers_preserve_source_and_assessment(self):
        sample = RULES_PATH.parents[1] / "sample_images" / "sample_compliant.png"
        files = [("files", (name, sample.read_bytes(), "image/png")) for name in ("front.png", "back.png")]
        codes = [{"ean13": [value], "qr_detected": False} for value in ("8901719134852", "8901063139329")]
        with patch.object(main, "recognize_via_ocr_service", return_value=photo("MRP Rs 120")["boxes"]), \
             patch.object(main.cloud_store, "is_cloudinary_enabled", return_value=False), \
             patch.object(main, "GeminiSemanticResolver", return_value=Mock(enabled=False)), \
             patch.object(db, "upsert_officer"), patch.object(db, "insert_scan") as insert, \
             patch.object(main, "read_codes", side_effect=codes + [codes[0], codes[0]]):
            mixed = self.client.post("/api/scan", headers=self.headers, files=files,
                                     data={"views": ["back", "front"]}).json()
            stored = insert.call_args.args[0]["result"]
            same = self.client.post("/api/scan", headers=self.headers, files=files).json()
        self.assertEqual([im["barcodes"] for im in stored["images"]], codes)
        self.assertEqual([(im["filename"], im["view"]) for im in stored["images"]],
                         [("front.png", "back"), ("back.png", "front")])
        self.assertEqual([im["barcodes"] for im in mixed["images"]], codes)
        self.assertIn("Different EAN-13", stored["warnings"][0])
        self.assertFalse(same["warnings"])
        self.assertEqual(mixed["compliance"], same["compliance"])

    def test_invalid_or_misaligned_views_rejected_before_ocr(self):
        for views in [["invalid"], ["front", "bottom"]]:
            result = self.client.post("/api/scan", headers=self.headers, data={"views": views},
                                      files={"files": ("test.png", b"unused", "image/png")})
            self.assertEqual(result.status_code, 422)

    def test_skipped_photo_does_not_shift_view_or_barcode(self):
        sample = RULES_PATH.parents[1] / "sample_images" / "sample_compliant.png"
        codes = {"ean13": ["8901719134852"], "qr_detected": False}
        with patch.object(main, "recognize_via_ocr_service", return_value=photo("MRP Rs 120")["boxes"]), \
             patch.object(main.cloud_store, "is_cloudinary_enabled", return_value=False), \
             patch.object(main, "GeminiSemanticResolver", return_value=Mock(enabled=False)), \
             patch.object(db, "upsert_officer"), patch.object(db, "insert_scan"), \
             patch.object(main, "read_codes", return_value=codes) as decode:
            response = self.client.post("/api/scan", headers=self.headers,
                                        data={"views": ["front", "bottom"]},
                                        files=[("files", ("bad.jpg", b"invalid", "image/jpeg")),
                                               ("files", ("panel.png", sample.read_bytes(), "image/png"))])
        self.assertEqual(response.status_code, 200)
        image, = response.json()["images"]
        self.assertEqual((image["image_id"], image["view"], image["barcodes"]), ("image_2", "bottom", codes))
        decode.assert_called_once()

    def test_catalogue_opt_in_preserves_the_raw_scan_and_screening(self):
        sample = RULES_PATH.parents[1] / "sample_images" / "sample_compliant.png"
        files = {"files": ("sample.png", sample.read_bytes(), "image/png")}
        code = "8906010502232"
        catalogue = {"status": "found", "source": "cache", "product": {
            "product_name": "Other product", "quantity": "22 g"}}
        with patch.object(main, "recognize_via_ocr_service", return_value=photo("NET WT 220g", "MRP Rs 25")["boxes"]), \
             patch.object(main.cloud_store, "is_cloudinary_enabled", return_value=False), \
             patch.object(main, "GeminiSemanticResolver", return_value=Mock(enabled=False)), \
             patch.object(db, "upsert_officer"), patch.object(db, "insert_scan") as insert, \
             patch.object(main, "read_codes", return_value={"ean13": [code]}), \
             patch.object(main.catalogue, "lookup", side_effect=[catalogue, {"status": "unavailable"}]) as lookup:
            plain = self.client.post("/api/scan", headers=self.headers, files=files).json()
            lookup.assert_not_called()
            self.assertNotIn("catalogue", plain)
            checked = self.client.post("/api/scan", headers=self.headers, files=files,
                                       data={"compare_food": "true"}).json()
            lookup.assert_called_once_with(code)
            stored = insert.call_args.args[0]
            offline = self.client.post("/api/scan", headers=self.headers, files=files,
                                       data={"compare_food": "true"}).json()
        self.assertEqual(offline["catalogue"]["status"], "unavailable")
        for result in (checked, offline):
            self.assertEqual(result["compliance"], plain["compliance"])
            self.assertEqual(result["warnings"], plain["warnings"])
            self.assertEqual(result["images"][0]["fields"], plain["images"][0]["fields"])
            self.assertEqual(result["images"][0]["boxes"], plain["images"][0]["boxes"])
        self.assertEqual(stored["result"]["catalogue"], checked["catalogue"])
        self.assertEqual(checked["catalogue"]["comparisons"]["net_quantity"]["status"], "different")
        self.assertNotEqual(stored["product"], "Other product")
        raw = json.loads((self.folder / stored["run_id"] / "result.json").read_text())
        self.assertNotIn("catalogue", raw)
        self.assertEqual(raw["compliance"], plain["compliance"])

    def test_real_image_upload_with_stubbed_ocr(self):
        sample = RULES_PATH.parents[1] / "sample_images" / "sample_compliant.png"
        with patch.object(main, "recognize_via_ocr_service", return_value=photo("MRP Rs 1,299")["boxes"]), \
             patch.object(main.cloud_store, "is_cloudinary_enabled", return_value=False), \
             patch.object(main, "GeminiSemanticResolver", return_value=Mock(enabled=False)), \
             patch.object(db, "upsert_officer"), patch.object(db, "insert_scan") as insert:
            response = self.client.post("/api/scan", headers=self.headers,
                                        files={"files": ("sample.png", sample.read_bytes(), "image/png")})
        self.assertEqual(response.status_code, 200, response.text[:200])
        data = response.json()
        self.assertEqual(data["compliance"]["fields"]["mrp"]["normalized_value"], 1299)
        stored = insert.call_args.args[0]
        self.assertEqual(stored["result"]["compliance"], data["compliance"])
        self.assertEqual(stored["result"]["revision"], 0)
        self.assertGreater(stored["review"], 0)
        self.assertTrue((self.folder / stored["run_id"] / "annotated_1.jpg").exists())
