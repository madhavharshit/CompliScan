import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

for _line in (ROOT / ".env").read_text().splitlines() if (ROOT / ".env").exists() else []:
    if _line and not _line.lstrip().startswith("#") and "=" in _line:
        _key, _value = _line.split("=", 1)
        _value = _value.strip().strip('"').strip("'")
        os.environ.setdefault(_key.strip(), _value)

CLOUD_APP = os.getenv("COMPLISCAN_CLOUD_APP") == "1"
MONGODB_URI = os.environ.get("MONGODB_URI", "" if CLOUD_APP else "mongodb://localhost:27017")
MONGODB_DB_NAME = os.environ.get("MONGODB_DB_NAME", "compliscan")
CLOUDINARY_URL = "" if CLOUD_APP else os.environ.get("CLOUDINARY_URL", "").strip().strip('"').strip("'")
CLOUDINARY_FOLDER = os.environ.get("CLOUDINARY_FOLDER", "compliscan")
RULES_PATH = ROOT / "rules" / "screening_rules.json"
UPLOAD_DIR = ROOT / "data" / "uploads"
RUN_DIR = ROOT / "data" / "runs"
STATIC_DIR = ROOT / "static"
OFF_MODE = os.environ.get("OPEN_FOOD_FACTS_MODE", "production").strip().lower()
OFF_CACHE = ROOT / "data" / ("off-staging.sqlite" if OFF_MODE == "staging" else "off.sqlite")
SMALL_PRINT_ENABLED = os.environ.get("COMPLISCAN_SMALL_PRINT", "").strip() == "1"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
RUN_DIR.mkdir(parents=True, exist_ok=True)
