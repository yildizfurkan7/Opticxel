import json
import shutil
from pathlib import Path
import openpyxl
import pytest
from fastapi.testclient import TestClient

from backend.app.config import (
    TEMPLATE_EXCEL_PATH,
    BLANK_PAGE1_PATH,
    BLANK_PAGE2_PATH,
    COORDS_PAGE1_PATH,
    COORDS_PAGE2_PATH,
    SAMPLES_DIR,
    SHEET_NAME,
)
from backend.app.excel_service import ExcelService
from backend.app.main import app
from backend.app.state_store import StateStore
import backend.app.main as main_module


@pytest.fixture()
def isolated_client(tmp_path: Path):
    """Configures FastAPI app with a temporary copy of the Excel template and SQLite DB."""
    temp_excel = tmp_path / "test_survey_master.xlsx"
    shutil.copy2(TEMPLATE_EXCEL_PATH, temp_excel)
    temp_db = tmp_path / "test_history.db"

    orig_service = main_module.excel_service
    orig_store = main_module.state_store

    store = StateStore(db_path=temp_db)
    service = ExcelService(
        excel_path=temp_excel,
        state_store=store,
        groups_dir=tmp_path / "groups",
    )
    main_module.state_store = store
    main_module.excel_service = service

    try:
        with TestClient(app) as client:
            yield client, temp_excel
    finally:
        main_module.excel_service = orig_service
        main_module.state_store = orig_store


def test_survey_coords_exist_and_match_schema():
    assert COORDS_PAGE1_PATH.exists()
    assert COORDS_PAGE2_PATH.exists()

    client = TestClient(app)
    resp = client.get("/api/questions")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_questions"] == 85
    assert len(data["questions"]) == 85
    assert data["questions"][0]["excel_col_letter"] == "B"
    assert data["questions"][40]["excel_col_letter"] == "AP"
    assert data["questions"][41]["excel_col_letter"] == "AQ"
    assert data["questions"][84]["excel_col_letter"] == "CH"


def test_scan_blank_pages_returns_all_needs_review(isolated_client):
    client, _ = isolated_client
    for page_no, blank_path, expected_q in [
        (1, BLANK_PAGE1_PATH, 41),
        (2, BLANK_PAGE2_PATH, 44),
    ]:
        with open(blank_path, "rb") as f:
            resp = client.post(
                f"/api/scan/{page_no}",
                files={"file": (blank_path.name, f, "image/jpeg")},
            )
        assert resp.status_code == 200
        body = resp.json()
        assert body["page_no"] == page_no
        assert body["total_questions"] == expected_q
        assert body["needs_review_count"] == expected_q
        assert all(r["selected_option"] is None for r in body["results"])
        assert len(body["preview_image_base64"]) > 1000


