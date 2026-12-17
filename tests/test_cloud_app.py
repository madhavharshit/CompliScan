import io
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

from app import db, ocr
from scripts.vercel_app import LEGACY_HOSTS, PUBLIC_ORIGIN, RENDER_ORIGIN, build


class CloudAppTests(unittest.TestCase):
    def test_requires_independent_setup_credentials(self):
        first = secrets.token_hex(32)
        with patch.object(db, "CLOUD_APP", True):
            for officer in ("", "short", first, first + "\n", first + "\r\n"):
                with patch.dict("os.environ", COMPLISCAN_SUPERVISOR_PASSWORD=first,
                                COMPLISCAN_OFFICER_PASSWORD=officer):
                    with self.assertRaises(RuntimeError):
                        db.bootstrap_credentials()

    def test_password_boundaries(self):
        for length in (8, 9, 32, 256):
            self.assertTrue(db.valid_password("x" * length))
        for invalid in ("x" * 7, " " * 8, "x" * 257, "x" * 8 + "\r", None, 12345678):
            self.assertFalse(db.valid_password(invalid))

    def test_cloud_officer_requires_active_account_and_password(self):
        password = secrets.token_hex(32)
        row = {"_id": "OFF001", "name": "Inspection Officer", "password_hash": db.hash_password(password)}
        with patch.object(db, "CLOUD_APP", True), patch.object(db, "_officers") as rows:
            rows.return_value.find_one.return_value = row
            self.assertIsNone(db.verify_officer("OFF001", row["name"]))
            self.assertEqual(db.verify_officer("OFF001", password)["id"], "OFF001")
            row["status"] = "Suspended"
            self.assertIsNone(db.verify_officer("OFF001", password))

    def test_pixel_limits_precede_decode_and_fallback(self):
        buf = io.BytesIO()
        Image.new("RGB", (2001, 1000)).save(buf, format="PNG")
        with patch.object(ocr, "CLOUD_APP", True), patch.object(ocr.cv2, "imdecode") as fallback:
            with self.assertRaises(ValueError):
                ocr.decode_upload(buf.getvalue())
            fallback.assert_not_called()

    def test_only_retired_hosts_redirect_and_keep_the_path(self):
        with TemporaryDirectory() as folder:
            out = Path(folder) / "site"
            build(RENDER_ORIGIN, out)
            redirects = json.loads((out / "vercel.json").read_text())["redirects"]
            self.assertEqual(len(redirects), 4)
            self.assertEqual(len(set(LEGACY_HOSTS)), 2)
            for host in LEGACY_HOSTS:
                self.assertNotEqual("https://" + host, PUBLIC_ORIGIN)
                matching = [rule for rule in redirects if rule["has"] == [{"type": "host", "value": host}]]
                self.assertEqual([rule["source"] for rule in matching], ["/", "/:path*"])
                for rule in matching:
                    self.assertEqual(rule["destination"], "https://compliscan-app.vercel.app" + rule["source"])
                    self.assertTrue(rule["permanent"])

    def test_production_proxy_routes_use_the_same_service(self):
        with TemporaryDirectory() as folder:
            out = Path(folder) / "site"
            build(RENDER_ORIGIN, out)
            routes = json.loads((out / "vercel.json").read_text())["rewrites"]
            targets = {r["source"]: r["destination"] for r in routes}
            for route in ("/api/:path*", "/files/:path*", "/ready"):
                self.assertEqual(targets[route], "https://compliscan-api.onrender.com" + route)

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
                    self.assertIn("<body data-cloud", (out / dest[1:]).read_text())
                else:
                    self.assertEqual(dest, origin + route["source"])
            self.assertEqual(len(routes), 7)
            self.assertNotIn("data-sample", (out / "static/index.html").read_text())
            self.assertFalse((out / "static/sample_compliant.png").exists())
