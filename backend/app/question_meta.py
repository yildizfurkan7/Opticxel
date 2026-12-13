"""Question metadata, read from the generated coordinate files.

The single source of truth is `backend/templates/survey_definition.json`.
`scripts/build_survey_form.py` turns it into `coords_page*.json`, which hold
every question's code, page, option count, category, text and bubble positions.
"""
import json
from functools import lru_cache
from typing import Any, Dict, List, Tuple

from .config import COORDS_PAGE1_PATH, COORDS_PAGE2_PATH

_META_KEYS = (
    "question_index", "page_no", "question_code", "excel_col",
    "excel_col_letter", "num_options", "category", "question_text",
)


@lru_cache(maxsize=1)
def _load() -> Tuple[Dict[str, Any], ...]:
    questions: List[Dict[str, Any]] = []
    for path in (COORDS_PAGE1_PATH, COORDS_PAGE2_PATH):
        if not path.exists():
            raise FileNotFoundError(
                f"{path.name} not found. Run: python scripts/build_survey_form.py"
            )
        data = json.loads(path.read_text(encoding="utf-8"))
        questions += [{k: q[k] for k in _META_KEYS} for q in data["questions"]]
    questions.sort(key=lambda q: q["question_index"])
    return tuple(questions)


def load_question_metadata() -> List[Dict[str, Any]]:
    """All questions in Excel column order (without bubble coordinates)."""
    return [dict(q) for q in _load()]


# (question_code, page_no, num_options) for every question, in column order
QUESTION_STRUCTURE: List[Tuple[str, int, int]] = [
    (q["question_code"], q["page_no"], q["num_options"]) for q in _load()
]
