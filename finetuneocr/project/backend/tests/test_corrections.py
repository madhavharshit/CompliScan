from io import BytesIO
import unittest
from unittest.mock import Mock, patch

import cv2
import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app import main
from app.preprocessing.corrections import lighting, orient, prepare, rectify


def label():
    frame = np.full((480, 640, 3), 185, np.uint8)
    for y in (110, 220, 330):
        cv2.putText(frame, "NET WT 70 g", (70, y), 0, 2, (20, 20, 20), 4)
    return frame


LINES = np.float32([[[40, y], [420, y], [420, y+46], [40, y+46]] for y in (60, 170, 280)])


class CorrectionTests(unittest.TestCase):
    def test_trapezoid_rectification_round_trip(self):
        frame = np.zeros((540, 720, 3), dtype=np.uint8)
        corners = np.int32([[110, 40], [620, 75], [700, 490], [20, 520]])
        cv2.fillConvexPoly(frame, corners, (215, 215, 215))
        original = frame.copy()
        result, matrix = rectify(frame)
        h, w = result.shape[:2]
        rect = np.float32([[[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]]])
        restored = cv2.perspectiveTransform(rect, np.linalg.inv(matrix))
        np.testing.assert_allclose(restored[0], corners, atol=4)
        np.testing.assert_array_equal(frame, original)

    def test_small_logo_rectangle_and_blank_background_are_left_alone(self):
        frame = np.full((600, 800, 3), 255, np.uint8)
        cv2.rectangle(frame, (80, 80), (180, 150), (0, 0, 0), 3)
        self.assertIs(rectify(frame)[0], frame)
        for value in (0, 140, 255):
            frame[:] = value
            self.assertEqual(lighting(frame)[1], [])

    def test_localized_glare_reduced_without_darkening_surroundings(self):
        frame = np.full((400, 500, 3), 225, np.uint8)
        cv2.circle(frame, (150, 150), 40, (255, 255, 255), -1)
        before = frame.copy()
        result, steps = lighting(frame)
        self.assertIn("glare", steps)
        self.assertLess(result[150, 150, 0], 255)
        self.assertGreater(result[150, 150, 0], 220)
        self.assertLess(abs(int(result[0, 0, 0])-225), 4)
        np.testing.assert_array_equal(frame, before)

    def test_faint_print_gets_more_contrast(self):
        faint = (label().astype(float)*.24 + 130).astype(np.uint8)
        result, steps = lighting(faint)
        self.assertIn("contrast", steps)
        self.assertGreater(result.std(), faint.std())

    def test_inversion_requires_multiple_confident_votes(self):
        frame = label()
        for label_id, score, angle in [("180", .99, -180), ("180", .6, 0), ("0", .99, 0)]:
            result, _, rotation = orient(frame, LINES, lambda _: (label_id, score))
            self.assertEqual(rotation, angle)
            np.testing.assert_array_equal(result, frame[::-1, ::-1] if angle else frame)
        self.assertEqual(orient(frame, LINES[:1], lambda _: ("180", 1))[2], 0)

    def test_skew_and_both_quarter_turns_round_trip(self):
        frame = label()
        for degrees in (90, -90, 8, -7):
            matrix = cv2.getRotationMatrix2D((320, 240), -degrees, 1)
            lines = cv2.transform(LINES, matrix)
            def direction(_):
                return ("180" if degrees == -90 else "0", .99)
            _, transform, angle = orient(frame, lines, direction)
            self.assertAlmostEqual(abs(angle), abs(degrees), delta=.1)
            aligned = cv2.perspectiveTransform(lines, transform)
            np.testing.assert_allclose(aligned[:, 0, 1], aligned[:, 1, 1], atol=.1)
            np.testing.assert_allclose(cv2.perspectiveTransform(aligned, np.linalg.inv(transform)), lines, atol=.1)

    def test_mixed_or_sparse_text_cannot_force_a_rotation(self):
        mixed = np.concatenate([LINES, LINES[:, :, ::-1]])
        engine = Mock()
        engine.text_lines.return_value = mixed
        engine.direction.return_value = ("0", .98)
        frame = label()
        original = frame.copy()
        _, info = prepare(frame, engine)
        self.assertEqual(info["rotation_degrees"], 0)
        np.testing.assert_array_equal(frame, original)
        self.assertLessEqual(engine.direction.call_count, 5)

    def test_corrected_endpoint_shares_limits_and_skips_noop_recognition(self):
        content = BytesIO()
        Image.new("RGB", (640, 480), "white").save(content, format="JPEG")
        with TestClient(main.app) as client, patch.object(main, "ocr_engine", available=True) as engine:
            def send(data=content.getvalue()):
                return client.post("/api/corrected", files={"image": ("label.jpg", data, "image/jpeg")})
            self.assertEqual(send(b"bad").status_code, 422)
            self.assertEqual(send(b"x" * 1048577).status_code, 413)
            with main._preview_slots, main._preview_slots:
                self.assertEqual(send().status_code, 429)
            engine.text_lines.return_value = []
            self.assertEqual(send().json()["preprocessing"]["steps"], [])
            engine.detect_text.assert_not_called()
            engine.text_lines.return_value = LINES
            engine.direction.return_value = ("180", .98)
            engine.detect_text.return_value = []
            response = send()
            self.assertEqual(response.json()["preprocessing"]["rotation_degrees"], -180)
            engine.detect_text.assert_called_once()
            engine.detect_text.side_effect = RuntimeError("private")
            self.assertEqual(send().status_code, 503)
