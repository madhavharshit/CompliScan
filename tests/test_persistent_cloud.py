"""Isolated transaction tests. Supply only the port of a disposable loopback replica."""
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4
from unittest.mock import Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from pymongo import MongoClient

from app import db, evidence_store, main
from app.config import ROOT
from app.ocr import OCRBox


@unittest.skipUnless(os.getenv("COMPLISCAN_TEST_MONGO_PORT"), "requires a disposable replica set")
class PersistentCloud(unittest.TestCase):
    def setUp(self):
        self.name = "compliscan_test_" + secrets.token_hex(10)
        self.port = int(os.environ["COMPLISCAN_TEST_MONGO_PORT"])
        self.officer, self.supervisor = secrets.token_hex(24), secrets.token_hex(24)
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        for p in (
            patch.multiple(db, CLOUD_APP=True, _mongo_client=None, _mongo_db=None,
                           _data_version={"v": 0}),
            patch.multiple(main, CLOUD_APP=True, RUN_DIR=Path(self.folder.name)),
            patch.dict(os.environ, COMPLISCAN_SUPERVISOR_PASSWORD=self.supervisor,
                       COMPLISCAN_OFFICER_PASSWORD=self.officer, COMPLISCAN_PASSWORD_ROTATION_ID=""),
            patch.object(main, "read_codes", return_value={"ean13": []}),
            patch.object(main, "GeminiSemanticResolver", return_value=Mock(enabled=False)),
            patch.object(main, "recognize_via_ocr_service", side_effect=self.recognize),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.connect()
        self.addCleanup(self.cleanup_database)
        db.init_db()

    def connect(self):
        client = MongoClient("127.0.0.1", self.port, directConnection=True, serverSelectionTimeoutMS=4000)
        self.assertTrue(client.admin.command("hello").get("setName"))
        db._mongo_client, db._mongo_db = client, client[self.name]

    def cleanup_database(self):
        db._mongo_client.drop_database(self.name)
        db._mongo_client.close()

    @staticmethod
    def recognize(image, filename, image_id):
        text = "MRP Rs 25" if filename == "front.png" else "NET WT 70 g"
        return [OCRBox(text, .99, [0, 0, 200, 25], image_id=image_id, original_text=text)]

    def login(self, client, role, uid, secret):
        res = client.post("/api/auth/login", json={"role": role, "id": uid, "secret": secret})
        self.assertEqual(res.status_code, 200)
        return {"Authorization": "Bearer " + res.json()["token"]}

    def test_private_admin_manages_access_without_exposing_login(self):
        private_id, secret = "a." + secrets.token_hex(10), secrets.token_hex(20)
        with patch.dict(os.environ, COMPLISCAN_ADMIN_ID=private_id, COMPLISCAN_ADMIN_PASSWORD=secret), \
                TestClient(main.app, base_url="https://testserver") as client:
            db.init_db()
            db.init_db()
            self.assertEqual(db._users().count_documents({"role": "admin"}), 1)
            users = "/api/admin/accounts"
            supervisors = "/api/admin/supervisors"
            officers = "/api/dashboard/officers"
            self.assertEqual(client.get(users).status_code, 401)
            for role, uid, password in [("supervisor", "SUP001", self.supervisor), ("officer", "OFF001", self.officer)]:
                auth = self.login(client, role, uid, password)
                self.assertEqual(client.get(users, headers=auth).status_code, 403)
                self.assertEqual(client.post(supervisors, headers=auth, json={}).status_code, 403)
                self.assertEqual(client.patch(supervisors + "/SUP001", headers=auth, json={}).status_code, 403)
            for role, uid in [("admin", private_id), ("officer", private_id), ("supervisor", db.ADMIN_KEY)]:
                reply = client.post("/api/auth/login", json={"role": role, "id": uid, "secret": secret})
                self.assertIn(reply.status_code, (400, 401))
            admin = self.login(client, "supervisor", private_id, secret)
            me = client.get("/api/auth/me", headers=admin)
            self.assertEqual(me.json()["role"], "admin")
            self.assertNotIn(private_id, me.text)
            self.assertEqual(client.get("/api/officer/overview", headers=admin).status_code, 200)
            self.assertEqual(client.get(officers, headers=admin).status_code, 200)
            for route, role, uid in [(supervisors, "supervisor", "LEAD_24"), (officers, "officer", "T-203")]:
                password = secrets.token_hex(18)
                profile = {"id": uid, "name": "Test User", "password": password}
                reply = client.post(route, json=profile, headers=admin)
                self.assertEqual(reply.json().get("status"), "ok")
                other = officers if route == supervisors else supervisors
                duplicate = client.post(other, json=profile, headers=admin)
                self.assertNotEqual(duplicate.json().get("status"), "ok")
                login = self.login(client, role, uid, password)
                stale = db.verify_supervisor(uid, password) if role == "supervisor" else db.verify_officer(uid, password)
                new = secrets.token_hex(18)
                path = route + "/" + uid
                self.assertEqual(client.patch(path, headers=admin, json={"password": new}).status_code, 200)
                self.assertEqual(client.get("/api/auth/me", headers=login).status_code, 401)
                self.assertIsNone(db.get_session(db.create_session(uid, role, stale["auth_version"])))
                self.assertEqual(client.post("/api/auth/login", json={"role": role, "id": uid, "secret": password}).status_code, 401)
                changed = self.login(client, role, uid, new)
                self.assertEqual(client.patch(path, headers=admin, json={"status": "Suspended"}).status_code, 200)
                self.assertEqual(client.get("/api/auth/me", headers=changed).status_code, 401)
                self.assertEqual(client.post("/api/auth/login", json={"role": role, "id": uid, "secret": new}).status_code, 401)
                self.assertEqual(client.patch(path, headers=admin, json={"status": "Active"}).status_code, 200)
                self.login(client, role, uid, new)
            result = client.get(users, headers=admin)
            self.assertEqual(len(result.json()["accounts"]), 4)
            for field in ("password", "hash", private_id, db.ADMIN_KEY, secret):
                self.assertNotIn(field, result.text)
            self.assertEqual(client.patch(supervisors + "/" + db.ADMIN_KEY, json={"status": "Suspended"}, headers=admin).status_code, 404)
            rejected = client.post(supervisors, json={"name": "Test", "id": "BAD", "role": "admin", "password": secret}, headers=admin)
            self.assertEqual(rejected.status_code, 422)
            self.assertEqual(client.post("/api/auth/logout", headers=admin).status_code, 200)
            self.assertEqual(client.get(users, headers=admin).status_code, 401)

    def test_filtered_supervisor_totals_match_daily_counts(self):
        today = datetime.now(timezone.utc).date()

        def scan(days, product, brand, city, status):
            date = (today - timedelta(days=days)).isoformat()
            return dict(run_id=uuid4().hex, inspection_id=uuid4().hex,
                        date=date + "T00:00:00+00:00", product=product, brand=brand, city=city, status=status)

        db._scans().insert_many([
            scan(0, "Milk", "A", "Delhi", "NON-COMPLIANT"),
            scan(6, "Curd", "A", "Delhi", "COMPLIANT"),
            scan(7, "Milk", "A", "Delhi", "COMPLIANT"),
            scan(0, "Soap", "A", "Delhi", "NON-COMPLIANT"),
            scan(0, "Curd", "B", "Delhi", "NON-COMPLIANT"),
            scan(0, "Milk", "A", "Mumbai", "COMPLIANT"),
        ])
        result = db.get_dashboard_kpis(7, "Delhi", "A", "Dairy")
        self.assertEqual(result["series"]["dates"], [
            (today - timedelta(days=i)).isoformat() for i in reversed(range(7))
        ])
        self.assertEqual(result["series"]["scans"], [1, 0, 0, 0, 0, 0, 1])
        self.assertEqual(result["series"]["violations"], [0, 0, 0, 0, 0, 0, 1])
        self.assertEqual(result["current"]["total"], 2)
        self.assertEqual(result["previous"]["total"], 1)
        self.assertEqual(result["delta"]["rate"], -50)
        empty = db.get_dashboard_kpis(7, "Chennai")
        self.assertEqual(empty["current"]["total"], 0)
        self.assertIsNone(empty["delta"]["rate"])

    def test_reports_find_literal_brand_names(self):
        for name in ("A+ [Foods]", "AAA Foods"):
            db._scans().insert_one(dict(run_id=uuid4().hex, inspection_id=uuid4().hex, brand=name,
                                        date=datetime.now(timezone.utc).isoformat()))
        self.assertEqual([row["brand"] for row in db.get_scans(q="a+ [foods]")], ["A+ [Foods]"])
        self.assertEqual(len(db.get_scans(q="[")), 1)

    def test_scan_and_recapture_after_reconnect(self):
        samples = ROOT / "sample_images"
        one = ("front.png", (samples / "sample_compliant.png").read_bytes(), "image/png")
        two = ("side.png", (samples / "sample_missing_fields.png").read_bytes(), "image/png")
        with TestClient(main.app, base_url="https://testserver") as client:
            auth = self.login(client, "officer", "OFF001", self.officer)
            res = client.post("/api/scan", files={"files": one}, headers=auth)
            self.assertEqual(res.status_code, 200, res.text[:180])
            scan = res.json()
            run_id = scan["run_id"]
            photo = scan["images"][0]["original_url"]
            original = client.get(photo)
            self.assertEqual(original.status_code, 200)
            self.assertTrue(original.content)
            res = client.post(f"/api/inspection/{run_id}/recapture", headers=auth,
                              files={"files": two}, data={"revision": 0, "target": "net_quantity"})
            self.assertEqual(res.status_code, 200, res.text[:180])
            self.assertEqual(db._mongo_db.evidence.count_documents({}), 6)
        self.assertEqual(list(Path(self.folder.name).iterdir()), [])
        db._mongo_client.close()
        self.connect()
        with TestClient(main.app, base_url="https://testserver") as client:
            self.assertEqual(client.get(photo).status_code, 401)
            self.assertEqual(client.get(photo, headers=auth).content, original.content)
            res = client.get(f"/api/result/{run_id}", headers=auth)
            self.assertEqual(res.status_code, 200)
            result = res.json()
            self.assertEqual(result["revision"], 1)
            self.assertEqual([i["boxes"][0]["text"] for i in result["images"]],
                             ["MRP Rs 25", "NET WT 70 g"])
            for image in result["images"]:
                self.assertEqual(client.get(image["annotated_url"], headers=auth).status_code, 200)
            sup = self.login(client, "supervisor", "SUP001", self.supervisor)
            self.assertEqual(client.get(photo).content, original.content)
            other = secrets.token_hex(16)
            users = "/api/dashboard/officers"
            res = client.post(users, headers=sup, json={"id": "OFF002", "name": "Other", "password": other})
            self.assertEqual(res.json().get("status"), "ok")
            self.assertNotIn("password", client.get(users, headers=sup).text)
            self.login(client, "officer", "OFF002", other)
            self.assertEqual(client.get(photo).status_code, 403)
            self.assertEqual(client.post("/api/auth/logout", headers=auth).status_code, 200)
            self.assertEqual(client.get(photo, headers=auth).status_code, 401)

    def test_password_reset_revokes_sessions_and_bootstrap_never_overwrites(self):
        with TestClient(main.app, base_url="https://testserver") as client:
            old = self.login(client, "officer", "OFF001", self.officer)
            self.assertIsNone(db._sessions().find_one({"_id": old["Authorization"][7:]}))
            sup = self.login(client, "supervisor", "SUP001", self.supervisor)
            path = "/api/dashboard/officers/OFF001"
            new = secrets.token_hex(16)
            self.assertEqual(client.patch(path, headers=sup, json={"password": new}).status_code, 200)
            self.assertEqual(client.get("/api/auth/me", headers=old).status_code, 401)
            db.init_db()
            self.assertIsNone(db.verify_officer("OFF001", self.officer))
            auth = self.login(client, "officer", "OFF001", new)
            self.assertEqual(client.delete(path, headers=sup).status_code, 200)
            db.init_db()
            self.assertIsNone(db.verify_officer("OFF001", new))
            self.assertEqual(client.get("/api/auth/me", headers=auth).status_code, 401)
            self.assertTrue(db.officer_exists("OFF001"))

    def test_rotation_is_atomic_and_never_replays_on_restart(self):
        old = db.create_session("OFF001", "officer")
        sup = db.create_session("SUP001", "supervisor")
        officer, supervisor = secrets.token_hex(4), secrets.token_hex(4)
        rotation = str(uuid4())
        with patch.dict(os.environ, COMPLISCAN_PASSWORD_ROTATION_ID=rotation,
                        COMPLISCAN_OFFICER_PASSWORD=officer, COMPLISCAN_SUPERVISOR_PASSWORD=supervisor):
            with patch.object(db, "_sessions") as sessions:
                sessions.return_value.delete_many.side_effect = RuntimeError("rollback")
                with self.assertRaises(RuntimeError):
                    db.init_db()
            self.assertTrue(db.verify_supervisor("SUP001", self.supervisor))
            self.assertTrue(db.verify_officer("OFF001", self.officer))
            db.init_db()
            self.assertIsNone(db.get_session(old))
            self.assertIsNone(db.get_session(sup))
            self.assertTrue(db.verify_supervisor("SUP001", supervisor))
            self.assertTrue(db.verify_officer("OFF001", officer))
            new = secrets.token_hex(4)
            self.assertTrue(db.change_supervisor_password("SUP001", supervisor, new))
            with patch.dict(os.environ, COMPLISCAN_SUPERVISOR_PASSWORD="", COMPLISCAN_OFFICER_PASSWORD=""):
                db.init_db()
            self.assertTrue(db.verify_supervisor("SUP001", new))
            self.assertIsNone(db.verify_supervisor("SUP001", supervisor))

    def test_transaction_rollback_and_corrupt_file(self):
        folder = Path(self.folder.name)
        filename = "result.json"
        (folder / filename).write_text("{}")
        def write(session):
            db._scans().update_one({"_id": "test"}, {"$inc": {"n": 1}}, upsert=True, session=session)
        evidence_store.commit("test", folder, [], filename, write)
        with self.assertRaises(HTTPException) as failure:
            evidence_store.commit("test", folder, [], filename, write)
        self.assertEqual(failure.exception.status_code, 503)
        self.assertEqual(db._scans().find_one({"_id": "test"})["n"], 1)
        db._mongo_db.evidence.update_one({}, {"$set": {"data": b"changed"}})
        with self.assertRaises(HTTPException) as corrupt:
            evidence_store.read("test", filename)
        self.assertEqual(corrupt.exception.status_code, 503)
