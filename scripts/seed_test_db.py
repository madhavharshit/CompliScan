"""Seed a local fixture database for CompliScan product testing.

Generates N scans (default 220) over the last 30 days with:
- fictional Indian FMCG brands/products across Second-Schedule categories
- 16 cities with real lat/lng (+jitter) for map + heatmap testing
- 8 officers, mixed COMPLIANT / REVIEW / NON-COMPLIANT verdicts
- follow-ups in every state (open/assigned/in_progress/overdue/escalated/resolved)
- re-visit chains via parent_run_id, officer corrections, submitted/report flags
- synthetic label images uploaded once to Cloudinary and reused as evidence

Existing (non-seed) docs are never touched. Every seeded doc carries
``seeded: 1`` + ``seed_batch`` so it can be wiped:  python scripts/seed_test_db.py --wipe

Set MONGODB_DB_NAME to a dedicated local compliscan_test_<name> database first.
Usage:
    .venv/bin/python scripts/seed_test_db.py [--count 220] [--wipe] [--batch NAME]
"""
from __future__ import annotations

import argparse
import random
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import db  # noqa: E402

BATCH_DEFAULT = datetime.now(timezone.utc).strftime("seed-%Y%m%d-%H%M")

# ---------- catalog: (product, brand, category, pack sizes, mrp range) ----------
CATALOG = [
    ("SunLite Sunflower Oil 1L", "SuryaGold Oils", "edible-oil", ["1 L"], (110, 165)),
    ("Shudh Desi Ghee 500g", "Govinda Dairy", "dairy", ["500 g"], (320, 380)),
    ("DailyFresh Toned Milk 500ml", "Govinda Dairy", "dairy", ["500 ml"], (28, 34)),
    ("FarmLite Butter 100g", "Govinda Dairy", "dairy", ["100 g"], (55, 65)),
    ("Everest Masala Chai 250g", "HimalayaLeaf", "tea", ["250 g"], (140, 180)),
    ("MorningBrew Coffee 50g", "Malabar Roast", "coffee", ["50 g"], (90, 120)),
    ("Shakti Atta 5kg", "Annapurna Mills", "atta", ["5 kg"], (240, 290)),
    ("IndiaGate-Style Basmati 1kg", "Annapurna Mills", "rice", ["1 kg"], (130, 170)),
    ("Crystal Sugar 1kg", "Annapurna Mills", "sugar", ["1 kg"], (45, 55)),
    ("Tata-Style Salt 1kg", "Samudra Salts", "salt", ["1 kg"], (24, 30)),
    ("Cream & Onion Chips 150g", "M-Manna Snacks", "snacks", ["150 g"], (35, 45)),
    ("Glucose Biscuits 200g", "M-Manna Snacks", "biscuits", ["200 g"], (25, 35)),
    ("Instant Noodles 280g", "M-Manna Snacks", "noodles", ["280 g", "4 x 70 g"], (50, 60)),
    ("Herbal Bath Soap 125g", "Nilgiri Herbal", "soap", ["125 g"], (38, 48)),
    ("Laundry Bar 200g", "Nilgiri Herbal", "soap", ["200 g"], (22, 30)),
    ("Detergent Powder 1kg", "Ujjwal Clean", "detergent", ["1 kg"], (115, 135)),
    ("Mustard Oil 1L", "SuryaGold Oils", "edible-oil", ["1 L"], (190, 230)),
    ("Groundnut Oil 5L", "SuryaGold Oils", "edible-oil", ["5 L"], (750, 850)),
    ("Poha 500g", "Annapurna Mills", "cereals", ["500 g"], (35, 45)),
    ("Toor Dal 1kg", "Annapurna Mills", "pulses", ["1 kg"], (150, 180)),
    ("Mineral Water 1L", "HimalayaSprings", "water", ["1 L"], (20, 25)),
    ("Mango Drink 750ml", "FruitBowl", "beverage", ["750 ml"], (55, 70)),
    ("Face Wash 150ml", "Nilgiri Herbal", "cosmetics", ["150 ml"], (99, 149)),
    ("Coconut Oil 500ml", "KeralaFresh", "edible-oil", ["500 ml"], (210, 250)),
    ("Soya Chunks 200g", "ProteinPlus", "cereals", ["200 g"], (55, 70)),
]

