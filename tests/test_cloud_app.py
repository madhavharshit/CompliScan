import io
import json
import re
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from app import db, main, ocr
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

    def test_homepage_and_direct_sign_in(self):
        with TemporaryDirectory() as folder, patch.object(db, "init_db"):
            out = Path(folder) / "site"
            build(RENDER_ORIGIN, out)
            routes = json.loads((out / "vercel.json").read_text())["rewrites"]
            views = {r["source"]: r["destination"] for r in routes if r["destination"].startswith("/")}
            self.assertEqual(views, {
                "/": "/static/landing.html",
                "/login": "/static/landing.html",
                "/inspect": "/static/index.html",
                "/supervise": "/static/supervise/index.html",
            })
            with TestClient(main.app, follow_redirects=False) as client:
                response = client.get("/")
                self.assertEqual(response.status_code, 200)
                self.assertIn("no-store", response.headers["cache-control"])
                home = response.text
                self.assertIn('href="/login"', home)
                self.assertEqual(home.count('href="/login"'), 1)
                self.assertIn('id="headline"', home)
                published = (out / "static/landing.html").read_text()
                self.assertEqual(published.replace("<body data-cloud>", "<body>"), home.replace("<body data-cloud>", "<body>"))
                for role in ("officer", "supervisor"):
                    login = client.get(f"/login?role={role}")
                    self.assertEqual(login.status_code, 200)
                    self.assertIn("/static/landing.js", login.text)
                    self.assertEqual(login.text, home)
                for view in ("/inspect", "/supervise"):
                    page = (out / views[view][1:]).read_text()
                    self.assertIn("/static/brand.css", page)
                    self.assertIn("/static/img/scan-mark.svg", page)
                officer = (out / views["/inspect"][1:]).read_text()
                scripts = re.findall(r'<script[^>]+src="([^"]+)"', officer)
                self.assertTrue(any("jspdf" in src for src in scripts))
                for src in scripts:
                    with self.subTest(script=src):
                        self.assertTrue(src.startswith("/static/"))
                        self.assertEqual(client.get(src).content, (out / src[1:]).read_bytes())
                css = (out / "static/brand.css").read_text()
                assets = set(re.findall(r'["\'](/static/[^"\']+)["\']', home + css))
                self.assertIn("/static/home.js", assets)
                self.assertIn("/static/package-scene.js", assets)
                assets.add("/static/img/tea-pack.webp")
                for asset in assets:
                    with self.subTest(asset=asset):
                        self.assertEqual(client.get(asset).content, (out / asset[1:]).read_bytes())
                self.assertTrue((out / "static/fonts/geist-OFL.txt").is_file())

    def test_direct_html_matches_cloud_and_local_sign_in_modes(self):
        pages = {"/login": "landing.html", "/inspect": "index.html", "/supervise": "supervise/index.html"}
        with patch.object(db, "init_db"), TestClient(main.app) as client:
            for cloud in (True, False):
                for route, filename in pages.items():
                    with self.subTest(cloud=cloud, route=route), patch.object(main, "CLOUD_APP", cloud):
                        url = f"/static/{filename}"
                        response = client.get(url)
                        self.assertEqual(response.status_code, 200)
                        self.assertEqual(response.content, client.get(route).content)
                        self.assertEqual("<body data-cloud>" in response.text, cloud)
                        self.assertIn("no-store", response.headers["cache-control"])
                        self.assertEqual(client.head(url).headers["content-length"], str(len(response.content)))
                        self.assertEqual(client.post(url).status_code, 405)

    def test_public_replay_uses_only_synthetic_sources_and_matches_the_benchmark(self):
        root = Path(__file__).resolve().parents[1]
        samples = root / "sample_images"
        static = root / "static"
        for name, fixture in [("label", "missing_fields"), ("clear", "compliant"),
                              ("conflict", "conflicting_mrp")]:
            self.assertEqual((static / "img" / f"example-{name}.png").read_bytes(),
                             (samples / f"sample_{fixture}.png").read_bytes())
        script = (static / "inspection-example.js").read_text(encoding="utf-8")
        replay = json.loads(script.split("const InspectionExample = ", 1)[1].strip().removesuffix(";"))
        checks = replay["checks"]
        self.assertEqual(replay["status"], "REVIEW")
        self.assertEqual({k for k, c in checks.items() if c["status"] == "NOT_ASSESSABLE"},
                         {"manufacturer", "address", "consumer_care"})
        self.assertEqual(sum(c["status"] == "PASS" for c in checks.values()), 5)
        benchmark = json.loads((samples / "benchmark.json").read_text(encoding="utf-8"))
        expected = next(c["expected"] for c in benchmark if c["images"] == ["sample_missing_fields.png"])
        with Image.open(static / "img" / "example-label.png") as image:
            self.assertEqual(list(image.size), replay["size"])
            for key in ("product_name", "net_quantity", "mrp", "date"):
                self.assertEqual(checks[key]["value"], str(expected[key]))
                x, y, right, bottom = checks[key]["box"]
                self.assertTrue(0 <= x < right <= image.width and 0 <= y < bottom <= image.height)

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
