from io import BytesIO
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from app import main, preview
from app.finetuneocr import recognize_preview
from app.ocr import OCRBox


def photo(size=(240, 180), fmt="JPEG"):
    stream = BytesIO()
    Image.new("RGB", size, "white").save(stream, fmt)
    return stream.getvalue()


def lines(*texts, confidence=.98):
    return [OCRBox(text, confidence, [5, y * 35, 210, y * 35 + 20], image_id="preview",
                   original_text=text) for y, text in enumerate(texts, 1)]


class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        session = patch.object(main.db, "get_session", return_value={"role": "officer"})
        self.session = session.start()
        self.addCleanup(session.stop)
        ocr = patch.object(preview, "recognize_preview", return_value=[])
        self.ocr = ocr.start()
        self.addCleanup(ocr.stop)

    def post(self, data=None, signed_in=True):
        return self.client.post("/api/preview", files={"image": (
            "photo.jpg", photo() if data is None else data, "image/jpeg")},
            headers={"Authorization": "Bearer test"} if signed_in else {})

    def test_officer_only(self):
        self.assertEqual(self.post(signed_in=False).status_code, 401)
        self.session.return_value = {"role": "supervisor"}
        self.assertEqual(self.post().status_code, 403)
        self.ocr.assert_not_called()

    def test_reject_bad_bytes_and_dimensions_before_calling_ocr(self):
        for data in (b"", b"broken", photo(fmt="PNG"), photo((1281, 80)), photo((31, 100))):
            self.assertEqual(self.post(data).status_code, 422)
        self.assertEqual(self.post(b"x" * (1024 * 1024 + 1)).status_code, 413)
        self.ocr.assert_not_called()

    def test_transient_hints_only(self):
        self.ocr.return_value = lines("MRP 25", "Net Weight 500 g", "MFD 08/2026", "Imported by Food Co")
        with patch.object(main.db, "insert_scan") as insert, patch.object(main.db, "save_recapture") as save, \
                patch.object(main.catalogue, "lookup") as lookup, patch.object(main, "_process_photos") as process:
            res = self.post()
            for action in (insert, save, lookup, process):
                action.assert_not_called()
        self.assertEqual(res.status_code, 200)
        self.assertIn("no-store", res.headers["cache-control"])
        body = res.json()
        self.assertEqual(set(body), {"prices", "fields", "import_evidence"})
        self.assertEqual(body["prices"], [25])
        self.assertTrue(body["import_evidence"])
        fields = body["fields"]
        self.assertTrue(fields["date"]["reliable"])
        self.assertTrue(fields["mrp"]["reliable"])
        self.assertEqual(fields["net_quantity"]["unit_key"],
                         preview.hints_from_boxes(lines("Net Weight 0.5 kg"))["fields"]["net_quantity"]["unit_key"])

    def test_conflicts_invalid_syntax_and_low_confidence(self):
        hints = preview.hints_from_boxes(lines("MRP 30", "MRP 25", "MRP 25", "MFD 31/02/2025"))
        self.assertEqual(hints["prices"], [25, 30])
        self.assertFalse(hints["fields"]["mrp"]["reliable"])
        self.assertFalse(hints["fields"]["date"]["reliable"])
        hints = preview.hints_from_boxes(lines("MRP 25", confidence=.3))
        self.assertFalse(hints["fields"]["mrp"]["reliable"])

    def test_saturation_and_failure_release_slots(self):
        with preview._slots, preview._slots:
            self.assertEqual(self.post().status_code, 429)
            self.ocr.assert_not_called()
        self.ocr.side_effect = RuntimeError("private diagnostic")
        for _ in range(3):
            res = self.post()
            self.assertEqual(res.status_code, 503)
            self.assertNotIn("private diagnostic", res.text)
        self.ocr.side_effect = None
        self.assertEqual(self.post().json()["fields"], {})

    @patch("urllib.request.urlopen")
    def test_client_uses_short_single_pass_route(self, open_url):
        open_url.return_value = BytesIO(b'{"ocr_results":[{"text":"Salt","confidence":0.9,"bbox":[1,2,3,4]}]}')
        boxes = recognize_preview(photo())
        self.assertEqual(boxes[0].image_id, "preview")
        self.assertTrue(open_url.call_args.args[0].full_url.endswith("/api/preview"))
        self.assertEqual(open_url.call_args.kwargs["timeout"], 8)
        open_url.return_value = BytesIO(b'{"unexpected": true}')
        with self.assertRaises(RuntimeError):
            recognize_preview(photo())
