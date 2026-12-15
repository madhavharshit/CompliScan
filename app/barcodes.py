"""Read package identifiers locally. These hints never enter the rule engine."""
import logging
import re

import cv2
import numpy as np
import zxingcpp as zx


def valid_ean13(code: str) -> bool:
    """Check the GS1 alternating weights including the final check digit."""
    if not re.fullmatch(r"[0-9]{13}", code):
        return False
    return sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(code)) % 10 == 0


def read_codes(image: np.ndarray) -> dict:
    """Retain EANs and QR presence only. QR payloads may contain private data."""
    try:
        longest = max(image.shape[:2])
        if longest > 2048:
            scale = 2048 / longest
            image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        codes = zx.read_barcodes(image, formats=[zx.BarcodeFormat.EAN13, zx.BarcodeFormat.QRCode])
        numbers = {code.text for code in codes
                   if code.format == zx.BarcodeFormat.EAN13 and valid_ean13(code.text)}
        return {"ean13": sorted(numbers), "qr_detected": any(
            code.format == zx.BarcodeFormat.QRCode for code in codes
        )}
    except (RuntimeError, ValueError, cv2.error):
        logging.getLogger(__name__).warning("Barcode analysis unavailable for one photo")
        return {"unavailable": True}
