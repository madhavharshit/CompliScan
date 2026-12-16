import io
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

from app import db, ocr
from scripts.vercel_demo import build


class CloudDemoTests(unittest.TestCase):
    def test_requires_independent_credentials_before_db_access(self):
        first = secrets.token_hex(32)
        with patch.object(db, "CLOUD_DEMO", True), patch.object(db, "_client") as client:
            for officer in ("", "short", first):
                with patch.dict("os.environ", COMPLISCAN_SUPERVISOR_PASSWORD=first,
                                COMPLISCAN_OFFICER_PASSWORD=officer):
                    with self.assertRaises(RuntimeError):
                        db.init_db()
            client.assert_not_called()

    def test_display_name_never_grants_demo_access(self):
        password = secrets.token_hex(32)
        with patch.object(db, "CLOUD_DEMO", True), patch.object(db, "_officers") as rows, \
                patch.object(db, "demo_credentials", return_value=(secrets.token_hex(32), password)):
            rows.return_value.find_one.return_value = {"_id": "DEMO", "name": "Demo Officer"}
            self.assertIsNone(db.verify_officer("DEMO", "Demo Officer"))
            self.assertIsNone(db.verify_officer("OTHER", password))
            self.assertEqual(db.verify_officer("DEMO", password)["id"], "DEMO")

    def test_pixel_limits_precede_decode_and_fallback(self):
        buf = io.BytesIO()
        Image.new("RGB", (2001, 1000)).save(buf, format="PNG")
        with patch.object(ocr, "CLOUD_DEMO", True), patch.object(ocr.cv2, "imdecode") as fallback:
            with self.assertRaises(ValueError):
                ocr.decode_upload(buf.getvalue())
            fallback.assert_not_called()

    def test_frontend_only_and_proxy_destinations(self):
        with TemporaryDirectory() as folder:
            out = Path(folder) / "deploy"
            origin = "https://example.onrender.com"
            with self.assertRaises(ValueError):
                build(origin + ".invalid", out)
            build(origin, out)
            self.assertEqual({p.name for p in out.iterdir()}, {"static", "vercel.json"})
            routes = json.loads((out / "vercel.json").read_text())["rewrites"]
            for route in routes:
                dest = route["destination"]
                if dest.startswith("/"):
                    self.assertIn("<body data-demo", (out / dest[1:]).read_text())
                else:
                    self.assertEqual(dest, origin + route["source"])
            self.assertEqual(len(routes), 6)
            self.assertIn("data-sample", (out / "static/index.html").read_text())
            self.assertEqual((out / "static/sample_compliant.png").read_bytes(),
                             Path("sample_images/sample_compliant.png").read_bytes())
