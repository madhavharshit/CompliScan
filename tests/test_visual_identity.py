from copy import deepcopy
import json
import unittest
from unittest.mock import patch

import numpy as np
import zxingcpp as zx

from app import visual_identity as visual
from app.barcodes import read_codes
from app.compliance import evaluate, reassess
from app.declarations.identity import identity_rank
from app.declarations.spatial import make_field
from scripts.benchmark_visual_identity import score
from scripts.train_visual_identity import DATA, fit, training_rows
from tests.test_barcodes import symbol
from tests.test_identity import RULES, box, panel


def candidate(value, score=.64):
    return dict(value=value, source_text=value + "®", bbox=[10, 20, 140, 52],
                ocr_source="full", ocr_confidence=.98, score=score)


def front(role="brand", value="Juniper", score=.64):
    photo = panel("Milk Powder")
    photo.update(line_roles={role: [candidate(value, score)]}, sha256="original",
                 barcodes={"ean13": ["4006381333931"]})
    return photo


class VisualIdentityTests(unittest.TestCase):
    def test_paired_scoring_keeps_absences_and_replays_separate(self):
        def reading(brand, flavour=None):
            fields = {"brand": brand, "flavour": flavour}
            return {"single": fields, "combined": fields}

        rows = [
            dict(expected={"brand": "Juniper", "flavour": None}, before=reading(None),
                 after=reading("JUNIPER", "Mint"), replay=reading("Juniper")),
            dict(expected={"brand": "Cinder"}, before=reading("Cinder"), after=reading("Cinder"))
        ]
        first, revised, replay = [s["counts"] for s in score(rows) if s["mode"] == "combined"]
        self.assertEqual(first["brand"], {"exact": 1, "missed": 1})
        self.assertEqual(revised["flavour"], {"false_positive": 1})
        self.assertEqual(replay["brand"], {"exact": 2})
        self.assertEqual(replay["flavour"], {"correct_absence": 1})
        self.assertFalse(replay["product_name"])

    def test_evaluation_products_and_photos_are_disjoint(self):
        training = list(training_rows())
        codes = {row["product"] for row in training}
        digests = {row["sha256"] for row in training}
        for name, count in (("results", 46), ("independent", 19), ("heldout", 18)):
            rows = json.loads((DATA / "visual-identity" / (name + ".json")).read_text())
            self.assertEqual(len(rows), count)
            for row in rows:
                self.assertNotIn(row["code"], codes)
                codes.add(row["code"])
                self.assertGreaterEqual(len(row["photos"]), 2)
                self.assertEqual(row["photos"][0]["view"], "front")
                for photo in row["photos"]:
                    self.assertNotIn(photo["sha256"], digests)
                    digests.add(photo["sha256"])
                self.assertTrue(set(row["ean13"]) <= {row["code"]})

    def test_model_matches_training_groups(self):
        model = json.loads(visual.MODEL.read_text())
        rows = list(training_rows())
        # Two development images contained no usable full or preview lines.
        empty = {"7622202265525-1.jpg", "8901058000252-1.jpg"}
        used = [r for r in rows if r["image"] not in empty]
        self.assertEqual(model["products"], len({r["product"] for r in used}))
        self.assertEqual(model["photos"], len(used))
        self.assertEqual(len({r["sha256"] for r in rows}), len(rows))
        self.assertTrue(all(n > 0 for n in model["positives"].values()))
        self.assertTrue(np.isfinite(visual.weights()).all())

    def test_fit_learns_and_rejects_unlabelled_target(self):
        x = np.array([[0.], [.2], [.9], [1.]])
        coef = fit(x, np.array([0, 0, 1, 1]), ["a", "a", "b", "c"])
        self.assertGreater(coef[1], 0)
        with self.assertRaises(ValueError):
            fit(x, np.zeros(4), ["a", "a", "b", "c"])

    def test_model_observes_pixels_and_projects_preview(self):
        pixels = np.zeros((200, 600, 3), np.uint8)
        line = box("Juniper", 10)
        first = visual.rank(pixels, [], [line], (300, 100))["brand"][0]
        pixels[20:84, 60:540:2, 2] = 255
        second = visual.rank(pixels, [], [line], (300, 100))["brand"][0]
        self.assertNotEqual(first["score"], second["score"])
        self.assertEqual(first["ocr_source"], "preview")
        self.assertEqual(first["bbox"], [60, 20, 540, 84])
        self.assertEqual(line.bbox, [30, 10, 270, 42])

    def test_fallback_for_missing_model_and_empty_frames(self):
        frame = np.zeros((80, 300, 3), np.uint8)
        self.assertFalse(any(visual.rank(frame, []).values()))
        with patch.object(visual, "weights", side_effect=OSError), self.assertLogs("app.visual_identity"):
            self.assertEqual(visual.rank(frame, [box("Juniper", 10)]), {})

    def test_prior_and_crop_are_preserved_without_changing_ocr(self):
        photo = front()
        original = deepcopy(photo)
        brand = visual.refine(photo, [photo])["brand"]
        self.assertEqual(brand["value"], "Juniper")
        self.assertEqual(brand["prior"], original["fields"]["brand"])
        self.assertEqual(brand["bbox"], [10, 20, 140, 52])
        self.assertEqual(brand["source_text"], "Juniper®")
        self.assertEqual(brand["image_id"], photo["image_id"])
        self.assertEqual(brand["ocr_confidence"], .98)
        self.assertLess(brand["confidence"], .55)
        self.assertEqual(photo, original)

    def test_same_ean_needs_independent_corroborating_text(self):
        photo = front(score=.24)
        image = symbol("4006381333931", zx.BarcodeFormat.EAN13)
        photo["barcodes"] = read_codes(image)
        back = panel("Juniper", name="second", view="back")
        back.update(sha256="another", barcodes=read_codes(np.rot90(image).copy()))

        def brand(**overrides):
            return visual.refine(photo, [photo, {**back, **overrides}])["brand"]

        supported = brand()
        self.assertEqual(supported["value"], "Juniper")
        self.assertEqual(supported["corroboration"], dict(image_id="second", same_ean=True))
        self.assertEqual(supported["image_id"], "front")
        self.assertFalse(brand(boxes=[])["detected"])
        self.assertFalse(brand(sha256="original")["detected"])
        self.assertFalse(brand(barcodes={"ean13": ["4006381333932"]})["detected"])
        self.assertFalse(brand(barcodes={"ean13": ["5901234123457"]})["detected"])

    def test_two_matches_can_support_an_unbarcoded_front(self):
        photo = front(score=.32)
        photo.pop("barcodes")
        other = panel("Milk Powder", "Juniper", name="second", view="back")
        other.update(sha256="other", barcodes={"ean13": ["4006381333931"]})
        brand = visual.refine(photo, [photo, other])["brand"]
        self.assertFalse(brand["corroboration"]["same_ean"])
        other["boxes"].pop(0)
        self.assertFalse(visual.refine(photo, [photo, other])["brand"]["detected"])

    def test_do_not_use_conflicting_codes_ambiguous_scores_or_verified_values(self):
        photo = front()
        other = dict(image_id="other", barcodes={"ean13": ["5901234123457"]})
        self.assertIs(visual.refine(photo, [photo, other]), photo["fields"])
        photo["line_roles"]["brand"].append(candidate("Cinder", .61))
        self.assertFalse(visual.refine(photo, [photo])["brand"]["detected"])
        photo["line_roles"]["brand"].pop()
        photo["fields"]["brand"]["officer_verified"] = True
        self.assertFalse(visual.refine(photo, [photo])["brand"]["detected"])

    def test_flavour_cannot_take_a_word_from_the_title(self):
        photo = front("flavour", "Mango")
        photo["fields"]["product_name"] = make_field("Mango Juice", box("Mango Juice", 60))
        self.assertFalse(visual.refine(photo, [photo])["flavour"]["detected"])
        photo["line_roles"]["flavour"] = [candidate("Vanilla")]
        self.assertEqual(visual.refine(photo, [photo])["flavour"]["value"], "Vanilla")

    def test_model_title_requires_review_and_never_displaces_verified_title(self):
        photo = front("product_name", "Morning Crunch")
        photo["boxes"] = []
        report = evaluate([photo], RULES)
        name = report["fields"]["product_name"]
        self.assertEqual(name["value"], "Morning Crunch")
        self.assertEqual(next(c for c in report["checks"] if c["id"] == "product_name")["status"], "REVIEW")
        photo["fields"]["product_name"].update(officer_verified=True, confidence=.1)
        self.assertEqual(visual.refine(photo, [photo])["product_name"]["value"], "Milk Powder")

    def test_weak_title_that_looks_like_a_logo_is_kept_for_review(self):
        photo = front()
        photo["fields"]["product_name"] = make_field("Juniper", box("Juniper", 10), .5)
        original = deepcopy(photo)
        result = visual.refine(photo, [photo])
        self.assertEqual(result["brand"]["value"], "Juniper")
        self.assertEqual(result["product_name"]["value"], "Juniper")
        self.assertTrue(result["product_name"]["ocr_disputed"])
        self.assertEqual(photo, original)
        photo["fields"]["product_name"]["officer_verified"] = True
        self.assertFalse(visual.refine(photo, [photo])["brand"]["detected"])

    def test_recapture_keeps_confirmed_optional_fields(self):
        original = panel("Brand: Rain", "Product: Soap", "Flavor: Mint")
        report = evaluate([original], RULES)
        report["fields"]["brand"]["officer_verified"] = True
        retake = panel("Brand: Wave", "Product: Hand Wash", name="other")
        revised = reassess(report, [original], [retake], RULES, "product_name")
        self.assertEqual(revised["fields"]["brand"]["value"], "Rain")

    def test_front_agreement_beats_rear_copy_without_inflating_confidence(self):
        source = panel("Quillo")
        source["fields"]["product_name"] = {**make_field("Quillo", box("Quillo", 20), .5),
                                              "ocr_status": "agree"}
        before = deepcopy(source)
        back = panel("Organic Rice", name="other", view="back")
        self.assertGreater(identity_rank(source["fields"], "front"), identity_rank(back["fields"], "back"))
        self.assertEqual(source, before)

    def test_brand_prefix_requires_word_boundary_and_weak_title(self):
        photo = front()
        fields = photo["fields"]
        for title, confidence in (("Juniper Works", .8), ("Juniperland Soap", .5)):
            fields["product_name"] = make_field(title, box(title, 20), confidence)
            self.assertFalse(visual.refine(photo, [photo])["brand"]["detected"])
        fields["product_name"] = make_field("Juniper Works", box("Juniper Works", 20), .5)
        name = visual.refine(photo, [photo])["product_name"]
        self.assertEqual(name["value"], "Works")
        self.assertEqual(name["prior"]["value"], "Juniper Works")
        self.assertTrue(name["ocr_disputed"])
        self.assertEqual(name["source_text"], "Juniper Works")

    def test_duplicate_flavour_and_partial_title_do_not_replace_disputed_readings(self):
        for role, proposal, title in [
            ("flavour", "Chocolate Cranberry", "Chocolate Cranberry"),
            ("product_name", "White Bread", "Sandwich White Bread"),
        ]:
            with self.subTest(role=role):
                photo = front(role, proposal, score=.9)
                photo["fields"]["product_name"] = {
                    **make_field(title, box(title, 20), .8), "ocr_status": "disagree"
                }
                prior = deepcopy(photo["fields"])
                self.assertEqual(visual.refine(photo, [photo]), prior)

    def test_vertical_fruit_word_does_not_establish_a_flavour(self):
        photo = front("flavour", "Orange")
        photo["line_roles"]["flavour"][0]["bbox"] = [30, 60, 55, 200]
        self.assertFalse(visual.refine(photo, [photo])["flavour"]["detected"])

    def test_compact_nutrition_claim_is_not_a_brand(self):
        for value in ("RICHINDIETARYFIBER", "HighInFibre", "SourceOfIron", "LowInSodium"):
            with self.subTest(value=value):
                photo = front(value=value, score=.95)
                self.assertFalse(visual.refine(photo, [photo])["brand"]["detected"])
        photo = front(value="Highland")
        self.assertEqual(visual.refine(photo, [photo])["brand"]["value"], "Highland")

    def test_complete_labelled_badge_over_shorter_flavour(self):
        photo = panel("Wafers", "Spicy", "Masala", "Flavour")
        flavour = photo["fields"]["flavour"]
        self.assertEqual(flavour["value"], "Spicy Masala")
        self.assertIn("Spicy Masala", flavour["source_text"])
