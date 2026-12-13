from dataclasses import dataclass
from typing import Dict, List, Optional
"""Survey groups (faculties). Each group gets its own Excel file.

Edit `_RAW_GROUPS` to adapt Opticxel to another survey campaign:
(group_id, display name, envelope count, capacity, output filename).
"""

ENVELOPE_SIZE = 25  # surveys per envelope


@dataclass(frozen=True)
class SurveyGroupSpec:
    order: int
    group_id: str
    name: str
    zarf_count: int
    capacity: int
    global_start: int  # 1-based global survey number (master workbook)
    global_end: int
    filename: str

    def envelope_no_for(self, anket_no: int) -> int:
        if self.zarf_count <= 1:
            return 1
        return min(self.zarf_count, ((anket_no - 1) // ENVELOPE_SIZE) + 1)


_RAW_GROUPS = [
    ("grup_a", "Grup A", 1, 25, "01_grup_a.xlsx"),
    ("grup_b", "Grup B", 1, 25, "02_grup_b.xlsx"),
    ("grup_c", "Grup C", 2, 50, "03_grup_c.xlsx"),
    ("grup_d", "Grup D", 2, 50, "04_grup_d.xlsx"),
    ("grup_e", "Grup E", 2, 50, "05_grup_e.xlsx"),
    ("grup_f", "Grup F", 1, 25, "06_grup_f.xlsx"),
    ("grup_g", "Grup G", 1, 25, "07_grup_g.xlsx"),
    ("grup_h", "Grup H", 1, 25, "08_grup_h.xlsx"),
    ("grup_i", "Grup I", 1, 25, "09_grup_i.xlsx"),
    ("grup_j", "Grup J", 1, 25, "10_grup_j.xlsx"),
    ("grup_k", "Grup K", 1, 25, "11_grup_k.xlsx"),
    ("grup_l", "Grup L", 1, 25, "12_grup_l.xlsx"),
    ("grup_m", "Grup M", 1, 25, "13_grup_m.xlsx"),
    ("grup_n", "Grup N", 1, 25, "14_grup_n.xlsx"),
    ("grup_o", "Grup O", 1, 25, "15_grup_o.xlsx"),
    ("grup_p", "Grup P", 1, 25, "16_grup_p.xlsx"),
    ("grup_q", "Grup Q", 1, 25, "17_grup_q.xlsx"),
    ("grup_r", "Grup R", 1, 70, "18_grup_r.xlsx"),
]


def _build_group_specs() -> List[SurveyGroupSpec]:
    specs: List[SurveyGroupSpec] = []
    curr_global = 1
    for idx, (gid, name, zarf_cnt, cap, fname) in enumerate(_RAW_GROUPS, start=1):
        g_start = curr_global
        g_end = curr_global + cap - 1
        curr_global = g_end + 1
        specs.append(
            SurveyGroupSpec(
                order=idx,
                group_id=gid,
                name=name,
                zarf_count=zarf_cnt,
                capacity=cap,
                global_start=g_start,
                global_end=g_end,
                filename=fname,
            )
        )
    return specs


SURVEY_GROUPS: List[SurveyGroupSpec] = _build_group_specs()
TOTAL_CAPACITY: int = sum(g.capacity for g in SURVEY_GROUPS)
GROUPS_BY_ID: Dict[str, SurveyGroupSpec] = {g.group_id: g for g in SURVEY_GROUPS}
DEFAULT_GROUP_ID = SURVEY_GROUPS[0].group_id


def get_group_spec(group_id: Optional[str] = None) -> SurveyGroupSpec:
    if not group_id:
        return GROUPS_BY_ID[DEFAULT_GROUP_ID]
    if group_id not in GROUPS_BY_ID:
        raise ValueError(f"Geçersiz grup kodu: {group_id}")
    return GROUPS_BY_ID[group_id]
