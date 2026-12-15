import unittest
from unittest.mock import patch

import numpy as np
import zxingcpp as zx

from app.barcodes import read_codes, valid_ean13


def symbol(value, kind):
    code = zx.create_barcode(value, kind)
    return np.asarray(zx.write_barcode_to_image(code, scale=4))


class BarcodeTests(unittest.TestCase):
    def test_checksum_and_ascii_length(self):
        self.assertTrue(valid_ean13("8901719134852"))
        self.assertTrue(valid_ean13("0123456789012"))
        for value in ["8901719134851", "890171913485", "8901719134852\n", "８901719134852"]:
            self.assertFalse(valid_ean13(value))

    def test_rotated_ean_pixels(self):
        image = symbol("8901719134852", zx.BarcodeFormat.EAN13)
        self.assertEqual(read_codes(np.rot90(image).copy()),
                         {"ean13": ["8901719134852"], "qr_detected": False})

    def test_qr_payload_is_not_a_product_identifier(self):
        for value in ["8901719134852", "https://example.invalid/private"]:
            self.assertEqual(read_codes(symbol(value, zx.BarcodeFormat.QRCode)),
                             {"ean13": [], "qr_detected": True})

    def test_no_code_and_decoder_failure_are_distinct(self):
        image = np.zeros((300, 300, 3), dtype=np.uint8)
        self.assertEqual(read_codes(image), {"ean13": [], "qr_detected": False})
        with patch.object(zx, "read_barcodes", side_effect=RuntimeError):
            with self.assertLogs("app.barcodes", level="WARNING"):
                self.assertEqual(read_codes(image), {"unavailable": True})
