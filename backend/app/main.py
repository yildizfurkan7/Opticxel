import base64
import binascii
import logging
from typing import Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .config import (
    ALLOWED_IMAGE_TYPES,
    APP_NAME,
    APP_VERSION,
    CORS_ORIGINS,
    MAX_UPLOAD_MB,
    SAMPLES_DIR,
    TOTAL_QUESTIONS,
)
from .excel_service import ExcelService
from .groups import DEFAULT_GROUP_ID, get_group_spec
from .omr_engine import OMREngine
from .question_meta import load_question_metadata
from .schemas import (
    GroupsListResponse,
    NextIdResponse,
    SaveSurveyRequest,
    SaveSurveyResponse,
    ScanBase64Request,
    ScanPageResponse,
    SurveysListResponse,
)
from .state_store import StateStore

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("opticxel.api")

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MAX_UPLOAD_BYTES = int(MAX_UPLOAD_MB * 1024 * 1024)

app = FastAPI(
    title=f"{APP_NAME} API",
    description=(
        "Opticxel: mobil kamera ile çekilen basılı anketleri OpenCV tabanlı OMR ile okuyup "
        "doğrulanmış yanıtları Excel şablonuna yazan FastAPI servisi."
    ),
    version=APP_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials="*" not in CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

state_store = StateStore()
excel_service = ExcelService(state_store=state_store)
omr_engine = OMREngine()


def _validate_page_no(page_no: int) -> None:
    if page_no not in (1, 2):
        raise HTTPException(status_code=400, detail="page_no yalnızca 1 veya 2 olabilir.")


def _run_scan(image_bytes: bytes, page_no: int) -> ScanPageResponse:
    """Shared OMR pipeline for every scan endpoint."""
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Boş görüntü gönderildi.")
    if len(image_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Görüntü çok büyük (en fazla {MAX_UPLOAD_MB:g} MB).",
        )
    try:
        result = omr_engine.scan_page(image_bytes, page_no=page_no)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("OMR processing failed (page %s)", page_no)
        raise HTTPException(status_code=500, detail=f"OMR işleme hatası: {exc}") from exc

    try:
        state_store.record_scan_event(
            page_no=page_no,
            needs_review_count=result.needs_review_count,
            alignment_inliers=result.alignment_inliers,
        )
    except Exception:  # history logging must never break a scan
        logger.warning("Could not record scan event", exc_info=True)
    return result


@app.get("/health", tags=["Sistem"])
def health_check():
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "excel_exists": excel_service.excel_path.exists(),
    }


@app.get("/api/groups", response_model=GroupsListResponse, tags=["Anket Grupları"])
def get_survey_groups(
    client_id: Optional[str] = Query(default=None, description="Cihaz oturum kimliği")
):
    """Tüm anket gruplarının doluluk, kapasite ve dosya bilgilerini döner."""
    try:
        return excel_service.list_groups(client_id=client_id)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/questions", tags=["Anket Şeması"])
def get_questions_schema():
    """85 soruluk anketin sütun, seçenek sayısı ve soru metni haritasını döner."""
    return {"total_questions": TOTAL_QUESTIONS, "questions": load_question_metadata()}


@app.get("/api/next-id", response_model=NextIdResponse, tags=["Anket Yönetimi"])
def get_next_survey_id(
    group_id: Optional[str] = Query(
        default=DEFAULT_GROUP_ID,
        description="Grup kodu (örn. grup_a, grup_c)",
    ),
    client_id: Optional[str] = Query(
        default=None,
        description="Çoklu kullanıcı çakışmasını önlemek için cihaz/oturum kimliği",
    ),
):
    """Seçili grubun Excel dosyasındaki sıradaki boş Anket No değerini döner (ve rezerve eder)."""
    try:
        return excel_service.get_next_id(
            client_id=client_id, group_id=group_id or DEFAULT_GROUP_ID
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/scan/{page_no}", response_model=ScanPageResponse, tags=["OMR Tarama"])
async def scan_survey_page(
    page_no: int,
    file: UploadFile = File(..., description="Anket sayfası fotoğrafı (JPEG/PNG)"),
):
    """Multipart fotoğraf yükleyip OMR sonucunu döner."""
    _validate_page_no(page_no)
    if file.content_type and file.content_type.lower() not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=415,
            detail=f"Desteklenmeyen dosya türü: {file.content_type}. JPEG veya PNG gönderin.",
        )
    return _run_scan(await file.read(), page_no)


