from copy import deepcopy
import unittest

from app.catalogue_comparison import compare_fields, compare_recapture
from app.compliance import correct_declaration, evaluate, load_rules, reassess
from app.config import RULES_PATH
from app.db import identity_summary
from app.declarations.extractor import extract_fields
from app.declarations.identity import recognize_identity
from app.identity_support import apply_wordmark
from app.ocr import OCRBox
from app.preview import hints_from_boxes


RULES = load_rules(RULES_PATH)


def box(text, top, height=32, left=30, width=240, confidence=.98, photo="front"):
    return OCRBox(text, confidence, [left, top, left+width, top+height],
                  image_id=photo, original_text=text)


def panel(*lines, name="front", view="front"):
    boxes = [box(line, i*46, photo=name) for i, line in enumerate(lines)]
    return {"boxes": boxes, "fields": extract_fields(boxes), "view": view, "image_id": name,
            "quality": {"sharpness_score": 90, "contrast_score": 90, "glare_score": 90}}


def values(fields):
    return tuple(fields[key]["value"] for key in ("brand", "product_name", "flavour"))


class IdentityTests(unittest.TestCase):
    def test_sideways_category_and_horizontal_logo_keep_separate_coordinates(self):
        logo = box("Juniper", 8, 55, left=65, width=135)
        category = box("Lassi", 55, 398, width=188)
        fields = extract_fields([logo, category])
        self.assertEqual(values(fields), ("Juniper", "Lassi", None))
        self.assertEqual(fields["brand"]["bbox"], logo.bbox)
        self.assertEqual(fields["product_name"]["bbox"], category.bbox)
        self.assertLess(fields["product_name"]["confidence"], .55)
        self.assertFalse(extract_fields([logo, box("Lassi", 400, 398, width=188)])["brand"]["detected"])

    def test_overlapping_letters_end_before_a_flavour_or_include_a_category(self):
        heading = [box("Juniper", 10, 24, width=90), box("Valley", 12, 132),
                   box("Crisp", 94, 92, left=55, width=188)]
        badge = box("ChocoChips", 150, 56, left=70, width=152)
        fields = extract_fields(heading + [badge])
        self.assertEqual(values(fields), ("Juniper", "Valley Crisp", "Choco Chips"))
        self.assertEqual(fields["product_name"]["source_text"], "Valley Crisp")
        self.assertEqual(fields["flavour"]["source_text"], "ChocoChips")
        self.assertEqual(fields["flavour"]["bbox"], badge.bbox)
        badge.text = badge.original_text = "Biscuits"
        self.assertEqual(values(extract_fields(heading + [badge])),
                         ("Juniper", "Valley Crisp Biscuits", None))

    def test_stacked_ingredients_and_small_inset_logo(self):
        fields = extract_fields([box("Peak", 0, 24, left=60, width=100), box("Farm", 12, 56),
                                 box("Oats", 81, 90), box("&Chocolate", 175, 59), box("Cookies", 241)])
        self.assertEqual(values(fields), ("Peak Farm", "Oats & Chocolate Cookies", None))
        self.assertEqual(fields["product_name"]["source_text"], "Oats &Chocolate Cookies")

    def test_sponsor_and_meal_descriptor_stay_out_of_identity(self):
        fields = extract_fields([box("Studio", 0, 21, left=195, width=63),
                                 box("Mountain", 22, 81, width=146, confidence=.79),
                                 box("Korean Ramen", 116, 82),
                                 box("Spicy Kimchi Veg Meal", 185, 54)])
        self.assertEqual(values(fields), ("Mountain", "Korean Ramen", "Spicy Kimchi"))
        self.assertEqual(fields["flavour"]["source_text"], "Spicy Kimchi Veg Meal")

    def test_repeated_mark_and_hyphenated_title_outrank_a_caption(self):
        fields = extract_fields([box("Forest", 0), box("Forest-X", 148, 88),
                                 box("Original Glucose Biscuits", 221, 52)])
        self.assertEqual(fields["product_name"]["value"], "Forest-X")
        self.assertLess(fields["product_name"]["confidence"], .55)

    def test_unfamiliar_spaced_logo_and_inline_trademark_keep_printed_text(self):
        fields = panel("N O V A® Almond Cookies Orange Crème")["fields"]
        self.assertEqual(values(fields), ("NOVA", "Almond Cookies", "Orange Crème"))
        self.assertEqual(fields["brand"]["source_text"], "N O V A® Almond Cookies Orange Crème")
        self.assertEqual(values(panel("Solis (TM) Chips Nacho Cheese")["fields"]),
                         ("Solis", "Chips", "Nacho Cheese"))

    def test_detached_trademark_requires_close_superscript_on_same_photo(self):
        name = box("Kestrel", 20, 60)
        mark = box("™", 16, 15, left=276, width=18)
        fields = extract_fields([name, mark, box("Oat Bar", 112)])
        self.assertEqual(values(fields), ("Kestrel", "Oat Bar", None))
        self.assertEqual(fields["brand"]["bbox"], [30, 16, 294, 80])
        self.assertEqual(fields["brand"]["source_text"], "Kestrel ™")
        for other in (box("™", 16, 15, left=450, width=18),
                      box("™", 16, 15, left=276, width=18, photo="another")):
            self.assertFalse(extract_fields([name, other])["brand"]["detected"])

    def test_wrapped_flavour_only_joins_nearby_print(self):
        fields = panel("Oat Bar", "Dark Chocolate +", "Cranberry")["fields"]
        self.assertEqual(values(fields), (None, "Oat Bar", "Dark Chocolate + Cranberry"))
        self.assertEqual(fields["flavour"]["bbox"], [30, 46, 270, 124])
        self.assertEqual(values(panel("Spreads", "COCOA WITH", "ALMOND")["fields"]),
                         (None, "Spreads", "COCOA WITH ALMOND"))
        apart = [box("Spreads", 0), box("Cocoa with", 46), box("Almond", 97, left=500)]
        self.assertNotEqual(extract_fields(apart)["flavour"]["value"], "Cocoa with Almond")
        self.assertFalse(panel("Cookies", "Ingredients", "Cocoa with", "Almond")["fields"]["flavour"]["detected"])

    def test_repeated_side_print_can_confirm_but_never_enter_the_crop(self):
        boxes = [box("Ever", 0, 60), box("Bloom", 55, 42), box("EverBloom", 73, 36, left=300),
                 box("Classic", 116, 25)]
        title = extract_fields(boxes)["product_name"]
        self.assertEqual(title["value"], "Ever Bloom Classic")
        self.assertEqual(title["source_text"], title["value"])
        self.assertEqual(title["bbox"], [30, 0, 270, 141])

    def test_visual_prefix_separation_keeps_prior_and_respects_officer_edits(self):
        photo = panel("NOVA Organic Rice")
        photo["wordmark"] = {"brand": "Nova", "bbox": [32, 4, 84, 30], "inliers": 10}
        original = deepcopy(photo)
        fields = apply_wordmark(photo["fields"], photo)
        self.assertEqual(values(fields), ("Nova", "Organic Rice", None))
        title = fields["product_name"]
        self.assertTrue(title["ocr_disputed"])
        self.assertEqual(title["source_text"], "NOVA Organic Rice")
        self.assertEqual(title["prior"], original["fields"]["product_name"])
        self.assertEqual(photo, original)
        photo["fields"]["product_name"]["officer_verified"] = True
        self.assertEqual(apply_wordmark(photo["fields"], photo)["product_name"]["value"], "NOVA Organic Rice")
        for other in (panel("Novaland Organic Rice"), panel("Product: NOVA Organic Rice")):
            self.assertEqual(apply_wordmark(other["fields"], photo)["product_name"], other["fields"]["product_name"])

    def test_weak_rear_copy_cannot_erase_a_front_logo_or_flavour(self):
        front = panel("Flavour: Mango")
        back = panel("Storage", "Bright", name="back", view="back")
        first = evaluate([front], RULES)
        for order in ([front, back], [back, front]):
            self.assertEqual(values(evaluate(order, RULES)["fields"]), (None, None, "Mango"))
        later = reassess(first, [front], [back], RULES, "date")
        self.assertEqual(values(later["fields"]), (None, None, "Mango"))
        clear = panel("Product: Fruit Drink", name="other", view="back")
        self.assertEqual(evaluate([front, clear], RULES)["fields"]["product_name"]["value"], "Fruit Drink")

    def test_separate_variant_ribbon_keeps_its_own_bounds(self):
        readings = panel("Rose", "Almond", "Butter")["fields"]
        self.assertEqual(values(readings), (None, "Almond Butter", "Rose"))
        self.assertEqual(readings["flavour"]["bbox"], [30, 0, 270, 32])
        self.assertEqual(readings["product_name"]["source_text"], "Almond Butter")
        self.assertEqual(values(panel("Vanilla", "Milk")["fields"]), (None, "Vanilla Milk", None))

    def test_repeated_caption_and_small_print_do_not_become_a_title(self):
        boxes = [box("Forest", 0, 46), box("Kitchen", 48, 46), box("Masala", 96, 46),
                 box("Mixed Masala Powder", 144, 23)]
        self.assertEqual(values(extract_fields(boxes)), ("Forest", "Kitchen Masala", None))
        for text in ("hillfarm.in", "FLAVOURING SUBSTANCES)", "Free gift"):
            self.assertIsNone(panel(text)["fields"]["product_name"]["value"])
        self.assertEqual(panel("PureCowGhee")["fields"]["product_name"]["value"], "Pure Cow Ghee")

    def test_visual_logo_keeps_source_and_never_fabricates_ocr(self):
        photo = panel("Product: Rice Crackers")
        photo["wordmark"] = {"brand": "Hill", "bbox": [1, 90, 100, 124], "inliers": 11}
        original = deepcopy(photo)
        fields = evaluate([photo], RULES)["fields"]
        self.assertEqual(values(fields), ("Hill", "Rice Crackers", None))
        self.assertIsNone(fields["brand"]["source_text"])
        self.assertEqual(fields["brand"]["ocr_status"], "visual")
        self.assertEqual(fields["brand"]["bbox"], photo["wordmark"]["bbox"])
        self.assertEqual(photo, original)
        labelled = panel("Brand: North", "Product: Rice Crackers")
        labelled["wordmark"] = photo["wordmark"]
        self.assertEqual(evaluate([labelled], RULES)["fields"]["brand"]["value"], "North")

    def test_linked_views_keep_their_own_photo_and_conflicts_block_merging(self):
        front = panel("Product: Rice Crackers")
        back = panel("Product: Rice Crackers", "Flavour: Mint", name="back", view="back")
        fields = evaluate([front, back], RULES)["fields"]
        self.assertEqual(fields["flavour"]["image_id"], "back")
        self.assertEqual(fields["flavour"]["linked_to"], "front")
        self.assertEqual(fields["product_name"]["image_id"], "front")
        other = panel("Product: Rice Crackers", "Flavour: Cheese", name="side", view="right")
        self.assertIsNone(evaluate([front, back, other], RULES)["fields"]["flavour"]["value"])
        front["barcodes"] = {"ean13": ["4006381333931"]}
        back["barcodes"] = {"ean13": ["8906009803777"]}
        self.assertIsNone(evaluate([front, back], RULES)["fields"]["flavour"]["value"])

    def test_matching_ean_can_link_a_flavour_closeup_without_changing_the_title(self):
        front = panel("Product: Rice Crackers")
        stamp = panel("Flavour: Mint", name="extra", view="back")
        first = evaluate([front], RULES)
        before = deepcopy(first)
        self.assertIsNone(evaluate([front, stamp], RULES)["fields"]["flavour"]["value"])
        front["barcodes"] = stamp["barcodes"] = {"ean13": ["4006381333931"]}
        result = reassess(first, [front], [stamp], RULES, "date")
        self.assertEqual(values(result["fields"]), (None, "Rice Crackers", "Mint"))
        self.assertEqual(result["fields"]["flavour"]["image_id"], "extra")
        self.assertEqual(first, before)

    def test_flavour_after_a_complete_name_and_promotional_badges(self):
        fields = extract_fields(panel("BIG PACK", "Korean Ramen Spicy Kimchi")["boxes"])
        self.assertEqual(values(fields), (None, "Korean Ramen", "Spicy Kimchi"))

    def test_two_word_logo_and_modifier_own_different_regions(self):
        boxes = [box("Golden", 0, 36), box("Summit", 34, 50),
                 box("Greek", 119, 56), box("Yogurt", 179, 42)]
        fields = extract_fields(boxes)
        self.assertEqual(values(fields), ("Golden Summit", "Greek Yogurt", None))
        self.assertEqual(fields["brand"]["bbox"], [30, 0, 270, 84])
        self.assertEqual(fields["product_name"]["bbox"], [30, 119, 270, 221])
        boxes.append(box("Brand: Blue Sky", 290, confidence=.62))
        self.assertEqual(extract_fields(boxes)["brand"]["value"], "Blue Sky")

    def test_wide_flavour_badge_is_separate_from_a_possessive_wordmark(self):
        boxes = [box("River's", 0, 62), box("Hill", 58, 26), box("Pasta", 113, 40),
                 box("HOT&SOUR", 160, 80, left=0, width=550)]
        fields = extract_fields(boxes)
        self.assertEqual(values(fields), ("River's Hill", "Pasta", "HOT & SOUR"))
        self.assertEqual(fields["flavour"]["source_text"], "HOT&SOUR")
        self.assertEqual(fields["brand"]["source_text"], "River's Hill")

    def test_protein_requires_an_aligned_product_and_no_nutrient_values(self):
        rows = [box("High", 0, 35), box("Protein", 44, 35)]
        for ending in (box("12 g", 83, 54), box("Muesli", 83, 54, left=650)):
            self.assertNotIn("Protein", extract_fields(rows + [ending])["product_name"]["value"] or "")
        fields = extract_fields(rows + [box("Muesli", 83, 54)])
        self.assertEqual(values(fields), (None, "High Protein Muesli", None))
        self.assertEqual(fields["product_name"]["source_text"], "High Protein Muesli")

    def test_short_badge_overlapping_the_top_of_a_title(self):
        badge = box("Choco Creme", 2, 30)
        heading = box("Pinnacle", 14, 120)
        fields = extract_fields([badge, heading, box("Unreadable", 116, 80, confidence=.64)])
        self.assertEqual(values(fields), (None, "Pinnacle", "Choco Creme"))
        self.assertEqual(fields["product_name"]["bbox"], heading.bbox)
        self.assertEqual(fields["flavour"]["bbox"], badge.bbox)

    def test_repeated_word_and_stacked_category_outrank_captions(self):
        pair = [box("Crispo", 0, 70), box("Crispo", 75, 70), box("Cookies", 180, 20)]
        self.assertEqual(values(extract_fields(pair)), (None, "Crispo Crispo", None))
        heading = [box("Bar", 0, 150), box("Multigrain", 303, 36),
                   box("Energy Bar", 346, 36), box("Roasted Chunk Nut", 395, 41)]
        self.assertEqual(extract_fields(heading)["product_name"]["value"], "Multigrain Energy Bar")

    def test_no_identity_from_promotions_or_rotated_ingredients(self):
        for text in ("Since1932", "More milk", "With added vitamins", "Source of protein"):
            self.assertEqual(values(panel(text)["fields"]), (None, None, None), text)
        ingredients = [box("Ingredients", 0), box("Evergreen", 55, 245, width=68)]
        self.assertEqual(values(extract_fields(ingredients)), (None, None, None))

    def test_wordmark_beside_stack_and_compact_variant_keep_source_boxes(self):
        boxes = [box("North", 8, 42, left=8, width=105),
                 box("Cashew", 0, 38, left=150, width=175),
                 box("Cookies", 47, 40, left=150, width=175),
                 box("Cream&Onion", 103, 42, left=150, width=175),
                 box("Flavour", 128, 20, left=231, width=98)]
        before = deepcopy(boxes)
        recognize_identity(boxes)
        self.assertEqual(boxes, before)
        fields = extract_fields(boxes)
        self.assertEqual(values(fields), ("North", "Cashew Cookies", "Cream & Onion"))
        self.assertEqual(fields["flavour"]["source_text"], "Cream&Onion Flavour")
        self.assertEqual(fields["brand"]["bbox"], boxes[0].bbox)
        self.assertEqual([b.original_text for b in boxes], [b.original_text for b in before])

    def test_wordmark_and_range_do_not_replace_explicit_or_distant_brand(self):
        boxes = [box("Summit", 0, 48), box("Gold", 52, 55), box("Spiced Tea", 109, 27)]
        self.assertEqual(values(extract_fields(boxes)), ("Summit", "Gold Spiced Tea", None))
        boxes.append(box("Brand: Green Peak", 270))
        self.assertEqual(extract_fields(boxes)["brand"]["value"], "Green Peak")
        distant = [box("Hill", 12, left=4, width=96), box("Ginger Tea", 6, left=750)]
        self.assertFalse(extract_fields(distant)["brand"]["detected"])

    def test_badge_and_texture_are_scoped_to_the_heading(self):
        self.assertEqual(values(panel("Peanut Butter", "Crunchy")["fields"]),
                         (None, "Peanut Butter Crunchy", None))
        self.assertEqual(values(panel("Milk Drink", "VanillaFlavour")["fields"]),
                         (None, "Milk Drink", "Vanilla"))
        self.assertEqual(values(panel("Cookies", "Ingredients", "ChocolateFlavour")["fields"]),
                         (None, "Cookies", None))
        self.assertEqual(values(panel("Original", "Style", "Rice Crackers")["fields"]),
                         (None, "Original Style Rice Crackers", None))

    def test_offset_blend_and_dominant_vertical_word(self):
        boxes = [box("Fruit Drink", 40, 100), box("Peach Mango", 135, 35)]
        self.assertEqual(values(extract_fields(boxes)), (None, "Fruit Drink", "Peach Mango"))
        word = box("Evergreen", 15, 245, width=68)
        fields = extract_fields([word])
        self.assertEqual(fields["product_name"]["value"], word.text)
        self.assertLess(fields["product_name"]["confidence"], .55)
        self.assertEqual(fields["product_name"]["bbox"], word.bbox)
        self.assertIsNone(extract_fields([box("Serving", 15, 245, width=68)])["product_name"]["value"])

    def test_variant_badges_and_trailing_quantity_keep_source_words(self):
        fields = panel("North™Potato Chips 90 g", "CHILE", "LIMON", "FLAVOUR")["fields"]
        self.assertEqual(values(fields), ("North", "Potato Chips", "CHILE LIMON"))
        self.assertEqual(fields["product_name"]["source_text"], "North™Potato Chips 90 g")
        self.assertEqual(fields["flavour"]["source_text"], "CHILE LIMON FLAVOUR")
        self.assertEqual(fields["flavour"]["bbox"], [30, 46, 270, 170])
        self.assertEqual(values(panel("Brand: Hills", "Generic name: Cocoa Cookies",
                                      "Flavour: Lemon Flavour")["fields"]),
                         ("Hills", "Cocoa Cookies", "Lemon"))

    def test_flavour_markers_and_integral_ingredients(self):
        for text, expected in (
            ("Potato Chips Tangy Tomato Flavour", (None, "Potato Chips", "Tangy Tomato")),
            ("Vanilla Flavoured Milk", (None, "Milk", "Vanilla")),
            ("Chocolate Milk 200 ml", (None, "Chocolate Milk", None)),
            ("Product: Oat Biscuits - Mango Flavour", (None, "Oat Biscuits", "Mango")),
        ):
            self.assertEqual(values(panel(text)["fields"]), expected)
        self.assertEqual(values(panel("Tea", "Ingredients", "Ginger", "Flavour")["fields"]),
                         (None, "Tea", None))
        self.assertEqual(values(panel("Tea", "Masala", "Munch")["fields"]), (None, "Tea", "Masala Munch"))

    def test_overlapping_logo_and_claims(self):
        boxes = [box("Hills", 0, 90), box("Club Soda", 75, 46)]
        self.assertEqual(values(extract_fields(boxes)), ("Hills", "Club Soda", None))
        self.assertEqual(values(panel("100% Pure", "Coconut Oil")["fields"]), (None, "Coconut Oil", None))
        self.assertEqual(values(panel("Shot on Phone", "Camera Owner")["fields"]), (None, None, None))

    def test_sideways_and_lone_logos_require_confirmation(self):
        boxes = [box("Trail", 5, 156, width=36), box("Almond Bar", 8, 220, left=90, width=52)]
        before = deepcopy(boxes)
        self.assertEqual(recognize_identity(boxes)["product_name"].value, "Almond Bar")
        self.assertEqual(boxes, before)
        fields = extract_fields(boxes)
        self.assertEqual(values(fields), (None, "Almond Bar", None))
        self.assertEqual(fields["product_name"]["bbox"], boxes[1].bbox)
        self.assertFalse(hints_from_boxes(boxes)["fields"]["product_name"]["reliable"])
        self.assertFalse(hints_from_boxes([box("Northstar", 0)])["fields"]["product_name"]["reliable"])

    def test_address_and_nutrition_lines_are_not_product_headings(self):
        for line in ("7-4-112/1MADHUBAN COLONYROADIDAK", "Plot No 45", "North Industrial Area",
                     "450kcal", "artohydrates Sugars Proteins"):
            self.assertEqual(values(panel(line)["fields"]), (None, None, None))

    def test_agreed_front_name_with_logo_beats_back_copy_but_still_needs_review(self):
        front = panel()
        front["boxes"] = [box("Hills", 0, 32), box("Breezy", 30, 108), box("Choco", 126, 30)]
        front["fields"] = extract_fields(front["boxes"])
        front["preview_boxes"] = deepcopy(front["boxes"])
        front["quality"].update(width=320, height=240)
        front["preview_size"] = [320, 240]
        back = panel("Cooking instructions", name="back", view="back")
        for photos in ([back, front], [front, back]):
            report = evaluate(photos, RULES)
            self.assertEqual(values(report["fields"]), ("Hills", "Breezy", "Choco"))
            check = next(c for c in report["checks"] if c["id"] == "product_name")
            self.assertEqual(check["status"], "REVIEW")
        initial = evaluate([front], RULES)
        before = deepcopy(initial)
        revised = reassess(initial, [front], [back], RULES, "package")
        self.assertEqual(values(revised["fields"]), ("Hills", "Breezy", "Choco"))
        self.assertEqual(initial, before)

    def test_separate_printed_labels_and_manufacturer(self):
        im = panel("Brand: North Star", "Product Name: Oat Biscuits", "Flavour: Rose",
                   "Manufactured by: Horizon Foods Ltd", "MRP 25")
        fields = im["fields"]
        self.assertEqual(values(fields), ("North Star", "Oat Biscuits", "Rose"))
        self.assertIn("Horizon", fields["manufacturer"]["value"])
        self.assertEqual(fields["brand"]["source_text"], "Brand: North Star")
        self.assertEqual(fields["brand"]["bbox"], [30, 0, 270, 32])
        self.assertEqual(identity_summary(fields), {"brand": "North Star", "product": "Oat Biscuits", "flavour": "Rose"})
        self.assertEqual(hints_from_boxes(im["boxes"])["fields"]["flavour"]["value"], "Rose")

    def test_multiline_combines_only_aligned_text_from_the_same_image(self):
        boxes = [box("Northstar", 5, 24), box("WHOLE", 43, 42, width=115),
                 box("WHEAT", 42, 42, left=154, width=130), box("BISCUITS", 94, 55),
                 box("Vanilla Flavour", 166, 23), box("OIL", 48, 40, left=630),
                 box("MRP 20", 200), box("Mango Flavour", 20, photo="other")]
        for order in (boxes, list(reversed(boxes))):
            fields = extract_fields(order)
            self.assertEqual(values(fields), ("Northstar", "WHOLE WHEAT BISCUITS", "Vanilla"))
            self.assertEqual(fields["product_name"]["bbox"], [30, 42, 284, 149])
            self.assertEqual(fields["product_name"]["source_text"], "WHOLE WHEAT BISCUITS")
            self.assertTrue(all(fields[k]["image_id"] == "front" for k in ("brand", "product_name", "flavour")))

    def test_stacked_modifiers_above_and_below_the_largest_line(self):
        for words in (["Pure", "Cold Pressed", "Sunflower", "Oil"],
                      ["Fresh", "Tomato", "Ketchup"], ["Crispy", "Potato", "Chips"]):
            boxes = [box(text, i*48, 48 if i == 1 else 36) for i, text in enumerate(words)]
            self.assertEqual(extract_fields(boxes)["product_name"]["value"], " ".join(words))

    def test_explicit_label_and_value_can_span_rows(self):
        self.assertEqual(values(panel("Brand:", "Rain Hill", "Product Name: Whole Wheat",
                                      "Biscuits", "Flavor:", "Maple")["fields"]),
                         ("Rain Hill", "Whole Wheat Biscuits", "Maple"))

    def test_single_line_identity_and_integral_descriptors(self):
        for text, expected in [
            ("Brand: North Product: Tea Flavor: Ginger", ("North", "Tea", "Ginger")),
            ("North™ Potato Chips - Tangy Tomato", ("North", "Potato Chips", "Tangy Tomato")),
            ("Chocolate Milk", (None, "Chocolate Milk", None)),
            ("Product: Oat Cookies - Vanilla Flavour", (None, "Oat Cookies", "Vanilla")),
            ("शक्ति®", ("शक्ति", None, None)),
        ]:
            self.assertEqual(values(panel(text)["fields"]), expected, text)

    def test_no_numeric_promotional_or_manufacturer_fallback(self):
        for lines in [("Manufactured by: Alpine Foods", "Net Wt 120 g", "MRP 20"),
                      ("20% FREE", "Made in India", "BEST BEFORE 10/25"),
                      ("Ingredients: water", "Milk powder", "Salt"),
                      ("Nutrition Facts", "Energy 50 kcal", "Total fat 4g")]:
            self.assertEqual(values(panel(*lines)["fields"]), (None, None, None))
        self.assertEqual(values(panel("Brand: Acme", "Mint Flavour")["fields"]), ("Acme", None, "Mint"))
        self.assertEqual(values(extract_fields([box("Brand: Ghost", 5, confidence=.3)])), (None, None, None))

    def test_compact_descriptors_preserve_printed_evidence_and_brand(self):
        fields = panel("BRAND:NORTHSTAR", "WHOLEWHEAT", "BISCUITS", "FLAVOUR:MANGO")["fields"]
        self.assertEqual(values(fields), ("NORTHSTAR", "WHOLE WHEAT BISCUITS", "MANGO"))
        self.assertEqual(fields["product_name"]["source_text"], "WHOLEWHEAT BISCUITS")
        self.assertEqual(panel("Buttermilk")["fields"]["product_name"]["value"], "Buttermilk")
        self.assertEqual(panel("Energy", "Drink")["fields"]["product_name"]["value"], "Energy Drink")

    def test_cannot_join_distant_or_disjoint_lines(self):
        for other in (box("Cookies", 800), box("Cookies", 48, left=900),
                      box("Cookies", 48, photo="other"), box("Cookies", 48, confidence=.2)):
            fields = extract_fields([box("Oat", 10), other])
            self.assertNotEqual(fields["product_name"]["value"], "Oat Cookies")

    def test_multi_photo_selection_and_no_extra_screening_rules(self):
        front = panel("Brand: Rain", "Oat Cookies", "Lemon Flavour")
        back = panel("Brand: Other", "Product: Salt", "Flavor: Chilli", name="back", view="back")
        for pair in ([front, back], [back, front]):
            report = evaluate(pair, RULES)
            self.assertEqual(values(report["fields"]), ("Rain", "Oat Cookies", "Lemon"))
            self.assertFalse({"brand", "flavour"} & {c["id"] for c in report["checks"]})
        for key in ("brand", "flavour"):
            with self.assertRaises(ValueError):
                correct_declaration({"compliance": report}, RULES, key, "Edited", "tester", "now")
        plain = panel("Rice Crackers")
        self.assertEqual(values(evaluate([back, plain], RULES)["fields"]), (None, "Rice Crackers", None))

    def test_retakes_preserve_prior_readings_and_officer_corrections(self):
        old = panel("Brand: Rain", "Product: Soap", "Flavor: Mint")
        new = panel("Brand: Wave", "Product: Hand Wash", name="new")
        report = evaluate([old], RULES)
        before = deepcopy(report)
        replaced = reassess(report, [old], [new], RULES, "product_name")
        self.assertEqual(values(replaced["fields"]), ("Wave", "Hand Wash", None))
        self.assertEqual(report, before)
        corrected, _ = correct_declaration({"compliance": report}, RULES, "product_name",
                                           "Mint Soap", "tester", "now")
        current = reassess(corrected, [old], [new], RULES, "product_name")
        self.assertEqual(values(current["fields"]), ("Rain", "Mint Soap", "Mint"))

    def test_legacy_recapture_and_summary(self):
        old = panel("MRP 20")
        report = evaluate([old], RULES)
        for key in ("brand", "flavour"):
            del report["fields"][key]
        self.assertNotIn("brand", identity_summary(report["fields"]))
        new = panel("Brand: Dawn", "Product: Shampoo", name="extra")
        fresh = reassess(report, [old], [new], RULES, "product_name")
        self.assertEqual(values(fresh["fields"]), ("Dawn", "Shampoo", None))

    def test_catalogue_title_and_brand_remain_advisory(self):
        fields = panel("Brand: North", "Product: Wafers", "Flavour: Mint")["fields"]
        before = deepcopy(fields)
        product = {"brands": "North, South", "product_name": "North Mint Wafers"}
        comparison = compare_fields(fields, product)
        self.assertEqual(comparison["brand"]["status"], "match")
        self.assertEqual(comparison["product_name"]["status"], "match")
        other = compare_fields(fields, {"brands": "South", "product_name": "North Lemon Wafers"})
        self.assertEqual(other["brand"]["status"], "different")
        self.assertEqual(other["product_name"]["status"], "different")
        self.assertEqual(fields, before)
        fields["flavour"]["image_id"] = "foreign"
        self.assertEqual(compare_fields(fields, product)["product_name"]["status"], "different")
        fields["brand"]["confidence"] = .2
        self.assertEqual(compare_fields(fields, product)["brand"]["status"], "uncertain")

    def test_old_catalogue_snapshot_reuses_fresh_photo_without_mutation(self):
        snapshot = {"catalogue": {"product": {"brands": "North", "product_name": "North Mint Tea"},
                                   "comparisons": {"product_name": {"status": "missing"}}}}
        original = deepcopy(snapshot)
        current = compare_recapture(snapshot, [panel("Brand: North", "Product: Tea", "Mint Flavour")])
        self.assertEqual(current["product_name"]["status"], "match")
        self.assertEqual(current["brand"]["status"], "match")
        self.assertEqual(original, snapshot)
        self.assertEqual(compare_recapture(snapshot, [{"fields": {}}]), original["catalogue"]["comparisons"])
