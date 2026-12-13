import logging
import re
import shutil
import threading
import zipfile
from pathlib import Path
from typing import List, Optional, Tuple
import openpyxl

from .config import (
    CACHE_DIR,
    DATA_DIR,
    EXCEL_PATH,
    GROUPS_EXCEL_DIR,
    SHEET_NAME,
    TEMPLATE_EXCEL_PATH,
    TOTAL_QUESTIONS,
)
from .groups import (
    DEFAULT_GROUP_ID,
    SURVEY_GROUPS,
    TOTAL_CAPACITY,
    SurveyGroupSpec,
    get_group_spec,
)
from .question_meta import QUESTION_STRUCTURE
from .schemas import (
    GroupSummaryItem,
    GroupsListResponse,
    NextIdResponse,
    SaveSurveyResponse,
    SurveySummaryItem,
    SurveysListResponse,
)
from .state_store import StateStore

logger = logging.getLogger("opticxel.excel")


class ExcelService:
    """Thread-safe, multi-user openpyxl service.

    Manages one Excel file per survey group (25/50/70 rows) plus a master
    workbook that mirrors every saved survey. Cell styles and data validations
    of the template are preserved; only values are written.
    """

    def __init__(
        self,
        excel_path: Path = EXCEL_PATH,
        state_store: Optional[StateStore] = None,
        groups_dir: Optional[Path] = None,
    ):
        self.excel_path = Path(excel_path)
        self.groups_dir = (
            Path(groups_dir)
            if groups_dir is not None
            else (
                GROUPS_EXCEL_DIR
                if self.excel_path.resolve() == EXCEL_PATH.resolve()
                else self.excel_path.parent / "groups"
            )
        )
        self.groups_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.state_store = state_store or StateStore()
        self._ensure_excel_exists()
        self._ensure_all_group_excels()

    def _get_source_template_path(self) -> Path:
        if TEMPLATE_EXCEL_PATH.exists():
            return TEMPLATE_EXCEL_PATH
        raise FileNotFoundError(
            f"Excel template not found: {TEMPLATE_EXCEL_PATH}. "
            "Check OPTICXEL_TEMPLATE_EXCEL in your .env file."
        )

    def _ensure_excel_exists(self) -> None:
        if not self.excel_path.exists():
            # Master workbook: one row per survey across all groups (with validations)
            src = self._get_sized_template(TOTAL_CAPACITY)
            self.excel_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, self.excel_path)

    def _get_sized_template(self, capacity: int) -> Path:
        """Creates and caches a clean N-row copy of the survey template."""
        cache_path = CACHE_DIR / f"template_cap_{capacity}.xlsx"
        if cache_path.exists():
            return cache_path

        src = self._get_source_template_path()
        wb = openpyxl.load_workbook(src)
        ws = wb[SHEET_NAME]
        max_target_row = capacity + 2  # rows 1-2 are headers

        # Reset rows 3..max_target_row and number them 1..capacity
        for anket_no in range(1, capacity + 1):
            r = anket_no + 2
            ws.cell(row=r, column=1).value = anket_no
            for c in range(2, 2 + TOTAL_QUESTIONS):
                ws.cell(row=r, column=c).value = None

        if ws.max_row > max_target_row:
            ws.delete_rows(max_target_row + 1, ws.max_row - max_target_row)

        # Resize data-validation ranges (template ships with rows up to 502)
        for dv in ws.data_validations.dataValidation:
            sqref_str = str(dv.sqref)
            dv.sqref = re.sub(r":([A-Z]+)502\b", rf":\g<1>{max_target_row}", sqref_str)

        cache_path.parent.mkdir(parents=True, exist_ok=True)
        wb.save(cache_path)
        wb.close()
        return cache_path

    def get_group_excel_path(self, group_id: Optional[str] = None) -> Path:
        spec = get_group_spec(group_id)
        return self.groups_dir / spec.filename

    def _ensure_all_group_excels(self) -> None:
        with self._lock:
            for spec in SURVEY_GROUPS:
                g_path = self.groups_dir / spec.filename
                if not g_path.exists():
                    tpl = self._get_sized_template(spec.capacity)
                    shutil.copy2(tpl, g_path)

    @staticmethod
    def validate_answers(answers: List[Optional[int]]) -> List[Optional[int]]:
        if len(answers) != TOTAL_QUESTIONS:
            raise ValueError(
                f"Expected exactly {TOTAL_QUESTIONS} answers, received {len(answers)}"
            )
        cleaned: List[Optional[int]] = []
        for idx, val in enumerate(answers):
            q_code, page_no, max_opt = QUESTION_STRUCTURE[idx]
            if val is None or val == "" or val == 0:
                cleaned.append(None)
                continue
            if not isinstance(val, int) or isinstance(val, bool):
                raise ValueError(
                    f"Question {q_code} (index {idx + 1}): value must be integer or null"
                )
            if val < 1 or val > max_opt:
                raise ValueError(
                    f"Question {q_code} (index {idx + 1}): option {val} out of valid range 1..{max_opt}"
                )
            cleaned.append(int(val))
        return cleaned

    def _scan_group_rows_status(
        self,
        group_id: str = DEFAULT_GROUP_ID,
        client_id: Optional[str] = None,
    ) -> Tuple[SurveyGroupSpec, Optional[int], int, int, List[Tuple[int, int, int]]]:
        """
        Scans the group's dedicated Excel file (1..25 or 1..50).
        Returns (group_spec, next_anket_no, filled_count, active_reserved_count, [(anket_no, target_row, answered_count), ...])
        """
        spec = get_group_spec(group_id)
        g_path = self.get_group_excel_path(spec.group_id)
        if not g_path.exists():
            tpl = self._get_sized_template(spec.capacity)
            shutil.copy2(tpl, g_path)

        other_reservations = self.state_store.get_active_reservations(
            group_id=spec.group_id, exclude_client_id=client_id
        )

        wb = openpyxl.load_workbook(g_path, data_only=True)
        if SHEET_NAME not in wb.sheetnames:
            wb.close()
            raise ValueError(f"Worksheet '{SHEET_NAME}' not found in {g_path}")
        ws = wb[SHEET_NAME]

        next_anket_no: Optional[int] = None
        fallback_empty_no: Optional[int] = None
        filled_count = 0
        row_summaries: List[Tuple[int, int, int]] = []

        for anket_no in range(1, spec.capacity + 1):
            target_row = anket_no + 2
            answered = 0
            for col_idx in range(2, 2 + TOTAL_QUESTIONS):
                val = ws.cell(row=target_row, column=col_idx).value
                if val is not None and str(val).strip() != "":
                    answered += 1
            if answered > 0:
                filled_count += 1
            else:
                if fallback_empty_no is None:
                    fallback_empty_no = anket_no
                if next_anket_no is None and anket_no not in other_reservations:
                    next_anket_no = anket_no
            row_summaries.append((anket_no, target_row, answered))

        wb.close()
        if next_anket_no is None:
            next_anket_no = fallback_empty_no

        return (
            spec,
            next_anket_no,
            filled_count,
            len(other_reservations),
            row_summaries,
        )

    def list_groups(self, client_id: Optional[str] = None) -> GroupsListResponse:
        with self._lock:
            items: List[GroupSummaryItem] = []
            total_filled = 0
            for spec in SURVEY_GROUPS:
                _, next_no, filled_cnt, _, _ = self._scan_group_rows_status(
                    group_id=spec.group_id, client_id=client_id
                )
                total_filled += filled_cnt
                items.append(
                    GroupSummaryItem(
                        order=spec.order,
                        group_id=spec.group_id,
                        name=spec.name,
                        zarf_count=spec.zarf_count,
                        capacity=spec.capacity,
                        filled_count=filled_cnt,
                        next_anket_no=next_no,
                        global_start=spec.global_start,
                        global_end=spec.global_end,
                        filename=spec.filename,
                    )
                )
            return GroupsListResponse(
                total_groups=len(SURVEY_GROUPS),
                total_envelopes=sum(g.zarf_count for g in SURVEY_GROUPS),
                total_capacity=TOTAL_CAPACITY,
                total_filled=total_filled,
                groups=items,
            )

    def get_next_id(
        self,
        client_id: Optional[str] = None,
        group_id: Optional[str] = DEFAULT_GROUP_ID,
    ) -> NextIdResponse:
        with self._lock:
            spec, next_no, filled_count, reserved_count, _ = (
                self._scan_group_rows_status(
                    group_id=group_id or DEFAULT_GROUP_ID, client_id=client_id
                )
            )
            if next_no is not None and client_id:
                self.state_store.reserve_anket_no(
                    next_no, client_id, group_id=spec.group_id
                )

            # Global filled count across all groups
            global_filled = 0
            for g in SURVEY_GROUPS:
                if g.group_id == spec.group_id:
                    global_filled += filled_count
                else:
                    _, _, fc, _, _ = self._scan_group_rows_status(
                        group_id=g.group_id
                    )
                    global_filled += fc

            return NextIdResponse(
                group_id=spec.group_id,
                group_name=spec.name,
                zarf_count=spec.zarf_count,
                next_anket_no=next_no,
                filled_count=filled_count,
                active_reserved_count=reserved_count,
                total_capacity=spec.capacity,
                global_filled_count=global_filled,
                global_total_capacity=TOTAL_CAPACITY,
            )

    def list_surveys(
        self,
        only_filled: bool = False,
        client_id: Optional[str] = None,
        group_id: Optional[str] = DEFAULT_GROUP_ID,
    ) -> SurveysListResponse:
        with self._lock:
            spec, next_no, filled_count, _, row_summaries = (
                self._scan_group_rows_status(
                    group_id=group_id or DEFAULT_GROUP_ID, client_id=client_id
                )
            )
            ts_map = self.state_store.get_timestamps_map(group_id=spec.group_id)

            items: List[SurveySummaryItem] = []
            for anket_no, target_row, answered in row_summaries:
                is_filled = answered > 0
                if only_filled and not is_filled:
                    continue
                zarf_no = spec.envelope_no_for(anket_no)
                global_no = spec.global_start + anket_no - 1
                items.append(
                    SurveySummaryItem(
                        group_id=spec.group_id,
                        group_name=spec.name,
                        anket_no=anket_no,
                        zarf_no=zarf_no,
                        target_row=target_row,
                        global_anket_no=global_no,
                        is_filled=is_filled,
                        answered_count=answered,
                        total_questions=TOTAL_QUESTIONS,
                        fill_ratio=round(answered / float(TOTAL_QUESTIONS), 4),
                        updated_at=ts_map.get(anket_no),
                    )
                )

            global_filled = 0
            for g in SURVEY_GROUPS:
                if g.group_id == spec.group_id:
                    global_filled += filled_count
                else:
                    _, _, fc, _, _ = self._scan_group_rows_status(
                        group_id=g.group_id
                    )
                    global_filled += fc

            return SurveysListResponse(
                group_id=spec.group_id,
                group_name=spec.name,
                zarf_count=spec.zarf_count,
                excel_filename=spec.filename,
                total_capacity=spec.capacity,
                filled_count=filled_count,
                next_anket_no=next_no,
                global_filled_count=global_filled,
                global_total_capacity=TOTAL_CAPACITY,
                surveys=items,
            )

    def _sync_to_master_excel(
        self, global_anket_no: int, cleaned: List[Optional[int]]
    ) -> None:
        """Mirrors a group survey row into the master workbook."""
        try:
            self._ensure_excel_exists()
            wb_master = openpyxl.load_workbook(self.excel_path)
            if SHEET_NAME in wb_master.sheetnames:
                ws_m = wb_master[SHEET_NAME]
                m_row = global_anket_no + 2
                ws_m.cell(row=m_row, column=1).value = global_anket_no
                for idx, val in enumerate(cleaned):
                    ws_m.cell(row=m_row, column=idx + 2).value = val
                tmp_m = self.excel_path.with_suffix(".tmp.xlsx")
                wb_master.save(tmp_m)
                wb_master.close()
                shutil.move(str(tmp_m), str(self.excel_path))
            else:
                wb_master.close()
        except Exception as exc:  # the group file is the source of truth
            logger.warning("Master Excel sync failed for #%s: %s", global_anket_no, exc)

    def save_survey(
        self,
        anket_no: int,
        answers: List[Optional[int]],
        client_id: Optional[str] = None,
        allow_overwrite: bool = False,
        group_id: Optional[str] = DEFAULT_GROUP_ID,
    ) -> SaveSurveyResponse:
        spec = get_group_spec(group_id)
        if anket_no < 1 or anket_no > spec.capacity:
            raise ValueError(
                f"{spec.name} için Anket No 1 ile {spec.capacity} arasında olmalıdır (Girilen: {anket_no})."
            )
        cleaned = self.validate_answers(answers)

        with self._lock:
            g_path = self.get_group_excel_path(spec.group_id)
            if not g_path.exists():
                tpl = self._get_sized_template(spec.capacity)
                shutil.copy2(tpl, g_path)

            wb = openpyxl.load_workbook(g_path)
            if SHEET_NAME not in wb.sheetnames:
                wb.close()
                raise ValueError(f"Worksheet '{SHEET_NAME}' not found")
            ws = wb[SHEET_NAME]

            requested_no = anket_no
            reassigned_from: Optional[int] = None
            target_row = anket_no + 2

            # Multi-user collision check: if the row is taken, move to the next free row
            if not allow_overwrite:
                existing_answered = 0
                for col_idx in range(2, 2 + TOTAL_QUESTIONS):
                    val = ws.cell(row=target_row, column=col_idx).value
                    if val is not None and str(val).strip() != "":
                        existing_answered += 1

                if existing_answered > 0:
                    other_res = self.state_store.get_active_reservations(
                        group_id=spec.group_id, exclude_client_id=client_id
                    )
                    free_no: Optional[int] = None
                    for cand_no in range(1, spec.capacity + 1):
                        cand_row = cand_no + 2
                        has_val = any(
                            ws.cell(row=cand_row, column=c).value is not None
                            and str(ws.cell(row=cand_row, column=c).value).strip()
                            != ""
                            for c in range(2, 2 + TOTAL_QUESTIONS)
                        )
                        if not has_val and cand_no not in other_res:
                            free_no = cand_no
                            break
                    if free_no is not None:
                        reassigned_from = requested_no
                        anket_no = free_no
                        target_row = anket_no + 2

            ws.cell(row=target_row, column=1).value = anket_no

            answered_count = 0
            for idx, val in enumerate(cleaned):
                col_idx = idx + 2
                ws.cell(row=target_row, column=col_idx).value = val
                if val is not None:
                    answered_count += 1

            blank_count = TOTAL_QUESTIONS - answered_count

            tmp_path = g_path.with_suffix(".tmp.xlsx")
            wb.save(tmp_path)
            wb.close()
            shutil.move(str(tmp_path), str(g_path))

            global_anket_no = spec.global_start + anket_no - 1
            self._sync_to_master_excel(global_anket_no, cleaned)

            self.state_store.release_reservation(
                anket_no, client_id=client_id, group_id=spec.group_id
            )
            if reassigned_from is not None:
                self.state_store.release_reservation(
                    reassigned_from, client_id=client_id, group_id=spec.group_id
                )

            self.state_store.record_survey_save(
                anket_no=anket_no,
                target_row=target_row,
                answered_count=answered_count,
                blank_count=blank_count,
                answers=cleaned,
                group_id=spec.group_id,
            )

            _, next_no, _, _, _ = self._scan_group_rows_status(
                group_id=spec.group_id, client_id=client_id
            )
            if next_no is not None and client_id:
                self.state_store.reserve_anket_no(
                    next_no, client_id, group_id=spec.group_id
                )

            zarf_no = spec.envelope_no_for(anket_no)
            zarf_label = (
                f"{zarf_no}. Zarf" if spec.zarf_count > 1 else "1. Zarf"
            )

            if reassigned_from is not None:
                msg = (
                    f"{spec.name} içinde Anket #{reassigned_from} dolu olduğu için "
                    f"verileriniz otomatik olarak {zarf_label} — Anket #{anket_no} ({spec.filename}) satırına kaydedildi!"
                )
            else:
                msg = (
                    f"{spec.name} ({zarf_label}) — Anket #{anket_no} başarıyla "
                    f"'{spec.filename}' dosyasına kaydedildi ({answered_count}/85 yanıt)."
                )

            return SaveSurveyResponse(
                success=True,
                group_id=spec.group_id,
                group_name=spec.name,
                excel_filename=spec.filename,
                anket_no=anket_no,
                zarf_no=zarf_no,
                reassigned_from=reassigned_from,
                target_row=target_row,
                global_anket_no=global_anket_no,
                answered_count=answered_count,
                blank_count=blank_count,
                next_anket_no=next_no,
                message=msg,
            )

    def get_survey_answers(
        self, anket_no: int, group_id: Optional[str] = DEFAULT_GROUP_ID
    ) -> List[Optional[int]]:
        spec = get_group_spec(group_id)
        if anket_no < 1 or anket_no > spec.capacity:
            raise ValueError(
                f"{spec.name} için Anket No 1 ile {spec.capacity} arasında olmalıdır."
            )
        target_row = anket_no + 2
        with self._lock:
            g_path = self.get_group_excel_path(spec.group_id)
            wb = openpyxl.load_workbook(g_path, data_only=True)
            ws = wb[SHEET_NAME]
            vals: List[Optional[int]] = []
            for col_idx in range(2, 2 + TOTAL_QUESTIONS):
                v = ws.cell(row=target_row, column=col_idx).value
                vals.append(
                    int(v) if v is not None and str(v).strip() != "" else None
                )
            wb.close()
            return vals

    def clear_survey(
        self, anket_no: int, group_id: Optional[str] = DEFAULT_GROUP_ID
    ) -> SaveSurveyResponse:
        spec = get_group_spec(group_id)
        if anket_no < 1 or anket_no > spec.capacity:
            raise ValueError(
                f"{spec.name} için Anket No 1 ile {spec.capacity} arasında olmalıdır."
            )
        target_row = anket_no + 2
        with self._lock:
            g_path = self.get_group_excel_path(spec.group_id)
            wb = openpyxl.load_workbook(g_path)
            ws = wb[SHEET_NAME]
            ws.cell(row=target_row, column=1).value = anket_no
            for col_idx in range(2, 2 + TOTAL_QUESTIONS):
                ws.cell(row=target_row, column=col_idx).value = None

            tmp_path = g_path.with_suffix(".tmp.xlsx")
            wb.save(tmp_path)
            wb.close()
            shutil.move(str(tmp_path), str(g_path))

            global_anket_no = spec.global_start + anket_no - 1
            self._sync_to_master_excel(
                global_anket_no, [None] * TOTAL_QUESTIONS
            )

            self.state_store.delete_survey_log(
                anket_no, group_id=spec.group_id
            )
            _, next_no, _, _, _ = self._scan_group_rows_status(
                group_id=spec.group_id
            )
            zarf_no = spec.envelope_no_for(anket_no)

            return SaveSurveyResponse(
                success=True,
                group_id=spec.group_id,
                group_name=spec.name,
                excel_filename=spec.filename,
                anket_no=anket_no,
                zarf_no=zarf_no,
                target_row=target_row,
                global_anket_no=global_anket_no,
                answered_count=0,
                blank_count=TOTAL_QUESTIONS,
                next_anket_no=next_no,
                message=f"{spec.name} — Anket #{anket_no} (Satır {target_row}) temizlendi.",
            )

    def create_all_groups_zip(self) -> Path:
        with self._lock:
            zip_path = DATA_DIR / "opticxel_all_groups.zip"
            with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
                for spec in SURVEY_GROUPS:
                    g_path = self.get_group_excel_path(spec.group_id)
                    if g_path.exists():
                        zf.write(g_path, arcname=f"groups/{spec.filename}")
                if self.excel_path.exists():
                    zf.write(
                        self.excel_path,
                        arcname="survey_master.xlsx",
                    )
            return zip_path