BRAND_ADDR = {
    "SuryaGold Oils": "Plot 8, MIDC, Jalna-431203, Maharashtra",
    "Govinda Dairy": "Bhat-382428, Dist. Gandhinagar, Gujarat",
    "HimalayaLeaf": "14 Tea Estate Road, Munnar-685612, Kerala",
    "Malabar Roast": "22 Roast Works, Chikmagalur-577101, Karnataka",
    "Annapurna Mills": "123 Industrial Area, Bengaluru-560058, Karnataka",
    "Samudra Salts": "Plot 5, Salt Works, Tuticorin-628002, Tamil Nadu",
    "M-Manna Snacks": "Plot 8, IDA, Nacharam, Hyderabad-500076, Telangana",
    "Nilgiri Herbal": "7 Herbal Park, Coimbatore-641004, Tamil Nadu",
    "Ujjwal Clean": "19 Detergent Nagar, Kanpur-208022, UP",
    "HimalayaSprings": "3 Spring Road, Baddi-173205, HP",
    "FruitBowl": "44 Orchard Lane, Ratnagiri-415612, Maharashtra",
    "KeralaFresh": "9 Coconut Board Rd, Kochi-682016, Kerala",
    "ProteinPlus": "27 Food Park, Indore-452010, MP",
}

CITIES = [
    ("Delhi", 28.6139, 77.2090), ("Mumbai", 19.0760, 72.8777),
    ("Bengaluru", 12.9716, 77.5946), ("Chennai", 13.0827, 80.2707),
    ("Kolkata", 22.5726, 88.3639), ("Hyderabad", 17.3850, 78.4867),
    ("Ahmedabad", 23.0225, 72.5714), ("Pune", 18.5204, 73.8567),
    ("Jaipur", 26.9124, 75.7873), ("Lucknow", 26.8467, 80.9462),
    ("Patiala", 30.3398, 76.3869), ("Kochi", 9.9312, 76.2673),
    ("Bhopal", 23.2599, 77.4126), ("Patna", 25.5941, 85.1376),
    ("Guwahati", 26.1445, 91.7362), ("Chandigarh", 30.7333, 76.7794),
]
CITY_COORDS = {c: (la, ln) for c, la, ln in CITIES}

# One home city per officer (a real officer is posted to a single region).
# Scans, map pins and follow-ups all inherit this city, so the Team view
# clusters cleanly as location -> officers. Delhi & Mumbai run a 2-person
# team each; the rest are single-post.
OFFICERS = [
    ("OFF777", "Sawaransh", "Delhi"),
    ("OFF293", "Harshit", "Delhi"),
    ("OFF666", "Namrata", "Mumbai"),
    ("OFF1234", "R. Sharma", "Mumbai"),
    ("OFF222", "Yashit", "Bengaluru"),
    ("OFF3456", "Arjun Mehta", "Hyderabad"),
    ("OFF7890", "Kavya Iyer", "Chennai"),
    ("OFF1122", "Rohit Bansal", "Pune"),
    ("OFF999", "Test Officer", "Kolkata"),
]

CHECKS = [
    ("manufacturer", "Manufacturer / packer / importer declaration"),
    ("address", "Manufacturer / packer / importer address"),
    ("product_name", "Product / generic name"),
    ("net_quantity", "Net quantity"),
    ("mrp", "MRP"),
    ("date", "Month / year date declaration"),
    ("consumer_care", "Consumer-care contact details"),
    ("readability", "Overall declaration readability"),
]

REASONS = {
    "PASS": "Declaration extracted with sufficient OCR confidence for review.",
    "REVIEW": "Declaration was detected, but OCR confidence is low; officer verification recommended.",
    "FAIL": "Required declaration missing or unreadable in the provided images.",
}


