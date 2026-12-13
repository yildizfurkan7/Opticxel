import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional
from .config import SQLITE_DB_PATH
from .groups import DEFAULT_GROUP_ID


class StateStore:
    """Thread-safe SQLite persistence layer for tracking scan sessions, multi-user group reservations, and survey history."""

    def __init__(self, db_path: Path = SQLITE_DB_PATH):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._db_lock = threading.RLock()
        self._init_db()

    def _get_conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS survey_group_logs (
                    group_id TEXT NOT NULL,
                    anket_no INTEGER NOT NULL,
                    target_row INTEGER NOT NULL,
                    answered_count INTEGER NOT NULL,
                    blank_count INTEGER NOT NULL,
                    answers_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (group_id, anket_no)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS scan_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    page_no INTEGER NOT NULL,
                    needs_review_count INTEGER NOT NULL,
                    alignment_inliers INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS survey_group_reservations (
                    group_id TEXT NOT NULL,
                    anket_no INTEGER NOT NULL,
                    client_id TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    PRIMARY KEY (group_id, anket_no)
                )
                """
            )
            conn.commit()

    def get_active_reservations(
        self,
        group_id: str = DEFAULT_GROUP_ID,
        exclude_client_id: Optional[str] = None,
    ) -> Dict[int, str]:
        now_ts = time.time()
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                "DELETE FROM survey_group_reservations WHERE expires_at < ?",
                (now_ts,),
            )
            conn.commit()
            rows = conn.execute(
                "SELECT anket_no, client_id FROM survey_group_reservations WHERE group_id = ?",
                (group_id,),
            ).fetchall()
            result: Dict[int, str] = {}
            for r in rows:
                cid = str(r["client_id"])
                if exclude_client_id and cid == exclude_client_id:
                    continue
                result[int(r["anket_no"])] = cid
            return result

    def reserve_anket_no(
        self,
        anket_no: int,
        client_id: str,
        group_id: str = DEFAULT_GROUP_ID,
        ttl_seconds: int = 900,
    ) -> None:
        if not client_id:
            return
        now_ts = time.time()
        expires = now_ts + ttl_seconds
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                "DELETE FROM survey_group_reservations WHERE expires_at < ? OR client_id = ?",
                (now_ts, client_id),
            )
            conn.execute(
                """
                INSERT INTO survey_group_reservations (group_id, anket_no, client_id, expires_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(group_id, anket_no) DO UPDATE SET
                    client_id = excluded.client_id,
                    expires_at = excluded.expires_at
                """,
                (group_id, anket_no, client_id, expires),
            )
            conn.commit()

    def release_reservation(
        self,
        anket_no: int,
        client_id: Optional[str] = None,
        group_id: str = DEFAULT_GROUP_ID,
    ) -> None:
        with self._db_lock, self._get_conn() as conn:
            if client_id:
                conn.execute(
                    "DELETE FROM survey_group_reservations WHERE (group_id = ? AND anket_no = ?) OR client_id = ?",
                    (group_id, anket_no, client_id),
                )
            else:
                conn.execute(
                    "DELETE FROM survey_group_reservations WHERE group_id = ? AND anket_no = ?",
                    (group_id, anket_no),
                )
            conn.commit()

    def record_survey_save(
        self,
        anket_no: int,
        target_row: int,
        answered_count: int,
        blank_count: int,
        answers: List[Optional[int]],
        group_id: str = DEFAULT_GROUP_ID,
    ) -> str:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                """
                INSERT INTO survey_group_logs (group_id, anket_no, target_row, answered_count, blank_count, answers_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(group_id, anket_no) DO UPDATE SET
                    target_row = excluded.target_row,
                    answered_count = excluded.answered_count,
                    blank_count = excluded.blank_count,
                    answers_json = excluded.answers_json,
                    updated_at = excluded.updated_at
                """,
                (
                    group_id,
                    anket_no,
                    target_row,
                    answered_count,
                    blank_count,
                    json.dumps(answers),
                    now_iso,
                ),
            )
            conn.commit()
        return now_iso

    def record_scan_event(
        self, page_no: int, needs_review_count: int, alignment_inliers: int
    ) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                """
                INSERT INTO scan_events (page_no, needs_review_count, alignment_inliers, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (page_no, needs_review_count, alignment_inliers, now_iso),
            )
            conn.commit()

    def get_timestamps_map(
        self, group_id: str = DEFAULT_GROUP_ID
    ) -> Dict[int, str]:
        with self._db_lock, self._get_conn() as conn:
            rows = conn.execute(
                "SELECT anket_no, updated_at FROM survey_group_logs WHERE group_id = ?",
                (group_id,),
            ).fetchall()
            return {int(r["anket_no"]): str(r["updated_at"]) for r in rows}

    def delete_survey_log(
        self, anket_no: int, group_id: str = DEFAULT_GROUP_ID
    ) -> None:
        with self._db_lock, self._get_conn() as conn:
            conn.execute(
                "DELETE FROM survey_group_logs WHERE group_id = ? AND anket_no = ?",
                (group_id, anket_no),
            )
            conn.execute(
                "DELETE FROM survey_group_reservations WHERE group_id = ? AND anket_no = ?",
                (group_id, anket_no),
            )
            conn.commit()
