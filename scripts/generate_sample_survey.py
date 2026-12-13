"""Generate synthetic filled survey photos for demos and tests.

The blank page templates are marked with randomly chosen answers (fixed seed),
then given a slight perspective tilt, uneven lighting and sensor noise so they
look like phone photos. No real respondent's data is involved.

Usage:
    python scripts/generate_sample_survey.py [--seed 42]

Outputs:
    backend/samples/filled_page1.jpg, filled_page2.jpg
    backend/samples/answer_key.json   (expected answers; null = intentional double mark)
"""
import argparse
import json
import random
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "backend" / "templates"
SAMPLES = ROOT / "backend" / "samples"

# One intentional double mark per page, so the review screen has something to show
DOUBLE_MARK_QUESTIONS = {1: "5", 2: "19.4"}


def draw_mark(img: np.ndarray, x: float, y: float, r: float, rng: random.Random) -> None:
    """Draw a pen-like filled bubble with slight jitter."""
    cx = int(round(x + rng.uniform(-1.2, 1.2)))
    cy = int(round(y + rng.uniform(-1.2, 1.2)))
    ax = max(4, int(round(r * rng.uniform(0.85, 1.0))))
    ay = max(4, int(round(r * rng.uniform(0.8, 0.95))))
    shade = rng.randint(20, 55)
    color = (shade + 25, shade + 5, shade)  # dark blue-black ink (BGR)
    cv2.ellipse(img, (cx, cy), (ax, ay), rng.uniform(-20, 20), 0, 360, color, -1, cv2.LINE_AA)


def photo_effects(img: np.ndarray, rng: random.Random) -> np.ndarray:
    h, w = img.shape[:2]
    # small perspective tilt
    d = lambda: rng.uniform(-14, 14)
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst = np.float32([[d(), d()], [w + d(), d()], [w + d(), h + d()], [d(), h + d()]])
    m = cv2.getPerspectiveTransform(src, dst)
    img = cv2.warpPerspective(img, m, (w, h), borderMode=cv2.BORDER_REPLICATE)
    # uneven lighting
    gx = np.linspace(rng.uniform(0.85, 0.95), rng.uniform(1.0, 1.08), w, dtype=np.float32)
    gy = np.linspace(rng.uniform(0.95, 1.05), rng.uniform(0.85, 0.95), h, dtype=np.float32)
    light = np.outer(gy, gx)[..., None]
    img = np.clip(img.astype(np.float32) * light, 0, 255)
    # sensor noise + slight blur
    img = img + np.random.default_rng(rng.randint(0, 10**6)).normal(0, 3.0, img.shape)
    img = cv2.GaussianBlur(np.clip(img, 0, 255).astype(np.uint8), (3, 3), 0.6)
    return img


def generate(seed: int) -> None:
    rng = random.Random(seed)
    key = {}
    for page in (1, 2):
        coords = json.loads((TEMPLATES / f"coords_page{page}.json").read_text(encoding="utf-8"))
        img = cv2.imread(str(TEMPLATES / f"blank_page{page}.jpg"))
        for q in coords["questions"]:
            bubbles = q["bubbles"]
            choice = rng.randint(1, len(bubbles))
            picks = [choice]
            if q["question_code"] == DOUBLE_MARK_QUESTIONS.get(page):
                picks.append(choice % len(bubbles) + 1)
                key[str(q["question_index"])] = None
            else:
                key[str(q["question_index"])] = choice
            for b in bubbles:
                if b["option"] in picks:
                    draw_mark(img, b["x"], b["y"], b["r"], rng)
        out = photo_effects(img, rng)
        cv2.imwrite(str(SAMPLES / f"filled_page{page}.jpg"), out, [cv2.IMWRITE_JPEG_QUALITY, 88])
    (SAMPLES / "answer_key.json").write_text(json.dumps(key, indent=1), encoding="utf-8")
    print(f"Synthetic samples written to {SAMPLES}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", type=int, default=42)
    generate(parser.parse_args().seed)
