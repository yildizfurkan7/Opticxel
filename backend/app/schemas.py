from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class BubbleCoord(BaseModel):
    option: int = Field(..., description="1-based option value (1..6)")
    x: float
    y: float
    r: float


class QuestionCoordSpec(BaseModel):
    question_index: int = Field(..., description="1-based global question index (1..85)")
    page_no: int = Field(..., description="1 or 2")
    question_code: str = Field(..., description="Display code e.g. '1', '16.1', '19.1', '28'")
    excel_col: int = Field(..., description="1-based openpyxl column index (2..86)")
    excel_col_letter: str = Field(..., description="Excel column letter (B..CH)")
    num_options: int = Field(..., description="Number of options (2..6)")
    category: str = Field(default="", description="Category header from Row 1")
    question_text: str = Field(default="", description="Question text from Row 2")
    bubbles: List[BubbleCoord]


class PageCoordsFile(BaseModel):
    page_no: int
    template_width: int
    template_height: int
    questions: List[QuestionCoordSpec]


class ScannedQuestionResult(BaseModel):
    question_index: int
    page_no: int
    question_code: str
    excel_col: int
    excel_col_letter: str
    num_options: int
    category: str
    question_text: str
    selected_option: Optional[int] = Field(
        default=None, description="Detected option (1..6) or None if blank"
    )
    confidence: float = Field(..., description="Confidence score in [0.0, 1.0]")
    needs_review: bool = Field(
        ..., description="True if blank, double-marked, or low confidence"
    )
    review_reason: Optional[str] = Field(
        default=None, description="'blank', 'double_mark', 'low_confidence', or None"
    )
    auto_corrected: bool = Field(
        default=False,
        description="True if adaptive secondary filter auto-corrected a blurry/shadowed mark",
    )
    option_scores: Dict[int, float] = Field(
        default_factory=dict, description="Fill score per option"
    )


class ScanBase64Request(BaseModel):
    image_base64: str = Field(
        ..., description="Base64 encoded JPEG/PNG image string (with or without data URI prefix)"
    )


class ScanPageResponse(BaseModel):
    page_no: int
    total_questions: int
    confident_count: int = 0
    needs_review_count: int
    needs_review_codes: List[str]
    auto_corrected_count: int = 0
    is_aligned: bool = True
    quality_status: str = Field(
        default="locked",
        description="'locked', 'aligning', 'blurry', 'low_light', or 'misaligned'",
    )
    guidance_message: str = Field(
        default="Sayfa net olarak okundu.",
        description="Live Turkish guidance message for HUD",
    )
    sharpness_score: float = 100.0
    brightness_score: float = 128.0
    detected_quad: List[List[float]] = Field(
        default_factory=list,
        description="Normalized [x, y] corners (0..1) of the detected page in camera frame",
    )
    results: List[ScannedQuestionResult]
    preview_image_base64: str = Field(
        ..., description="Annotated JPEG preview encoded as base64 string"
    )
    alignment_inliers: int = 0
    processing_ms: int = 0


class GroupSummaryItem(BaseModel):
    order: int
    group_id: str
    name: str
    zarf_count: int
    capacity: int
    filled_count: int
    next_anket_no: Optional[int]
    global_start: int
    global_end: int
    filename: str


class GroupsListResponse(BaseModel):
    total_groups: int = 18
    total_envelopes: int = 21
    total_capacity: int = 570
    total_filled: int
    groups: List[GroupSummaryItem]


class NextIdResponse(BaseModel):
    group_id: str = "grup_a"
    group_name: str = "Grup A"
    zarf_count: int = 1
    next_anket_no: Optional[int] = Field(
        ..., description="First empty & unreserved Anket No in group (1..25, 1..50, or 1..70), or None if full"
    )
    filled_count: int
    active_reserved_count: int = 0
    total_capacity: int = 25
    global_filled_count: int = 0
    global_total_capacity: int = 570


class SaveSurveyRequest(BaseModel):
    group_id: Optional[str] = Field(
        default="grup_a",
        description="Group ID (e.g. 'grup_a', 'grup_c', 'grup_r', etc.)",
    )
    anket_no: int = Field(..., ge=1, le=10000, description="Survey number within the group (validated against group capacity)")
    answers: List[Optional[int]] = Field(
        ...,
        min_length=85,
        max_length=85,
        description="85 answers matching columns B..CH (values 1..6 or None)",
    )
    client_id: Optional[str] = Field(
        default=None,
        description="Unique client/device identifier for multi-user reservation & collision prevention",
    )
    allow_overwrite: bool = Field(
        default=False,
        description="If False and target row is already filled, automatically reassigns to next free Anket No",
    )


class SaveSurveyResponse(BaseModel):
    success: bool
    group_id: str = "grup_a"
    group_name: str = ""
    excel_filename: str = ""
    anket_no: int
    zarf_no: int = 1
    reassigned_from: Optional[int] = None
    target_row: int
    global_anket_no: int = 1
    answered_count: int
    blank_count: int
    next_anket_no: Optional[int]
    message: str


class SurveySummaryItem(BaseModel):
    group_id: str = "grup_a"
    group_name: str = ""
    anket_no: int
    zarf_no: int = 1
    target_row: int
    global_anket_no: int = 1
    is_filled: bool
    answered_count: int
    total_questions: int = 85
    fill_ratio: float
    updated_at: Optional[str] = None


class SurveysListResponse(BaseModel):
    group_id: str = "grup_a"
    group_name: str = ""
    zarf_count: int = 1
    excel_filename: str = ""
    total_capacity: int = 25
    filled_count: int
    next_anket_no: Optional[int]
    global_filled_count: int = 0
    global_total_capacity: int = 570
    surveys: List[SurveySummaryItem]
