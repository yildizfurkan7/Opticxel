#!/usr/bin/env bash
# Opticxel - FastAPI backend (macOS / Linux)
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -x ".venv/bin/python" ]; then
  echo "[info] Creating virtual environment..."
  python3 -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r backend/requirements.txt
fi
echo "Swagger UI: http://localhost:8000/docs"
exec .venv/bin/python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
