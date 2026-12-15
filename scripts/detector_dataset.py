"""Build the Phase 5.6 detection corpus without touching scan evidence."""
import argparse
from collections import Counter
import hashlib
from io import BytesIO
import json
from pathlib import Path
import random
import re
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
LABELS = ROOT / "benchmarks/india"
MANIFEST = LABELS / "detector.json"
DATA = ROOT / "data/phase5/detector"
CLASSES = ("mrp", "net_quantity", "date", "product_name", "manufacturer")
SPLITS = ("train", "val", "test")
SEED = 56


def validate(rows):
    if not rows:
        raise ValueError("Empty annotation manifest")
    reserved = json.loads((LABELS / "holdout.json").read_text())
    pilot = json.loads((LABELS / "pilot.json").read_text())
    seen = {(k, r[k]): "reserved" for r in reserved for k in ("product", "group", "sha256")}
    seen.update({(k, r[k]): "train" for r in pilot for k in ("product", "group", "sha256")})
    photos, hashes = set(), set()
    for row in rows:
        split = row["split"]
        key = row["product"], row["photo"]
        if (split not in SPLITS or not re.fullmatch(r"[0-9]{13}", key[0])
                or not re.fullmatch(r"[0-9]+", key[1]) or not row["credit"]
                or not re.fullmatch(r"[a-z0-9-]+", row["group"])
                or not re.fullmatch(r"[a-f0-9]{64}", row["sha256"])):
            raise ValueError(f"Invalid source or split for {key}")
        if key in photos or row["sha256"] in hashes:
            raise ValueError(f"Duplicate photo {key}")
        photos.add(key)
        hashes.add(row["sha256"])
        for field in ("product", "group", "sha256"):
            if seen.setdefault((field, row[field]), split) != split:
                raise ValueError(f"Split leakage for {field} on {key}")
        for name, (x, y, r, b) in row["regions"].items():
            if name not in CLASSES or not (0 <= x < r <= 1 and 0 <= y < b <= 1):
                raise ValueError(f"Invalid {name} box on {key}")


def _verified_bytes(row, fetch):
    code, photo = row["product"], row["photo"]
    path = DATA / "images" / f"{code}-{photo}.jpg"
    if path.exists():
        content = path.read_bytes()
    else:
        if not fetch:
            raise FileNotFoundError(f"{path} missing. Use --fetch to download.")
        url = f"https://images.openfoodfacts.org/images/products/{code[:3]}/{code[3:6]}/{code[6:9]}/{code[9:]}/{photo}.jpg"
        req = Request(url, headers={"User-Agent": "CompliScan/0.4 (github.com/sawaransh/CompliScan)"})
        with urlopen(req, timeout=30) as response:
            content = response.read(10 * 1024 * 1024 + 1)
    if hashlib.sha256(content).hexdigest() != row["sha256"]:
        raise ValueError(f"Source changed for {path.name}. Review before relabeling.")
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as stream:
            stream.write(content)
    return content


def source(row, fetch=False):
    with Image.open(BytesIO(_verified_bytes(row, fetch))) as image:
        return ImageOps.exif_transpose(image).convert("RGB")


def synthetic(rng, fonts):
    """Render invented packages with exact boxes. No benchmark names or values."""
    w, h = rng.randint(540, 820), rng.randint(630, 980)
    image = Image.new("RGB", (w, h), rng.choice(["#eee8d5", "#8b1932", "#094271", "#2c6940", "#fff"]))
    ink = "#202020" if image.getpixel((0, 0))[0] > 190 else "#fdfaf0"
    draw = ImageDraw.Draw(image)
    name = rng.choice(["Pear Juice", "Rice Cakes", "Lemon Soap", "Fresh Wash", "Mint Tea", "Oat Flakes"])
    title = rng.choice(["Zenu", "Munari", "Ralo", "Vello"]) + " " + name
    lines = [
        ("mrp", rng.choice(["MRP Rs. ", "M.R.P. ", "MRP INR "]) + f"{rng.randint(5, 500)}.00"),
        ("date", rng.choice(["MFD ", "PKD ", "Packed on "]) + f"{rng.randint(1,12):02}/2025"),
        ("net_quantity", rng.choice(["Net Wt. ", "NET QUANTITY ", "Net Qty "])
         + str(rng.randint(1, 20)*25) + rng.choice([" ml", " g"])),
        ("manufacturer", rng.choice(["Manufactured by ", "Mfg. by "]) + rng.choice(["Zenu Ltd", "Munari Foods"])),
        (None, "Batch No. IN" + str(rng.randrange(100000))),
        (None, rng.choice(["Customer Care 1800 000 000", "Protein 5 g per serving", "Best before 06/2027"])),
    ]
    rng.shuffle(lines)
    lines = [line for line in lines if rng.random() < .84]
    if rng.random() < .65:
        lines.insert(0, ("product_name", title))
    step = h // (len(lines) + 1)
    regions = {}
    for i, (key, text) in enumerate(lines, 1):
        size = rng.randint(42, 70) if key == "product_name" else rng.randint(20, 41)
        filename = rng.choice(fonts)
        if rng.random() < .4:
            text = text.upper()
        while True:
            font = ImageFont.truetype(filename, size) if filename else ImageFont.load_default(size=size)
            x, y, right, bottom = draw.textbbox((0, 0), text, font=font)
            if right-x < .9*w and bottom-y < .8*step:
                break
            size -= 2
        left = rng.randint(18, w-(right-x)-18)
        top = step*i - (bottom-y)//2 + rng.randint(-6, 6)
        draw.text((left-x, top-y), text, font=font, fill=ink)
        if key:
            regions[key] = [left/w, top/h, (left+right-x)/w, (top+bottom-y)/h]
    return image, regions


def write_sample(out, split, stem, image, regions, classes=CLASSES):
    image.thumbnail((1280, 1280))
    image.save(out / "images" / split / f"{stem}.jpg", quality=94)
    lines = []
    for key, (x, y, r, b) in regions.items():
        lines.append(f"{classes.index(key)} {(x+r)/2:.7f} {(y+b)/2:.7f} {r-x:.7f} {b-y:.7f}\n")
    (out / "labels" / split / f"{stem}.txt").write_text("".join(lines))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--out", type=Path, default=DATA / "corpus")
    parser.add_argument("--font", action="append")
    parser.add_argument("--synthetic", type=int, default=96)
    args = parser.parse_args()
    rows = json.loads(MANIFEST.read_text())
    validate(rows)
    if args.out.exists():
        raise FileExistsError("Choose a fresh output directory")
    # Finish downloads before creating the export so interrupted fetches can resume.
    for row in rows:
        _verified_bytes(row, args.fetch)
    for split in SPLITS:
        subset = [r for r in rows if r["split"] == split]
        print(split, len(subset), "real photos", len({r["product"] for r in subset}), "products",
              Counter(key for r in subset for key in r["regions"]))
    for split in SPLITS:
        for folder in ("labels", "images"):
            (args.out / folder / split).mkdir(parents=True)
    for row in rows:
        with source(row) as image:
            write_sample(args.out, row["split"], f"{row['product']}-{row['photo']}", image, row["regions"])
    rng = random.Random(SEED)
    for i in range(args.synthetic):
        image, regions = synthetic(rng, args.font or [None])
        write_sample(args.out, "train", f"synthetic-{i}", image, regions)
    config = dict(path=str(args.out.resolve()), names=list(CLASSES), **{s: f"images/{s}" for s in SPLITS})
    (args.out / "data.yaml").write_text(json.dumps(config, indent=2))


if __name__ == "__main__":
    main()
