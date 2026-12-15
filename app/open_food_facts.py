"""Read-only product lookup. This module receives a barcode, never an inspection."""
from contextlib import closing
from datetime import datetime, timezone
from http.client import HTTPException, HTTPSConnection
import json
import logging
from pathlib import Path
import sqlite3
import ssl
import time

import certifi

from .barcodes import valid_ean13

DAY = 86400
MAX_BYTES = 65536
HOSTS = {"production": "world.openfoodfacts.org", "staging": "world.openfoodfacts.net"}
FIELDS = ("product_name", "brands", "quantity")
USER_AGENT = "CompliScan/0.4.2 (+https://github.com/sawaransh/CompliScan)"


def _product(payload: dict, code: str) -> dict | None:
    if (not isinstance(payload, dict) or payload.get("code") != code
            or type(payload.get("status")) is not int):
        raise ValueError("Unexpected product identifier")
    if payload.get("status") == 0:
        return None
    item = payload.get("product")
    if payload.get("status") != 1 or not isinstance(item, dict) or item.get("code", code) != code:
        raise ValueError("Unexpected product response")
    result = {}
    for field in FIELDS:
        value = item.get(field)
        if isinstance(value, str) and 0 < len(value) <= 256 and value.strip():
            clean = " ".join(value.split())
            if clean.isprintable():
                result[field] = clean
    return result


def _fetch(host: str, code: str) -> dict | None:
    # Never follow redirects or forward headers from the inspection request.
    path = f"/api/v2/product/{code}?fields=code,product_name,brands,quantity"
    context = ssl.create_default_context(cafile=certifi.where())
    with closing(HTTPSConnection(host, timeout=3, context=context)) as client:
        client.request("GET", path, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        with client.getresponse() as response:
            if response.status not in (200, 404):
                raise HTTPException("Product service unavailable")
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                raise ValueError("Oversize catalogue response")
            product = _product(json.loads(body), code)
            if response.status == 404 and product is not None:
                raise ValueError("Inconsistent product response")
            return product


def _snapshot(product, fetched: int, source: str) -> dict:
    return {
        "status": "found" if product is not None else "not_found",
        "source": source,
        "fetched_at": datetime.fromtimestamp(fetched, timezone.utc).isoformat(),
        "product": product or {},
    }


class Catalogue:
    """Bounded SQLite cache shared by local app workers, separate from evidence."""

    def __init__(self, path: Path, mode: str):
        self.path = path
        self.host = HOSTS.get(mode)

    def lookup(self, code: str) -> dict:
        if not self.host or not valid_ean13(code):
            return {"status": "disabled" if not self.host else "invalid"}
        try:
            with closing(sqlite3.connect(self.path, timeout=0.25)) as db:
                return self._lookup(db, code, int(time.time()))
        except (sqlite3.Error, OSError, ValueError, OverflowError, RecursionError):
            logging.getLogger(__name__).warning("Product cache unavailable")
            return {"status": "unavailable"}

    def _lookup(self, db, code, now):
        # Reserve a request before releasing the lock. Never hold a database
        # transaction open while contacting the catalogue.
        stale = None
        with db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS products (
                code TEXT PRIMARY KEY, fetched INTEGER NOT NULL, product TEXT NOT NULL)""")
            db.execute("CREATE TABLE IF NOT EXISTS requests (code TEXT PRIMARY KEY, started INTEGER NOT NULL)")
            row = db.execute("SELECT fetched, product FROM products WHERE code=?", (code,)).fetchone()
            if row:
                fetched, raw = row
                try:
                    product = json.loads(raw)
                    if product is not None:
                        product = _product({"status": 1, "product": product, "code": code}, code)
                    age = now - fetched
                except (ValueError, TypeError, RecursionError):
                    # Ignore a damaged entry and recover on the next allowed request.
                    product, age = None, 7 * DAY
                if 0 <= age < (DAY if product is not None else 3600):
                    return _snapshot(product, fetched, "cache")
                if product is not None and 0 <= age < 7 * DAY:
                    stale = _snapshot(product, fetched, "stale")
            db.execute("DELETE FROM requests WHERE started <= ? OR started > ?", (now - 60, now))
            # Open Food Facts allows 15 product reads per minute per IP.
            if db.execute("SELECT count(*) FROM requests").fetchone()[0] >= 15:
                return stale or {"status": "rate_limited"}
            if not db.execute("INSERT OR IGNORE INTO requests VALUES (?,?)", (code, now)).rowcount:
                return stale or {"status": "unavailable"}

        try:
            product = _fetch(self.host, code)
        except (OSError, HTTPException, ValueError, RecursionError):
            return stale or {"status": "unavailable"}

        with db:
            db.execute("INSERT OR REPLACE INTO products VALUES (?,?,?)", (code, now, json.dumps(product)))
            db.execute("""DELETE FROM products WHERE fetched < ? OR code IN (
                SELECT code FROM products ORDER BY fetched DESC, rowid DESC LIMIT -1 OFFSET 2000)""",
                       (now - 7 * DAY,))
        return _snapshot(product, now, "live")
