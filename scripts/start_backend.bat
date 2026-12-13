@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ========================================================
echo   Opticxel - FastAPI backend
echo   Swagger UI: http://localhost:8000/docs
echo ========================================================
if not exist ".venv\Scripts\python.exe" (
    echo [Bilgi] Sanal ortam bulunamadi, olusturuluyor...
    python -m venv .venv || (echo [Hata] Python 3.11+ kurulu olmali. & pause & exit /b 1)
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
)
".venv\Scripts\python.exe" -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
pause
