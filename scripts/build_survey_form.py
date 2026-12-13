"""Build every survey asset from a single definition file.

Reads `backend/templates/survey_definition.json` and generates, in one go:

  backend/templates/blank_page1.jpg, blank_page2.jpg   reference images for OMR alignment
  backend/templates/coords_page1.json, coords_page2.json   exact bubble positions
  backend/templates/survey_template.xlsx   Excel template (headers + data validation)
  docs/survey_form.pdf   printable A4 form (vector)

Because the form is drawn by this script, bubble coordinates are known exactly
and no calibration step is needed. Edit the JSON, run the script, done.

Usage:
    python scripts/build_survey_form.py

Requires: pip install cairocffi openpyxl opencv-python-headless numpy
"""
import json
from pathlib import Path

import cairocffi as cairo
import cv2
import numpy as np
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "backend" / "templates"
DEFINITION = TEMPLATES / "survey_definition.json"

W, H = 960, 1280            # template canvas (pixels) used by the OMR engine
EXCEL_ROWS = 500            # data rows in the template (rows 3..502)
SHEET_NAME = "Form Yanıtları 1"

FONT = "Fira Sans"          # falls back to the system sans-serif if not installed
INK = (0.11, 0.13, 0.18)
MUTED = (0.38, 0.42, 0.50)
LINE = (0.72, 0.75, 0.80)
ACCENT = (0.15, 0.32, 0.75)
STRIPE = (0.955, 0.965, 0.98)

BUBBLE_R = 8.0
MARGIN_X = 52
LIKERT_X0, LIKERT_STEP = 690, 50      # x of first Likert column, column spacing
CHOICE_X0, CHOICE_STEP = 372, 92      # x of first choice bubble, option spacing
ROW_H = {1: 20.0, 2: 18.5}
CHOICE_ROW_H = 25
SECTION_H = 30