def test_scan_filled_pages_and_save_to_excel(isolated_client):
    client, temp_excel = isolated_client

    # 1. Check initial next-id is 1
    next_resp = client.get("/api/next-id")
    assert next_resp.status_code == 200
    assert next_resp.json()["next_anket_no"] == 1
    assert next_resp.json()["filled_count"] == 0

    # 2. Scan filled Page 1
    p1_path = SAMPLES_DIR / "filled_page1.jpg"
    with open(p1_path, "rb") as f:
        r1 = client.post(
            "/api/scan/1", files={"file": ("filled_page1.jpg", f, "image/jpeg")}
        )
    assert r1.status_code == 200
    b1 = r1.json()
    assert b1["total_questions"] == 41
    assert "5" in b1["needs_review_codes"]  # Double-marked question on Page 1
    p1_answers = [r["selected_option"] for r in b1["results"]]
    assert all(a is not None for a in p1_answers)
    # Synthetic sample: every clearly marked question must match the answer key
    answer_key = json.loads((SAMPLES_DIR / "answer_key.json").read_text(encoding="utf-8"))
    for r in b1["results"]:
        expected = answer_key[str(r["question_index"])]
        if expected is not None:
            assert r["selected_option"] == expected, r["question_code"]

    # 3. Scan filled Page 2
    p2_path = SAMPLES_DIR / "filled_page2.jpg"
    with open(p2_path, "rb") as f:
        r2 = client.post(
            "/api/scan/2", files={"file": ("filled_page2.jpg", f, "image/jpeg")}
        )
    assert r2.status_code == 200
    b2 = r2.json()
    assert b2["total_questions"] == 44
    assert "19.4" in b2["needs_review_codes"]  # Double-marked question on Page 2
    p2_answers = [r["selected_option"] for r in b2["results"]]
    assert all(a is not None for a in p2_answers)
    for r in b2["results"]:
        expected = answer_key[str(r["question_index"])]
        if expected is not None:
            assert r["selected_option"] == expected, r["question_code"]

    # 4. Combine 41 + 44 = 85 answers and save to Anket No 1
    all_85_answers = p1_answers + p2_answers
    assert len(all_85_answers) == 85

    save_resp = client.post(
        "/api/save", json={"anket_no": 1, "answers": all_85_answers}
    )
    assert save_resp.status_code == 200
    save_data = save_resp.json()
    assert save_data["success"] is True
    assert save_data["anket_no"] == 1
    assert save_data["target_row"] == 3
    assert save_data["answered_count"] == 85
    assert save_data["next_anket_no"] == 2

    # 5. Verify Excel integrity (Row 1, Row 2, Data Validations, and Row 3 values)
    wb = openpyxl.load_workbook(temp_excel)
    ws = wb[SHEET_NAME]
    # one validation rule per distinct option count (3, 4, 5, 6)
    assert len(ws.data_validations.dataValidation) == 4
    assert ws.cell(1, 2).value == "Öğrenci Profili"
    assert ws.cell(2, 2).value == "1. Cinsiyetiniz"
    assert ws.cell(3, 1).value == 1
    for i, expected_val in enumerate(all_85_answers):
        assert ws.cell(3, i + 2).value == expected_val
    wb.close()

    # 6. Check /api/surveys and /api/export
    surveys_resp = client.get("/api/surveys?only_filled=true")
    assert surveys_resp.status_code == 200
    s_body = surveys_resp.json()
    assert s_body["filled_count"] == 1
    assert s_body["next_anket_no"] == 2
    assert len(s_body["surveys"]) == 1
    assert s_body["surveys"][0]["anket_no"] == 1

    export_resp = client.get("/api/export")
    assert export_resp.status_code == 200
    assert len(export_resp.content) > 50000


def test_invalid_option_range_rejected(isolated_client):
    client, _ = isolated_client
    bad_answers = [1] * 85
    bad_answers[0] = 5  # Q1 only allows 1..2
    resp = client.post("/api/save", json={"anket_no": 1, "answers": bad_answers})
    assert resp.status_code == 400
    assert "out of valid range" in resp.json()["detail"]


def test_multi_user_reservation_and_collision_prevention(isolated_client):
    client, _ = isolated_client

    # User A requests next-id -> gets and reserves Anket No 1
    r_a = client.get("/api/next-id?client_id=user_A")
    assert r_a.status_code == 200
    assert r_a.json()["next_anket_no"] == 1

    # User B requests next-id concurrently -> since #1 is reserved by user_A, user_B gets #2!
    r_b = client.get("/api/next-id?client_id=user_B")
    assert r_b.status_code == 200
    assert r_b.json()["next_anket_no"] == 2
    assert r_b.json()["active_reserved_count"] == 1

    # User A saves Anket #1
    answers_a = [1] * 85
    s_a = client.post(
        "/api/save",
        json={"anket_no": 1, "answers": answers_a, "client_id": "user_A"},
    )
    assert s_a.status_code == 200
    assert s_a.json()["anket_no"] == 1
    assert s_a.json()["next_anket_no"] == 3  # #2 is reserved by user_B, so user_A's next slot is #3!

    # Suppose User C also tried to save a new scan onto Anket #1 (without allow_overwrite):
    # Backend automatically shifts User C's save to the next free unreserved slot (#4) instead of overwriting #1!
    answers_c = [2] * 85
    s_c = client.post(
        "/api/save",
        json={
            "anket_no": 1,
            "answers": answers_c,
            "client_id": "user_C",
            "allow_overwrite": False,
        },
    )
    assert s_c.status_code == 200
    c_data = s_c.json()
    assert c_data["reassigned_from"] == 1
    assert c_data["anket_no"] == 4  # #1 filled, #2 reserved by user_B, #3 reserved by user_A -> assigned #4!