@app.post("/api/scan-base64/{page_no}", response_model=ScanPageResponse, tags=["OMR Tarama"])
def scan_survey_page_base64(page_no: int, payload: ScanBase64Request):
    """Base64 (veya data URI) olarak gönderilen fotoğrafı tarar."""
    _validate_page_no(page_no)
    b64_str = payload.image_base64.strip()
    if "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]
    try:
        image_bytes = base64.b64decode(b64_str, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Geçersiz base64 görüntü verisi: {exc}") from exc
    return _run_scan(image_bytes, page_no)


@app.post("/api/scan-sample/{page_no}", response_model=ScanPageResponse, tags=["OMR Tarama"])
def scan_sample_page(page_no: int):
    """Depodaki örnek dolu anket görselini tarar (demo modu)."""
    _validate_page_no(page_no)
    sample_path = SAMPLES_DIR / f"filled_page{page_no}.jpg"
    if not sample_path.exists():
        raise HTTPException(status_code=404, detail=f"Örnek görsel bulunamadı: {sample_path.name}")
    return _run_scan(sample_path.read_bytes(), page_no)


@app.post("/api/save", response_model=SaveSurveyResponse, tags=["Anket Yönetimi"])
def save_survey_answers(payload: SaveSurveyRequest):
    """Onaylanmış 85 yanıtı grubun Excel dosyasına ve ana Excel'e yazar."""
    try:
        return excel_service.save_survey(
            anket_no=payload.anket_no,
            answers=payload.answers,
            client_id=payload.client_id,
            allow_overwrite=payload.allow_overwrite,
            group_id=payload.group_id or DEFAULT_GROUP_ID,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Excel kaydetme hatası: {exc}"
        ) from exc


@app.get("/api/surveys", response_model=SurveysListResponse, tags=["Anket Yönetimi"])
def list_surveys(
    group_id: Optional[str] = Query(
        default=DEFAULT_GROUP_ID,
        description="Grup kodu",
    ),
    only_filled: bool = Query(
        default=False,
        description="True ise yalnızca yanıt girilmiş anket satırlarını döner.",
    ),
    client_id: Optional[str] = Query(
        default=None,
        description="Cihaz oturum kimliği",
    ),
):
    """Seçili gruptaki kaydedilmiş anket numaralarını ve doluluk durumunu listeler."""
    try:
        return excel_service.list_surveys(
            only_filled=only_filled,
            client_id=client_id,
            group_id=group_id or DEFAULT_GROUP_ID,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/surveys/{anket_no}", tags=["Anket Yönetimi"])
def get_single_survey(
    anket_no: int,
    group_id: Optional[str] = Query(
        default=DEFAULT_GROUP_ID,
        description="Grup kodu",
    ),
):
    """Seçili gruptaki belirli bir anket_no satırının 85 yanıtını döner."""
    try:
        gid = group_id or DEFAULT_GROUP_ID
        spec = get_group_spec(gid)
        answers = excel_service.get_survey_answers(anket_no, group_id=gid)
        meta_list = load_question_metadata()
        ts_map = state_store.get_timestamps_map(group_id=gid)
        answered_count = sum(1 for a in answers if a is not None)
        detailed_items = []
        for idx, m in enumerate(meta_list):
            detailed_items.append(
                {
                    **m,
                    "selected_option": answers[idx],
                }
            )
        return {
            "group_id": spec.group_id,
            "group_name": spec.name,
            "excel_filename": spec.filename,
            "anket_no": anket_no,
            "target_row": anket_no + 2,
            "answered_count": answered_count,
            "blank_count": TOTAL_QUESTIONS - answered_count,
            "updated_at": ts_map.get(anket_no),
            "answers": answers,
            "items": detailed_items,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete(
    "/api/surveys/{anket_no}",
    response_model=SaveSurveyResponse,
    tags=["Anket Yönetimi"],
)
def delete_single_survey(
    anket_no: int,
    group_id: Optional[str] = Query(
        default=DEFAULT_GROUP_ID,
        description="Grup kodu",
    ),
):
    """Seçili gruptaki belirli bir anket_no satırının yanıtlarını temizler."""
    try:
        return excel_service.clear_survey(
            anket_no, group_id=group_id or DEFAULT_GROUP_ID
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/export", tags=["Excel Dışa Aktarım"])
def export_excel_file(
    group_id: Optional[str] = Query(
        default=None,
        description="Grup kodu; 'master' = ana Excel, 'zip' = tüm grupların ZIP paketi",
    )
):
    """Bir grubun Excel dosyasını, ana Excel'i veya tüm grupların ZIP arşivini indirir."""
    if group_id == "zip":
        zip_path = excel_service.create_all_groups_zip()
        return FileResponse(path=str(zip_path), filename="opticxel_all_groups.zip", media_type="application/zip")

    if not group_id or group_id in ("master", "all"):
        if not excel_service.excel_path.exists():
            raise HTTPException(status_code=404, detail="Ana Excel dosyası bulunamadı.")
        return FileResponse(path=str(excel_service.excel_path), filename="survey_master.xlsx", media_type=XLSX_MIME)

    try:
        spec = get_group_spec(group_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    g_path = excel_service.get_group_excel_path(spec.group_id)
    if not g_path.exists():
        raise HTTPException(status_code=404, detail=f"{spec.filename} bulunamadı.")
    return FileResponse(path=str(g_path), filename=spec.filename, media_type=XLSX_MIME)
