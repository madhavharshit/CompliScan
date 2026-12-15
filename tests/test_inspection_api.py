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
