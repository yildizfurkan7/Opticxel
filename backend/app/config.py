"""Central configuration for the Opticxel backend.

All values can be overridden with environment variables or a `.env` file in the
project root (see `.env.example`).
"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # backend/
PROJECT_ROOT = BASE_DIR.parent

try:
    from dotenv import load_dotenv

    load_dotenv(PROJECT_ROOT / ".env")
except ImportError:  # python-dotenv is optional
    pass


def _env_path(name: str, default: Path) -> Path:
    value = os.environ.get(name, "").strip()
    if not value:
        return default
    path = Path(value).expanduser()
    return path if path.is_absolute() else (PROJECT_ROOT / path)


APP_NAME = "Opticxel"
APP_VERSION = "1.0.0"

# Static assets shipped with the repository
TEMPLATES_DIR = BASE_DIR / "templates"
SAMPLES_DIR = BASE_DIR / "samples"
TEMPLATE_EXCEL_PATH = _env_path(
    "OPTICXEL_TEMPLATE_EXCEL", TEMPLATES_DIR / "survey_template.xlsx"
)

# Runtime data (generated, git-ignored)
DATA_DIR = _env_path("OPTICXEL_DATA_DIR", PROJECT_ROOT / "data")
GROUPS_EXCEL_DIR = DATA_DIR / "groups"
CACHE_DIR = DATA_DIR / "cache"
EXCEL_PATH = _env_path("OPTICXEL_MASTER_EXCEL", DATA_DIR / "survey_master.xlsx")
SQLITE_DB_PATH = _env_path("OPTICXEL_DB_PATH", DATA_DIR / "opticxel.db")

for _d in (DATA_DIR, GROUPS_EXCEL_DIR, CACHE_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# API settings
CORS_ORIGINS = [
    o.strip() for o in os.environ.get("OPTICXEL_CORS_ORIGINS", "*").split(",") if o.strip()
] or ["*"]
MAX_UPLOAD_MB = float(os.environ.get("OPTICXEL_MAX_UPLOAD_MB", "15"))
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp", "application/octet-stream"}

# Survey layout
SHEET_NAME = "Form Yanıtları 1"
TOTAL_QUESTIONS = 85  # Page 1: 41 questions (B..AP) | Page 2: 44 questions (AQ..CH)
SURVEY_DEFINITION_PATH = TEMPLATES_DIR / "survey_definition.json"

BLANK_PAGE1_PATH = TEMPLATES_DIR / "blank_page1.jpg"
BLANK_PAGE2_PATH = TEMPLATES_DIR / "blank_page2.jpg"
COORDS_PAGE1_PATH = TEMPLATES_DIR / "coords_page1.json"
COORDS_PAGE2_PATH = TEMPLATES_DIR / "coords_page2.json"