def make_label_image(product: str, brand: str, qty: str, mrp: int, out: Path) -> None:
    from PIL import Image, ImageDraw

    rng = random.Random(hash(product) % 9999)
    bg = (rng.randint(225, 245), rng.randint(225, 240), rng.randint(200, 230))
    img = Image.new("RGB", (800, 1000), bg)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 800, 150], fill=(18, 60, 110))
    d.text((30, 30), brand.upper(), fill="white")
    d.text((30, 70), "PACKAGED COMMODITY • FOR RETAIL SALE", fill=(200, 220, 240))
    d.text((30, 200), product, fill=(20, 20, 20))
    d.text((30, 260), f"Net Qty: {qty}", fill=(20, 20, 20))
    d.text((30, 310), f"MRP Rs. {mrp}/- (incl. of all taxes)", fill=(20, 20, 20))
    d.text((30, 380), f"Mfd by {brand}, {BRAND_ADDR.get(brand, 'India')}", fill=(40, 40, 40))
    d.text((30, 470), "MFD: 03/2026  •  BEST BEFORE 9 MONTHS", fill=(40, 40, 40))
    d.text((30, 530), "Consumer care: 1800-123-456, care@example.in", fill=(40, 40, 40))
    d.text((30, 600), "FSSAI Lic.No. 10012043001234", fill=(40, 40, 40))
    d.rectangle([30, 700, 770, 950], outline=(120, 120, 120))
    d.text((40, 710), "NUTRITIONAL INFORMATION (per 100g): Energy, Protein,", fill=(60, 60, 60))
    d.text((40, 740), "Carbohydrate, Sugars, Fat — see side panel.", fill=(60, 60, 60))
    img.save(out)


