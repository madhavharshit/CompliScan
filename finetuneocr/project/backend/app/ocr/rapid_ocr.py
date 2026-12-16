import os

import cv2
import numpy as np
from typing import List, Dict, Any
import logging

logger = logging.getLogger(__name__)


class RapidOCREngine:
    """PP-OCRv4 inference through ONNX Runtime for the scanning service."""

    def __init__(self):
        self.available = False
        self.ocr = None
        try:
            from rapidocr_onnxruntime import RapidOCR
            if os.getenv("COMPLISCAN_CLOUD_DEMO") == "1":
                cv2.setNumThreads(1)
                self.ocr = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1,
                                    det_limit_type="max", max_side_len=736,
                                    rec_batch_num=2)
            else:
                self.ocr = RapidOCR()
            self.available = True
            logger.info("RapidOCR initialized")
        except Exception as e:
            logger.warning(f"RapidOCR unavailable: {e}")

    @staticmethod
    def _poly_to_bbox(box) -> List[int]:
        try:
            pts = np.array(box, dtype=float).reshape(-1, 2)
            return [int(np.min(pts[:, 0])), int(np.min(pts[:, 1])),
                    int(np.max(pts[:, 0])), int(np.max(pts[:, 1]))]
        except Exception:
            return [0, 0, 0, 0]

    def text_lines(self, image):
        lines, _ = self.ocr(cv2.cvtColor(image, cv2.COLOR_BGR2RGB), use_cls=False, use_rec=False)
        return lines or []

    def direction(self, line):
        votes, _ = self.ocr(cv2.cvtColor(line, cv2.COLOR_BGR2RGB),
                            use_det=False, use_cls=True, use_rec=False)
        return votes[0] if votes else ("", 0.)

    def detect_text(self, image: np.ndarray) -> List[Dict[str, Any]]:
        if not self.available or image is None or image.size == 0:
            return []
        try:
            rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB) if len(image.shape) == 3 else image
            out = self.ocr(rgb)
            # rapidocr returns (results, elapse); be tolerant of plain lists
            results = out[0] if isinstance(out, tuple) else out
            parsed = []
            for item in results or []:
                try:
                    box, text, conf = item[0], str(item[1]), float(item[2])
                except Exception:
                    continue
                if not text.strip():
                    continue
                parsed.append({
                    "text": text.strip(),
                    "bbox": self._poly_to_bbox(box),
                    "confidence": max(0.0, min(1.0, conf)),
                })
            logger.info(f"RapidOCR detected {len(parsed)} text regions")
            return parsed
        except Exception as e:
            raise RuntimeError("RapidOCR inference failed") from e


def get_rapid_engine() -> RapidOCREngine:
    return RapidOCREngine()
