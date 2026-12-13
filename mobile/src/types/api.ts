export interface ScannedQuestionResult {
  question_index: number;
  page_no: number;
  question_code: string;
  excel_col: number;
  excel_col_letter: string;
  num_options: number;
  category: string;
  question_text: string;
  selected_option: number | null;
  confidence: number;
  needs_review: boolean;
  review_reason: 'blank' | 'double_mark' | 'low_confidence' | null;
  auto_corrected?: boolean;
  option_scores: Record<string, number>;
}

export interface ScanPageResponse {
  page_no: number;
  total_questions: number;
  confident_count: number;
  needs_review_count: number;
  needs_review_codes: string[];
  auto_corrected_count: number;
  is_aligned: boolean;
  quality_status: 'locked' | 'aligning' | 'blurry' | 'low_light' | 'misaligned';
  guidance_message: string;
  sharpness_score: number;
  brightness_score: number;
  detected_quad: number[][];
  results: ScannedQuestionResult[];
  preview_image_base64: string;
  alignment_inliers: number;
  processing_ms: number;
}

export interface GroupSummaryItem {
  order: number;
  group_id: string;
  name: string;
  zarf_count: number;
  capacity: number;
  filled_count: number;
  next_anket_no: number | null;
  global_start: number;
  global_end: number;
  filename: string;
}

export interface GroupsListResponse {
  total_groups: number;
  total_envelopes: number;
  total_capacity: number;
  total_filled: number;
  groups: GroupSummaryItem[];
}

export const DEFAULT_SURVEY_GROUPS: GroupSummaryItem[] = [
  {
    order: 1,
    group_id: 'grup_a',
    name: 'Grup A',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 1,
    global_end: 25,
    filename: '01_grup_a.xlsx',
  },
  {
    order: 2,
    group_id: 'grup_b',
    name: 'Grup B',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 26,
    global_end: 50,
    filename: '02_grup_b.xlsx',
  },
  {
    order: 3,
    group_id: 'grup_c',
    name: 'Grup C',
    zarf_count: 2,
    capacity: 50,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 51,
    global_end: 100,
    filename: '03_grup_c.xlsx',
  },
  {
    order: 4,
    group_id: 'grup_d',
    name: 'Grup D',
    zarf_count: 2,
    capacity: 50,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 101,
    global_end: 150,
    filename: '04_grup_d.xlsx',
  },
  {
    order: 5,
    group_id: 'grup_e',
    name: 'Grup E',
    zarf_count: 2,
    capacity: 50,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 151,
    global_end: 200,
    filename: '05_grup_e.xlsx',
  },
  {
    order: 6,
    group_id: 'grup_f',
    name: 'Grup F',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 201,
    global_end: 225,
    filename: '06_grup_f.xlsx',
  },
  {
    order: 7,
    group_id: 'grup_g',
    name: 'Grup G',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 226,
    global_end: 250,
    filename: '07_grup_g.xlsx',
  },
  {
    order: 8,
    group_id: 'grup_h',
    name: 'Grup H',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 251,
    global_end: 275,
    filename: '08_grup_h.xlsx',
  },
  {
    order: 9,
    group_id: 'grup_i',
    name: 'Grup I',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 276,
    global_end: 300,
    filename: '09_grup_i.xlsx',
  },
  {
    order: 10,
    group_id: 'grup_j',
    name: 'Grup J',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 301,
    global_end: 325,
    filename: '10_grup_j.xlsx',
  },
  {
    order: 11,
    group_id: 'grup_k',
    name: 'Grup K',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 326,
    global_end: 350,
    filename: '11_grup_k.xlsx',
  },
  {
    order: 12,
    group_id: 'grup_l',
    name: 'Grup L',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 351,
    global_end: 375,
    filename: '12_grup_l.xlsx',
  },
  {
    order: 13,
    group_id: 'grup_m',
    name: 'Grup M',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 376,
    global_end: 400,
    filename: '13_grup_m.xlsx',
  },
  {
    order: 14,
    group_id: 'grup_n',
    name: 'Grup N',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 401,
    global_end: 425,
    filename: '14_grup_n.xlsx',
  },
  {
    order: 15,
    group_id: 'grup_o',
    name: 'Grup O',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 426,
    global_end: 450,
    filename: '15_grup_o.xlsx',
  },
  {
    order: 16,
    group_id: 'grup_p',
    name: 'Grup P',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 451,
    global_end: 475,
    filename: '16_grup_p.xlsx',
  },
  {
    order: 17,
    group_id: 'grup_q',
    name: 'Grup Q',
    zarf_count: 1,
    capacity: 25,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 476,
    global_end: 500,
    filename: '17_grup_q.xlsx',
  },
  {
    order: 18,
    group_id: 'grup_r',
    name: 'Grup R',
    zarf_count: 1,
    capacity: 70,
    filled_count: 0,
    next_anket_no: 1,
    global_start: 501,
    global_end: 570,
    filename: '18_grup_r.xlsx',
  },
];

export interface NextIdResponse {
  group_id?: string;
  group_name?: string;
  zarf_count?: number;
  next_anket_no: number | null;
  filled_count: number;
  active_reserved_count?: number;
  total_capacity: number;
  global_filled_count?: number;
  global_total_capacity?: number;
}

export interface SaveSurveyRequest {
  group_id?: string;
  anket_no: number;
  answers: (number | null)[];
  client_id?: string;
  allow_overwrite?: boolean;
}

export interface SaveSurveyResponse {
  success: boolean;
  group_id?: string;
  group_name?: string;
  excel_filename?: string;
  anket_no: number;
  zarf_no?: number;
  reassigned_from?: number | null;
  target_row: number;
  global_anket_no?: number;
  answered_count: number;
  blank_count: number;
  next_anket_no: number | null;
  message: string;
}

export interface SurveySummaryItem {
  group_id?: string;
  group_name?: string;
  anket_no: number;
  zarf_no?: number;
  target_row: number;
  global_anket_no?: number;
  is_filled: boolean;
  answered_count: number;
  total_questions: number;
  fill_ratio: number;
  updated_at: string | null;
}

export interface SurveysListResponse {
  group_id?: string;
  group_name?: string;
  zarf_count?: number;
  excel_filename?: string;
  total_capacity: number;
  filled_count: number;
  next_anket_no: number | null;
  global_filled_count?: number;
  global_total_capacity?: number;
  surveys: SurveySummaryItem[];
}

export interface QuestionMetaItem {
  question_index: number;
  page_no: number;
  question_code: string;
  excel_col: number;
  excel_col_letter: string;
  num_options: number;
  category: string;
  question_text: string;
  selected_option: number | null;
}

export interface SurveyDetailResponse {
  group_id?: string;
  group_name?: string;
  excel_filename?: string;
  anket_no: number;
  target_row: number;
  answered_count: number;
  blank_count: number;
  updated_at: string | null;
  answers: (number | null)[];
  items: QuestionMetaItem[];
}