def test_18_groups_and_separate_excels(isolated_client):
    client, _ = isolated_client

    g_resp = client.get("/api/groups")
    assert g_resp.status_code == 200
    g_data = g_resp.json()
    assert g_data["total_groups"] == 18
    assert g_data["total_envelopes"] == 21
    assert g_data["total_capacity"] == 570
    assert len(g_data["groups"]) == 18

    # Check 1-Zarf (25 capacity), 2-Zarf (50 capacity), and Ek (1 Zarf, 70 capacity) groups
    grp_a = next(g for g in g_data["groups"] if g["group_id"] == "grup_a")
    grp_c = next(g for g in g_data["groups"] if g["group_id"] == "grup_c")
    grp_r = next(g for g in g_data["groups"] if g["group_id"] == "grup_r")
    assert grp_a["zarf_count"] == 1 and grp_a["capacity"] == 25
    assert grp_c["zarf_count"] == 2 and grp_c["capacity"] == 50
    assert grp_r["order"] == 18 and grp_r["name"] == "Grup R" and grp_r["zarf_count"] == 1 and grp_r["capacity"] == 70
    assert grp_r["filename"] == "18_grup_r.xlsx"

    # Save survey #26 (2. Zarf) to Grup C
    s_resp = client.post(
        "/api/save",
        json={
            "group_id": "grup_c",
            "anket_no": 26,
            "answers": [1] * 85,
        },
    )
    assert s_resp.status_code == 200
    s_body = s_resp.json()
    assert s_body["group_id"] == "grup_c"
    assert s_body["zarf_no"] == 2
    assert s_body["anket_no"] == 26
    assert s_body["excel_filename"] == "03_grup_c.xlsx"

    # Save survey #70 to Ek (70 capacity)
    ek_resp = client.post(
        "/api/save",
        json={
            "group_id": "grup_r",
            "anket_no": 70,
            "answers": [1] * 85,
        },
    )
    assert ek_resp.status_code == 200
    grp_r_body = ek_resp.json()
    assert grp_r_body["group_id"] == "grup_r"
    assert grp_r_body["zarf_no"] == 1
    assert grp_r_body["anket_no"] == 70
    assert grp_r_body["excel_filename"] == "18_grup_r.xlsx"

    # Reject Anket #71 on Ek (70 capacity)
    bad_ek_cap = client.post(
        "/api/save",
        json={
            "group_id": "grup_r",
            "anket_no": 71,
            "answers": [1] * 85,
        },
    )
    assert bad_ek_cap.status_code == 400

    # Reject Anket #26 on a 1-envelope (25 capacity) group
    bad_cap = client.post(
        "/api/save",
        json={
            "group_id": "grup_b",
            "anket_no": 26,
            "answers": [1] * 85,
        },
    )
    assert bad_cap.status_code == 400




def test_health_and_input_validation(isolated_client):
    client, _ = isolated_client
    health = client.get("/health").json()
    assert health["status"] == "ok"
    assert health["app"] == "Opticxel"

    # Invalid page number
    assert client.post("/api/scan-sample/3").status_code == 400
    # Corrupt image bytes
    bad = client.post("/api/scan/1", files={"file": ("x.jpg", b"not-an-image", "image/jpeg")})
    assert bad.status_code == 400
    # Unsupported content type
    txt = client.post("/api/scan/1", files={"file": ("x.txt", b"hello", "text/plain")})
    assert txt.status_code == 415
    # Unknown group
    assert client.get("/api/next-id", params={"group_id": "nope"}).status_code == 400
    # Wrong answer count
    resp = client.post("/api/save", json={"anket_no": 1, "answers": [1] * 10})
    assert resp.status_code == 422
