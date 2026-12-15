from io import BytesIO
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from app import main


def photo(size=(320, 120), fmt="JPEG"):
    stream = BytesIO()
    Image.new("RGB", size, "white").save(stream, fmt)
    return stream.getvalue()


class SinglePassTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        engine = patch.object(main, "ocr_engine", available=True)
        self.engine = engine.start()
        self.addCleanup(engine.stop)
        self.engine.detect_text.return_value = []

    def send(self, content):
        return self.client.post("/api/preview", files={"image": ("preview.jpg", content, "image/jpeg")})

    def test_one_pass_no_annotation_or_variants(self):
        with patch.object(main, "build_ocr_variants") as variants, patch.object(main, "annotator") as annotator:
            self.assertEqual(self.send(photo()).json(), {"ocr_results": []})
            self.engine.detect_text.assert_called_once()
            self.assertEqual(self.engine.detect_text.call_args.args[0].shape, (120, 320, 3))
            variants.assert_not_called()
            annotator.create_annotated_image.assert_not_called()

    def test_limits_before_inference(self):
        for content in (b"", photo(fmt="PNG"), photo((1281, 32)), photo((30, 96))):
            self.assertEqual(self.send(content).status_code, 422)
        self.assertEqual(self.send(b"x" * (1024 * 1024 + 1)).status_code, 413)
        with main._preview_slots, main._preview_slots:
            self.assertEqual(self.send(photo()).status_code, 429)
        self.engine.available = False
        self.assertEqual(self.send(photo()).status_code, 503)
        self.engine.detect_text.assert_not_called()

    def test_model_failure_does_not_block_retry(self):
        self.engine.detect_text.side_effect = RuntimeError()
        for _ in range(3):
            self.assertEqual(self.send(photo()).status_code, 503)
        self.engine.detect_text.side_effect = None
        self.assertEqual(self.send(photo()).status_code, 200)
