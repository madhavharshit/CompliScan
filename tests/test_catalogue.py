from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from http.client import HTTPException
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from app import open_food_facts as off
from app.catalogue_comparison import compare_catalogue

CODE = "8906010502232"
OTHER = "8904043901015"
PRODUCT = {"product_name": "Test wafers", "brands": "Test", "quantity": "22 g"}


def image(*codes):
    return {"image_id": "image_2", "barcodes": {"ean13": list(codes)}}


class ClientTests(unittest.TestCase):
    def fetch(self, status, payload):
        with patch.object(off, "HTTPSConnection") as connection:
            client = connection.return_value
            response = client.getresponse.return_value.__enter__.return_value
            response.status = status
            response.read.return_value = payload
            product = off._fetch(off.HOSTS["production"], CODE)
            client.request.assert_called_once_with(
                "GET", f"/api/v2/product/{CODE}?fields=code,product_name,brands,quantity",
                headers={"User-Agent": off.USER_AGENT, "Accept": "application/json"})
            response.read.assert_called_once_with(off.MAX_BYTES + 1)
            client.close.assert_called_once()
            return product

    def test_fields_and_missing_product(self):
        body = {"code": CODE, "status": 1, "product": {**PRODUCT, "ignored": "extra"}}
        self.assertEqual(self.fetch(200, json.dumps(body).encode()), PRODUCT)
        for status in (200, 404):
            self.assertIsNone(self.fetch(status, json.dumps({"code": CODE, "status": 0}).encode()))

    def test_invalid_responses_are_never_products_or_misses(self):
        for status, body in [(200, b"bad"), (404, b"not found"), (301, b""), (429, b""),
                             (503, b""), (200, b"x" * (off.MAX_BYTES + 1))]:
            with self.subTest(status=status), self.assertRaises((HTTPException, ValueError)):
                self.fetch(status, body)
        for payload in [{"status": 1, "code": OTHER, "product": PRODUCT},
                        {"status": 1, "code": CODE, "product": {"code": OTHER}},
                        {"status": 1, "code": CODE, "product": []},
                        {"status": False, "code": CODE}]:
            with self.assertRaises(ValueError):
                off._product(payload, CODE)


class CacheTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "cache.sqlite"
        self.client = off.Catalogue(self.path, "production")
        fetch = patch.object(off, "_fetch", return_value=PRODUCT)
        self.fetch = fetch.start()
        self.addCleanup(fetch.stop)
        clock = patch.object(off.time, "time", return_value=1000000)
        self.now = clock.start()
        self.addCleanup(clock.stop)

    def test_restart_and_expiry(self):
        first = self.client.lookup(CODE)
        self.assertEqual(first["source"], "live")
        self.now.return_value += off.DAY - 1
        again = off.Catalogue(self.path, "production").lookup(CODE)
        self.assertEqual(again, {**first, "source": "cache"})
        self.fetch.assert_called_once()
        self.now.return_value += 1
        self.fetch.return_value = {**PRODUCT, "quantity": "50 g"}
        self.assertEqual(self.client.lookup(CODE)["product"]["quantity"], "50 g")
        self.assertEqual(first["product"]["quantity"], "22 g")

    def test_expired_entry_only_used_as_labelled_fallback(self):
        first = self.client.lookup(CODE)
        self.now.return_value += off.DAY
        self.fetch.side_effect = TimeoutError
        self.assertEqual(self.client.lookup(CODE), {**first, "source": "stale"})
        self.now.return_value += 6 * off.DAY
        self.assertEqual(self.client.lookup(CODE), {"status": "unavailable"})

    def test_negative_cache_and_transient_failure(self):
        self.fetch.return_value = None
        self.assertEqual(self.client.lookup(CODE)["status"], "not_found")
        self.now.return_value += 3599
        self.assertEqual(self.client.lookup(CODE)["source"], "cache")
        self.now.return_value += 1
        self.fetch.side_effect = HTTPException
        self.assertEqual(self.client.lookup(CODE)["status"], "unavailable")
        self.assertEqual(self.client.lookup(CODE)["status"], "unavailable")
        self.assertEqual(self.fetch.call_count, 2)
        self.now.return_value += 61
        self.fetch.side_effect = None
        self.fetch.return_value = PRODUCT
        self.assertEqual(self.client.lookup(CODE)["source"], "live")

    def test_shared_request_budget(self):
        for i in range(15):
            base = f"{i:012}"
            check = -sum(int(n) * (1 if j % 2 == 0 else 3) for j, n in enumerate(base)) % 10
            self.client.lookup(base + str(check))
        self.assertEqual(self.fetch.call_count, 15)
        self.assertEqual(off.Catalogue(self.path, "production").lookup(CODE)["status"], "rate_limited")
        self.now.return_value += 60
        self.assertEqual(self.client.lookup(CODE)["source"], "live")

    def test_duplicate_request_during_fetch_is_suppressed(self):
        started, finish = Event(), Event()

        def blocking_fetch(host, code):
            started.set()
            self.assertTrue(finish.wait(3))
            return PRODUCT

        self.fetch.side_effect = blocking_fetch
        with ThreadPoolExecutor(max_workers=1) as workers:
            first = workers.submit(self.client.lookup, CODE)
            try:
                self.assertTrue(started.wait(2))
                other = off.Catalogue(self.path, "production")
                self.assertEqual(other.lookup(CODE)["status"], "unavailable")
            finally:
                finish.set()
            self.assertEqual(first.result()["source"], "live")
        self.assertEqual(other.lookup(CODE)["source"], "cache")
        self.fetch.assert_called_once()

    def test_invalid_code_disabled_or_broken_cache(self):
        self.assertEqual(self.client.lookup(CODE[:-1])["status"], "invalid")
        self.assertEqual(off.Catalogue(self.path, "off").lookup(CODE)["status"], "disabled")
        self.path.mkdir()
        with self.assertLogs(off.__name__, level="WARNING"):
            self.assertEqual(self.client.lookup(CODE)["status"], "unavailable")
        self.fetch.assert_not_called()


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        self.catalogue = Mock(host="world.openfoodfacts.org")
        self.catalogue.lookup.return_value = {"status": "found", "product": PRODUCT}

    def compare(self, key, value, reference, confidence=.9):
        fields = {key: {"detected": bool(value), "value": value,
                        "image_id": "image_1", "confidence": confidence}}
        images = [{"image_id": "image_1", "barcodes": {"unavailable": True}}, image(CODE)]
        original = deepcopy((images, fields))
        product = {"product_name" if key == "product_name" else "quantity": reference}
        self.catalogue.lookup.return_value = {"status": "found", "product": product}
        result = compare_catalogue(images, fields, self.catalogue)
        self.assertEqual((images, fields), original)
        self.assertEqual(result["barcode_images"], ["image_2"])
        field = result["comparisons"][key]
        self.assertEqual(field["image_id"], "image_1")
        self.assertEqual(field["ocr"], value)
        return field["status"]

    def test_one_lookup_even_with_repeated_code(self):
        compare_catalogue([image(CODE), image(CODE)], {}, self.catalogue)
        self.catalogue.lookup.assert_called_once_with(CODE)

    def test_skip_ambiguous_or_invalid_codes(self):
        for codes, expected in [((), "no_code"), ((CODE[:-1],), "no_code"), ((CODE, OTHER), "mixed_codes")]:
            self.assertEqual(compare_catalogue([image(*codes)], {}, self.catalogue)["status"], expected)
        self.catalogue.lookup.assert_not_called()

    def test_name_normalization_keeps_variants(self):
        self.assertEqual(self.compare("product_name", "Café-crème", "CAFÉ CRÈME"), "match")
        self.assertEqual(self.compare("product_name", "Snack 1", "Snack 2"), "different")
        self.assertEqual(self.compare("product_name", "Milk 1.5%", "Milk 15%"), "different")
        self.assertEqual(self.compare("product_name", "Snack", "Snack XL", .32), "uncertain")
        self.assertEqual(self.compare("product_name", None, "Snack"), "missing")
        self.assertEqual(self.compare("product_name", "Snack", None), "missing")

    def test_equivalent_net_quantities(self):
        for left, right in [("500 g", "0.5 kg"), ("0.1g", "100 mg"), ("1 L", "1000ml"),
                            ("5 cl", "50 ml"), ("2 pcs", "2 pieces")]:
            self.assertEqual(self.compare("net_quantity", left, right), "match")

    def test_wrong_quantity_and_ambiguous_units(self):
        self.assertEqual(self.compare("net_quantity", "220 g", "22g"), "different")
        for reference in ("22 ml", "2 x 11g", "10+12g", "0 g", "22", "1,0 kg"):
            self.assertEqual(self.compare("net_quantity", "22 g", reference), "incomparable")

    def test_no_claim_when_product_missing(self):
        for status in ("not_found", "rate_limited", "unavailable"):
            self.catalogue.lookup.return_value = {"status": status}
            self.assertNotIn("comparisons", compare_catalogue([image(CODE)], {}, self.catalogue))