def upload_seed_images(tmp: Path) -> dict:
    """Generate one label per product, upload to Cloudinary, return {product: url}."""
    from app import storage as cloud_store

    if not cloud_store.is_cloudinary_enabled():
        raise SystemExit("CLOUDINARY_URL not configured — aborting (use --no-upload to skip).")
    import cloudinary.uploader

    urls = {}
    for i, (product, brand, _cat, qtys, (lo, hi)) in enumerate(CATALOG):
        p = tmp / f"seed-{i}.png"
        make_label_image(product, brand, qtys[0], (lo + hi) // 2, p)
        res = cloudinary.uploader.upload(
            str(p), public_id=f"compliscan/seed/{p.stem}",
            folder="compliscan/seed", overwrite=True, resource_type="image", type="upload")
        urls[product] = res["secure_url"]
        print(f"  uploaded {i + 1}/{len(CATALOG)} {product}")
    return urls


def build_fields(product, brand, qty, mrp, verdict, rng):
    addr = BRAND_ADDR.get(brand, "India")
    mfd = f"{rng.randint(1,12):02d}/20{rng.randint(24,26)}"
    care = f"1800-{rng.randint(100,999)}-{rng.randint(100,999)}, care@{brand.split()[0].lower()}.in"
    vals = {
        "manufacturer": f"Mfd by {brand}, {addr}",
        "address": addr,
        "product_name": product,
        "net_quantity": qty,
        "mrp": str(mrp),
        "date": mfd,
        "consumer_care": care,
        "readability": rng.randint(58, 94),
    }
    fields = {}
    for cid, _label in CHECKS:
        conf = round(rng.uniform(0.62, 0.97), 3)
        detected = True
        if verdict == "REVIEW" and cid in rng.sample([c[0] for c in CHECKS[:-1]], k=rng.randint(1, 2)):
            conf = round(rng.uniform(0.30, 0.54), 3)
        if verdict == "NON-COMPLIANT" and cid in rng.sample([c[0] for c in CHECKS[:-1]], k=rng.randint(1, 2)):
            detected = rng.random() < 0.6
            conf = 0.0 if not detected else round(rng.uniform(0.2, 0.5), 3)
        fields[cid] = {
            "value": vals[cid] if detected else None,
            "detected": detected,
            "confidence": conf,
            "ocr_confidence": conf,
            "semantic_confidence": min(0.99, conf + 0.03),
            "coverage": round(rng.uniform(0.7, 0.99), 3),
            "bbox": [rng.randint(20, 400), rng.randint(100, 800), rng.randint(450, 750), rng.randint(820, 960)],
            "image_id": "image_1",
            "source_text": str(vals[cid])[:60] if detected else "",
            "officer_verified": False,
        }
    return fields


def build_checks(fields, verdict, has_conflict, rng):
    checks = []
    for cid, label in CHECKS:
        f = fields[cid]
        if cid == "readability":
            status = "PASS" if f["value"] >= 65 else "REVIEW"
        elif not f["detected"]:
            status = "FAIL"
        elif f["confidence"] < 0.55:
            status = "REVIEW"
        else:
            status = "PASS"
        checks.append({"id": cid, "label": label, "status": status,
                       "reason": REASONS[status], "field": dict(f)})
    conflicts = []
    if has_conflict:
        mrp = int(fields["mrp"]["value"] or 0)
        conflicts.append({"type": "MRP_CONFLICT", "values": sorted({mrp, mrp + rng.choice([5, 10])}),
                          "severity": "HIGH",
                          "message": "Different MRP values were extracted across provided package images. Officer verification required."})
    return checks, conflicts


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=220)
    ap.add_argument("--wipe", action="store_true")
    ap.add_argument("--batch", default=BATCH_DEFAULT)
    ap.add_argument("--no-upload", action="store_true")
    args = ap.parse_args()

    # Refuse remote destinations before any initialization, insert or deletion.
    if (db.CLOUD_APP or db.MONGODB_URI not in {"mongodb://127.0.0.1:27017", "mongodb://localhost:27017"}
            or not db.MONGODB_DB_NAME.startswith("compliscan_test_")):
        ap.error("Use a dedicated local database named compliscan_test_<name> on port 27017.")
    db.init_db()
    col = db._scans()

    if args.wipe:
        res = col.delete_many({"seeded": 1})
        print(f"Removed {res.deleted_count} fixture scans.")
        return

    rng = random.Random(42)
    # Register officers with a single home city each.
    for oid, name, ocity in OFFICERS:
        db.add_officer(oid, name, dept=ocity, city=ocity)

    if args.no_upload:
        raise SystemExit("re-run without --no-upload so Cloudinary is exercised.")
    with tempfile.TemporaryDirectory() as td:
        urls = upload_seed_images(Path(td))

    now = datetime.now(timezone.utc)
    target = args.count
    n_kids = 12
    n_base = target - n_kids
    made = []

    for i in range(n_base):
        product, brand, _cat, qtys, (lo, hi) = rng.choice(CATALOG)
        qty = rng.choice(qtys)
        mrp = rng.randint(lo, hi)
        r = rng.random()
        verdict = "COMPLIANT" if r < 0.55 else ("REVIEW" if r < 0.80 else "NON-COMPLIANT")
        has_conflict = verdict == "NON-COMPLIANT" and rng.random() < 0.35
        fields = build_fields(product, brand, qty, mrp, verdict, rng)
        checks, conflicts = build_checks(fields, verdict, has_conflict, rng)
        failed = sum(1 for c in checks if c["status"] == "FAIL") + len(conflicts)
        review = sum(1 for c in checks if c["status"] == "REVIEW")
        passed = sum(1 for c in checks if c["status"] == "PASS")
        overall = "NON-COMPLIANT" if failed else ("REVIEW" if review else "COMPLIANT")

        day_off = int(30 * (rng.random() ** 1.6))
        dt = now - timedelta(days=day_off, hours=rng.randint(0, 23), minutes=rng.randint(0, 59))
        # Officer first → city follows the officer's single posting.
        oid, oname, city = rng.choice(OFFICERS)
        clat, clng = CITY_COORDS[city]
        use_gps = rng.random() < 0.72
        lat, lng = clat, clng
        run_id = secrets.token_hex(6)
        while db.scan_exists(run_id):
            run_id = secrets.token_hex(6)

        fu = db.auto_followup_for_scan(overall, failed=failed, review=review, has_conflict=has_conflict)
        if fu["status"] != "NONE" and rng.random() < 0.75:
            # advance some follow-ups through the pipeline
            stage = rng.random()
            aoid, aname, acity = rng.choice(OFFICERS)  # usually the reporting officer's own city
            due = (dt + timedelta(days=7)).isoformat()
            fu["due_date"] = due if rng.random() < 0.8 else (dt - timedelta(days=2)).isoformat()
            fu["assignee_officer_id"] = aoid
            fu["assignee_name"] = aname
            if stage < 0.3:
                fu["status"] = "ASSIGNED"
            elif stage < 0.55:
                fu["status"] = "IN_PROGRESS"
            elif stage < 0.7 and overall == "COMPLIANT":
                fu["status"] = "RESOLVED"
                fu["resolved_at"] = (dt + timedelta(days=2)).isoformat()
            fu["history"].append({"at": dt.isoformat(), "by": "SUP001", "action": "assign",
                                  "note": f"Assigned to {aname}"})

        n_img = rng.choice([1, 1, 2, 2, 3])
        imgs = [{"filename": f"{product[:12]}-{k + 1}.png", "backend": "finetuneocr",
                 "quality": {"sharpness_score": rng.randint(55, 95), "contrast_score": rng.randint(55, 95),
                             "glare_score": rng.randint(60, 98), "decision": "GOOD_TO_ANALYZE",
                             "readability": {"blurry": False, "tiny_text": False}},
                 "annotated_url": urls[product], "original_url": urls[product],
                 "fields": {k: v for k, v in fields.items() if not k.startswith("_")}}
                for k in range(n_img)]

        old = day_off > 3
        doc = {
            "_id": run_id, "run_id": run_id, "inspection_id": f"LM-TEST-{run_id.upper()}",
            "officer_id": oid, "officer_name": oname, "date": dt.isoformat(),
            "product": product, "brand": brand, "city": city,
            "lat": round(lat + rng.uniform(-0.15, 0.15), 4) if use_gps else None,
            "lng": round(lng + rng.uniform(-0.15, 0.15), 4) if use_gps else None,
            "status": overall, "passed": passed, "failed": failed, "review": review,
            "image_count": n_img, "parent_run_id": None, "follow_up": fu,
            "report_generated": 1 if (old and rng.random() < 0.85) else 0,
            "submitted": 1 if (old and rng.random() < 0.8) else 0,
            "has_result": 1, "seeded": 1, "seed_batch": args.batch,
            "result": {"inspection_id": f"LM-TEST-{run_id.upper()}",
                       "disclaimer": "AI-assisted assessment — officer verification required before enforcement action.",
                       "warnings": [], "compliance": {"overall_status": overall,
                                                     "summary": {"passed": passed, "failed": failed, "review": review},
                                                     "checks": checks, "conflicts": conflicts, "fields": fields},
                       "images": imgs},
        }
        # officer corrections on ~8% of scans
        if rng.random() < 0.08:
            for cid in rng.sample(["mrp", "net_quantity", "address"], k=rng.randint(1, 2)):
                f = doc["result"]["compliance"]["fields"][cid]
                if f["detected"]:
                    f["ai_value"] = f["value"]
                    f["officer_value"] = str(mrp + 5) if cid == "mrp" else (f["value"] + " (verified)")
                    f["officer_verified"] = True
                    f["officer_id"] = oid
                    f["verified_at"] = (dt + timedelta(hours=2)).isoformat()
        col.insert_one(doc)
        made.append(doc)

    # re-visit children for 12 older open cases
    candidates = [d for d in made if d["follow_up"]["status"] in ("OPEN", "ASSIGNED", "IN_PROGRESS")
                  and (now - datetime.fromisoformat(d["date"])).days > 5]
    for parent in rng.sample(candidates, k=min(n_kids, len(candidates))):
        run_id = secrets.token_hex(6)
        dt = datetime.fromisoformat(parent["date"]) + timedelta(days=rng.randint(2, 6))
        product = parent["product"]
        fu = db.default_followup()
        doc = dict(parent)
        doc.update({"_id": run_id, "run_id": run_id, "inspection_id": f"LM-TEST-{run_id.upper()}",
                    "date": dt.isoformat(), "status": rng.choice(["COMPLIANT", "COMPLIANT", "REVIEW"]),
                    "parent_run_id": parent["run_id"], "follow_up": fu,
                    "report_generated": 0, "submitted": 0, "seeded": 1, "seed_batch": args.batch})
        doc["result"] = dict(parent["result"])
        col.insert_one(doc)
        made.append(doc)
        db.mark_parent_in_progress(parent["run_id"], run_id, parent["officer_id"])

    print(f"seeded {len(made)} scans in batch {args.batch} (kept existing docs)")


if __name__ == "__main__":
    main()