# ----------------------------------------------------------------- drawing helpers
def font(ctx, size, bold=False):
    ctx.select_font_face(FONT, cairo.FONT_SLANT_NORMAL,
                         cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(size)


def text(ctx, x, y, s, size=11, bold=False, color=INK, align="left"):
    font(ctx, size, bold)
    ext = ctx.text_extents(s)
    if align == "center":
        x -= ext[4] / 2
    elif align == "right":
        x -= ext[4]
    ctx.set_source_rgb(*color)
    ctx.move_to(x, y)
    ctx.show_text(s)
    ctx.new_path()
    return ext[4]


def wrap(ctx, s, width, size):
    font(ctx, size)
    lines, cur = [], ""
    for word in s.split():
        trial = f"{cur} {word}".strip()
        if ctx.text_extents(trial)[4] <= width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    return lines + [cur] if cur else lines


def rect(ctx, x, y, w, h, fill=None, stroke=None, lw=1.0):
    ctx.rectangle(x, y, w, h)
    if fill:
        ctx.set_source_rgb(*fill)
        ctx.fill_preserve() if stroke else ctx.fill()
    if stroke:
        ctx.set_source_rgb(*stroke)
        ctx.set_line_width(lw)
        ctx.stroke()


def hline(ctx, x0, x1, y, color=LINE, lw=0.8):
    ctx.set_source_rgb(*color)
    ctx.set_line_width(lw)
    ctx.move_to(x0, y)
    ctx.line_to(x1, y)
    ctx.stroke()


def bubble(ctx, x, y, label):
    ctx.new_path()
    ctx.arc(x, y, BUBBLE_R, 0, 2 * np.pi)
    ctx.set_source_rgb(1, 1, 1)
    ctx.fill_preserve()
    ctx.set_source_rgb(*INK)
    ctx.set_line_width(1.2)
    ctx.stroke()
    font(ctx, 8.5)
    ext = ctx.text_extents(label)
    ctx.set_source_rgb(*MUTED)
    ctx.move_to(x - ext[4] / 2, y + 3.1)
    ctx.show_text(label)
    ctx.new_path()


def fiducials(ctx):
    """Solid corner squares: strong, unique features for photo alignment."""
    s = 22
    for x, y in [(24, 24), (W - 24 - s, 24), (24, H - 24 - s), (W - 24 - s, H - 24 - s)]:
        rect(ctx, x, y, s, s, fill=INK)
        rect(ctx, x + 6, y + 6, s - 12, s - 12, fill=(1, 1, 1))
        rect(ctx, x + 9, y + 9, s - 18, s - 18, fill=INK)


# ----------------------------------------------------------------- page layout
def draw_page(ctx, page_idx, page, survey, scales, q_counter, questions_out):
    page_no = page_idx + 1
    rect(ctx, 0, 0, W, H, fill=(1, 1, 1))
    fiducials(ctx)

    # Header
    y = 70
    if page_no == 1:
        text(ctx, MARGIN_X, y, survey["title"], 22, bold=True)
        text(ctx, W - MARGIN_X, y, f"Sayfa {page_no}/2", 11, color=MUTED, align="right")
        y += 22
        text(ctx, MARGIN_X, y, survey["subtitle"], 12, color=ACCENT, bold=True)
        y += 14
        box_y = y
        lines = wrap(ctx, survey["intro"], W - 2 * MARGIN_X - 140, 10.5)
        box_h = 14 + 14 * len(lines)
        rect(ctx, MARGIN_X, box_y, W - 2 * MARGIN_X, box_h + 6, fill=STRIPE, stroke=LINE)
        for i, ln in enumerate(lines):
            text(ctx, MARGIN_X + 12, box_y + 18 + 14 * i, ln, 10.5, color=MUTED)
        # fill example
        ex_x = W - MARGIN_X - 118
        text(ctx, ex_x, box_y + 18, "Doğru:", 10, color=MUTED)
        ctx.new_path()
        ctx.arc(ex_x + 52, box_y + 14.5, 6.5, 0, 2 * np.pi)
        ctx.set_source_rgb(*INK)
        ctx.fill()
        text(ctx, ex_x, box_y + 34, "Yanlış:", 10, color=MUTED)
        for k in range(2):
            cx, cy = ex_x + 52 + k * 22, box_y + 30.5
            ctx.new_path()
            ctx.arc(cx, cy, 6.5, 0, 2 * np.pi)
            ctx.set_source_rgb(*INK)
            ctx.set_line_width(1)
            ctx.stroke()
            ctx.set_line_width(1.6)
            if k == 0:  # tick
                ctx.move_to(cx - 3.5, cy)
                ctx.line_to(cx - 1, cy + 3)
                ctx.line_to(cx + 4, cy - 4)
            else:  # cross
                ctx.move_to(cx - 3.5, cy - 3.5)
                ctx.line_to(cx + 3.5, cy + 3.5)
                ctx.move_to(cx + 3.5, cy - 3.5)
                ctx.line_to(cx - 3.5, cy + 3.5)
            ctx.stroke()
        y = box_y + box_h + 26
    else:
        text(ctx, MARGIN_X, y, survey["title"], 15, bold=True, color=MUTED)
        text(ctx, W - MARGIN_X, y, f"Sayfa {page_no}/2", 11, color=MUTED, align="right")
        y += 22

    for sec in page["sections"]:
        if sec["type"] == "choice":
            # section title bar
            rect(ctx, MARGIN_X, y, W - 2 * MARGIN_X, 24, fill=ACCENT)
            text(ctx, MARGIN_X + 10, y + 16.5, sec["title"], 12, bold=True, color=(1, 1, 1))
            y += 24
            for i, q in enumerate(sec["questions"]):
                if i % 2 == 1:
                    rect(ctx, MARGIN_X, y, W - 2 * MARGIN_X, CHOICE_ROW_H, fill=STRIPE)
                cy = y + CHOICE_ROW_H / 2
                text(ctx, MARGIN_X + 8, cy + 4, f"{q['code']}.", 10.5, bold=True)
                text(ctx, MARGIN_X + 34, cy + 4, q["text"], 10.5)
                bubbles = []
                for k, opt in enumerate(q["options"]):
                    bx = CHOICE_X0 + k * CHOICE_STEP
                    bubble(ctx, bx, cy, str(k + 1))
                    text(ctx, bx + BUBBLE_R + 5, cy + 3.8, opt, 9.5, color=INK)
                    bubbles.append({"option": k + 1, "x": round(bx, 2), "y": round(cy, 2), "r": BUBBLE_R})
                hline(ctx, MARGIN_X, W - MARGIN_X, y + CHOICE_ROW_H)
                q_counter[0] += 1
                questions_out.append(_q(q_counter[0], page_no, q["code"], len(q["options"]),
                                        sec["category"], q["text"], bubbles))
                y += CHOICE_ROW_H
            y += 12
        else:
            labels = scales[sec["scale"]]
            # section header: title + scale labels over columns
            rect(ctx, MARGIN_X, y, W - 2 * MARGIN_X, SECTION_H, fill=(0.90, 0.93, 0.98))
            rect(ctx, MARGIN_X, y, 4, SECTION_H, fill=ACCENT)
            title_lines = wrap(ctx, sec["title"], LIKERT_X0 - MARGIN_X - 50, 11.5)
            for i, ln in enumerate(title_lines[:2]):
                text(ctx, MARGIN_X + 12, y + (21 if len(title_lines) == 1 else 15 + 13 * i), ln, 11.5, bold=True)
            for k, lab in enumerate(labels):
                cx = LIKERT_X0 + k * LIKERT_STEP
                lab_lines = wrap(ctx, lab, LIKERT_STEP - 4, 7.6)
                base = y + SECTION_H / 2 - 4.5 * (len(lab_lines) - 1) + 3
                for j, ln in enumerate(lab_lines):
                    text(ctx, cx, base + 9 * j, ln, 7.6, color=MUTED, align="center")
            y += SECTION_H
            rh = ROW_H[page_no]
            for i, item in enumerate(sec["items"]):
                code = sec["code"] if sec.get("single") else f"{sec['code']}.{i + 1}"
                if i % 2 == 1:
                    rect(ctx, MARGIN_X, y, W - 2 * MARGIN_X, rh, fill=STRIPE)
                cy = y + rh / 2
                text(ctx, MARGIN_X + 8, cy + 3.8, code, 9.5, bold=True, color=MUTED)
                text(ctx, MARGIN_X + 46, cy + 3.8, item, 10.2)
                bubbles = []
                for k in range(len(labels)):
                    bx = LIKERT_X0 + k * LIKERT_STEP
                    bubble(ctx, bx, cy, str(k + 1))
                    bubbles.append({"option": k + 1, "x": round(bx, 2), "y": round(cy, 2), "r": BUBBLE_R})
                hline(ctx, MARGIN_X, W - MARGIN_X, y + rh)
                q_counter[0] += 1
                questions_out.append(_q(q_counter[0], page_no, code, len(labels),
                                        sec["category"], item, bubbles))
                y += rh
            y += 7

    footer = "Katılımınız için teşekkürler." if page_no == 2 else "Lütfen sayfayı çeviriniz →"
    text(ctx, W / 2, H - 52, footer, 10.5, color=MUTED, align="center")
    text(ctx, W / 2, H - 36, "Opticxel · OMR survey form", 8.5, color=LINE, align="center")
    if y > H - 70:
        raise SystemExit(f"Page {page_no} overflows ({y:.0f}px). Shorten the content.")


def _q(idx, page_no, code, n, category, txt, bubbles):
    col = idx + 1  # column B = question 1
    return {
        "question_index": idx, "page_no": page_no, "question_code": code,
        "excel_col": col, "excel_col_letter": get_column_letter(col), "num_options": n,
        "category": category, "question_text": txt, "bubbles": bubbles,
    }


# ----------------------------------------------------------------- Excel template
def build_excel(questions, path):
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET_NAME
    thin = Side(style="thin", color="FF9CA3AF")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    head_font = Font(name="Calibri", bold=True, size=11)
    q_font = Font(name="Calibri", size=10)
    fills = ["FFD9E1F2", "FFE2EFDA"]

    ws["A2"] = "Anket No"
    ws["A2"].font = Font(name="Calibri", bold=True, size=10)
    ws["A2"].alignment = Alignment(text_rotation=90, horizontal="center", vertical="bottom")
    ws.column_dimensions["A"].width = 7
    ws.row_dimensions[1].height = 30
    ws.row_dimensions[2].height = 260

    # category header (merged per section)
    groups, start = [], 0
    for i in range(1, len(questions) + 1):
        if i == len(questions) or questions[i]["category"] != questions[start]["category"]:
            groups.append((start, i - 1))
            start = i
    for g, (a, b) in enumerate(groups):
        fill = PatternFill("solid", fgColor=fills[g % 2])
        c0, c1 = questions[a]["excel_col"], questions[b]["excel_col"]
        cell = ws.cell(1, c0, questions[a]["category"])
        if c1 > c0:
            ws.merge_cells(start_row=1, start_column=c0, end_row=1, end_column=c1)
        cell.font = head_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        for q in questions[a:b + 1]:
            col = q["excel_col"]
            ws.cell(1, col).fill = fill
            ws.cell(1, col).border = border
            c = ws.cell(2, col, f"{q['question_code']}. {q['question_text']}")
            c.font = q_font
            c.fill = fill
            c.border = border
            c.alignment = Alignment(text_rotation=90, wrap_text=True, vertical="bottom", horizontal="center")
            ws.column_dimensions[get_column_letter(col)].width = 5.2
            for r in range(3, EXCEL_ROWS + 3):
                ws.cell(r, col).fill = fill
                ws.cell(r, col).border = border
                ws.cell(r, col).alignment = Alignment(horizontal="center")
    for cell in (ws["A1"], ws["A2"]):
        cell.border = border
    for r in range(3, EXCEL_ROWS + 3):
        ws.cell(r, 1, r - 2).border = border
        ws.cell(r, 1).alignment = Alignment(horizontal="center")

    # one validation per option count (1..n)
    by_n = {}
    for q in questions:
        by_n.setdefault(q["num_options"], []).append(q["excel_col_letter"])
    for n, cols in sorted(by_n.items()):
        dv = DataValidation(type="whole", operator="between", formula1="1", formula2=str(n),
                            allow_blank=True, showErrorMessage=True,
                            errorTitle="Geçersiz değer", error=f"1 ile {n} arasında bir değer girin.")
        dv.sqref = " ".join(f"{c}3:{c}{EXCEL_ROWS + 2}" for c in cols)
        ws.add_data_validation(dv)
    ws.freeze_panes = "B3"
    wb.save(path)


# ----------------------------------------------------------------- main
def main():
    survey = json.loads(DEFINITION.read_text(encoding="utf-8"))
    scales = survey["scales"]
    counter, all_questions = [0], []
    pdf_path = ROOT / "docs" / "survey_form.pdf"
    pdf_path.parent.mkdir(parents=True, exist_ok=True)

    a4_w, a4_h = 595.28, 841.89
    scale = min((a4_w - 30) / W, (a4_h - 30) / H)
    pdf = cairo.PDFSurface(str(pdf_path), a4_w, a4_h)
    pdf_ctx = cairo.Context(pdf)

    for idx, page in enumerate(survey["pages"]):
        page_questions = []
        surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
        draw_page(cairo.Context(surf), idx, page, survey, scales, counter, page_questions)
        buf = np.ndarray((H, W, 4), np.uint8, surf.get_data())[:, :, :3].copy()
        cv2.imwrite(str(TEMPLATES / f"blank_page{idx + 1}.jpg"), buf, [cv2.IMWRITE_JPEG_QUALITY, 95])

        # same drawing, vector, centred on A4
        pdf_ctx.save()
        pdf_ctx.translate((a4_w - W * scale) / 2, (a4_h - H * scale) / 2)
        pdf_ctx.scale(scale, scale)
        draw_page(pdf_ctx, idx, page, survey, scales, [counter[0] - len(page_questions)], [])
        pdf_ctx.restore()
        pdf_ctx.show_page()

        coords = {"page_no": idx + 1, "template_width": W, "template_height": H, "questions": page_questions}
        (TEMPLATES / f"coords_page{idx + 1}.json").write_text(
            json.dumps(coords, ensure_ascii=False, indent=1), encoding="utf-8")
        all_questions += page_questions
    pdf.finish()

    build_excel(all_questions, TEMPLATES / "survey_template.xlsx")
    per_page = [sum(1 for q in all_questions if q["page_no"] == p) for p in (1, 2)]
    print(f"Built form: {len(all_questions)} questions (page 1: {per_page[0]}, page 2: {per_page[1]})")


if __name__ == "__main__":
    main()
