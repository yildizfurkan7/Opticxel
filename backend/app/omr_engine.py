import base64
import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np

from .config import (
    BLANK_PAGE1_PATH,
    BLANK_PAGE2_PATH,
    COORDS_PAGE1_PATH,
    COORDS_PAGE2_PATH,
)
from .schemas import (
    BubbleCoord,
    PageCoordsFile,
    QuestionCoordSpec,
    ScannedQuestionResult,
    ScanPageResponse,
)


class OMREngine:
    """OpenCV OMR engine: aligns a photo to the blank template, normalises lighting and scores every bubble."""

    def __init__(self) -> None:
        if not COORDS_PAGE1_PATH.exists() or not COORDS_PAGE2_PATH.exists():
            raise FileNotFoundError(
                "Survey coordinate files are missing. Run: python scripts/build_survey_form.py"
            )

        self.templates_bgr: Dict[int, np.ndarray] = {}
        self.templates_gray: Dict[int, np.ndarray] = {}
        self.templates_norm: Dict[int, np.ndarray] = {}
        self.templates_sobel: Dict[int, np.ndarray] = {}
        self.coords: Dict[int, PageCoordsFile] = {}
        self.blank_bubble_baselines: Dict[int, Dict[Tuple[int, int], float]] = {}

        # Precomputed SIFT and ORB keypoints/descriptors on clean template grayscale
        self.sift_detector = cv2.SIFT_create(nfeatures=5500)
        self.orb_detector = cv2.ORB_create(nfeatures=4500)
        self.template_sift: Dict[int, Tuple[Any, np.ndarray]] = {}
        self.template_orb: Dict[int, Tuple[Any, np.ndarray]] = {}

        for page_no, img_path, coords_path in [
            (1, BLANK_PAGE1_PATH, COORDS_PAGE1_PATH),
            (2, BLANK_PAGE2_PATH, COORDS_PAGE2_PATH),
        ]:
            bgr = cv2.imread(str(img_path))
            if bgr is None:
                raise FileNotFoundError(f"Template image missing: {img_path}")
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
            norm = self._normalize_illumination(gray)
            self.templates_bgr[page_no] = bgr
            self.templates_gray[page_no] = gray
            self.templates_norm[page_no] = norm
            self.templates_sobel[page_no] = self._compute_sobel_mag(gray)
            raw_json = json.loads(coords_path.read_text(encoding="utf-8"))
            page_coords = PageCoordsFile(**raw_json)
            self.coords[page_no] = page_coords

            h, w = gray.shape
            tpl_mask = np.zeros((h, w), dtype=np.uint8)
            tpl_mask[50 : h - 40, 80 : w - 50] = 255

            kp_s, des_s = self.sift_detector.detectAndCompute(gray, tpl_mask)
            self.template_sift[page_no] = (kp_s, des_s)

            kp_o, des_o = self.orb_detector.detectAndCompute(gray, tpl_mask)
            self.template_orb[page_no] = (kp_o, des_o)

            baselines: Dict[Tuple[int, int], float] = {}
            for q in page_coords.questions:
                for b in q.bubbles:
                    baselines[(q.excel_col, b.option)] = self._raw_disk_darkness(
                        norm, b.x, b.y, b.r, search_rad=1.0
                    )
            self.blank_bubble_baselines[page_no] = baselines

    @staticmethod
    def _normalize_illumination(gray: np.ndarray) -> np.ndarray:
        """
        Applies morphological closing to estimate pure paper background illumination
        (unaffected by dark filled bubbles or table borders) + CLAHE contrast enhancement.
        """
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
        closed = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, kernel)
        paper_bg = cv2.GaussianBlur(closed, (31, 31), 0)
        paper_bg = np.maximum(paper_bg, 15)
        flat = cv2.divide(gray, paper_bg, scale=255.0)
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        return clahe.apply(flat)

    @staticmethod
    def _compute_sobel_mag(gray: np.ndarray) -> np.ndarray:
        clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)
        gx = cv2.Sobel(clahe, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(clahe, cv2.CV_32F, 0, 1, ksize=3)
        return cv2.magnitude(gx, gy)

    def align_to_template(
        self, input_bgr: np.ndarray, page_no: int
    ) -> Tuple[np.ndarray, int, List[List[float]]]:
        """
        Aligns input photo to the blank template for page_no using precomputed template
        SIFT/ORB descriptors, homography + perspective warp, and non-rigid residual grid.
        """
        blank_gray = self.templates_gray[page_no]
        h, w = blank_gray.shape

        ih, iw = input_bgr.shape[:2]
        if iw > ih and h > w:
            input_bgr = cv2.rotate(input_bgr, cv2.ROTATE_90_CLOCKWISE)
            ih, iw = input_bgr.shape[:2]
        if ih > 1600 or iw > 1200:
            scale = min(1280.0 / float(ih), 960.0 / float(iw))
            input_bgr = cv2.resize(
                input_bgr,
                (int(round(iw * scale)), int(round(ih * scale))),
                interpolation=cv2.INTER_AREA,
            )
            ih, iw = input_bgr.shape[:2]

        input_gray = cv2.cvtColor(input_bgr, cv2.COLOR_BGR2GRAY)
        default_quad = [[0.08, 0.05], [0.92, 0.05], [0.92, 0.95], [0.08, 0.95]]

        good_matches = []
        kp1, des1 = self.template_sift[page_no]
        kp2 = None

        try:
            kp2, des2 = self.sift_detector.detectAndCompute(input_gray, None)
            if (
                des1 is not None
                and des2 is not None
                and len(des1) >= 10
                and len(des2) >= 10
            ):
                bf = cv2.BFMatcher(cv2.NORM_L2)
                raw_matches = bf.knnMatch(des2, des1, k=2)
                good_matches = [
                    m for m, n in raw_matches if m.distance < 0.75 * n.distance
                ]
        except Exception:
            good_matches = []

        if len(good_matches) < 25:
            kp1, des1 = self.template_orb[page_no]
            kp2, des2 = self.orb_detector.detectAndCompute(input_gray, None)
            if (
                des1 is not None
                and des2 is not None
                and len(des1) >= 10
                and len(des2) >= 10
            ):
                bf = cv2.BFMatcher(cv2.NORM_HAMMING)
                raw_matches = bf.knnMatch(des2, des1, k=2)
                good_matches = [
                    m for m, n in raw_matches if m.distance < 0.78 * n.distance
                ]

        if len(good_matches) < 12:
            resized = cv2.resize(input_bgr, (w, h), interpolation=cv2.INTER_CUBIC)
            return resized, 0, default_quad

        pts_src = np.float32([kp2[m.queryIdx].pt for m in good_matches]).reshape(
            -1, 1, 2
        )
        pts_dst = np.float32([kp1[m.trainIdx].pt for m in good_matches]).reshape(
            -1, 1, 2
        )

        H, mask = cv2.findHomography(pts_src, pts_dst, cv2.RANSAC, 7.0)
        if H is None:
            resized = cv2.resize(input_bgr, (w, h), interpolation=cv2.INTER_CUBIC)
            return resized, 0, default_quad

        inliers_count = int(mask.sum()) if mask is not None else 0

        detected_quad = default_quad
        try:
            H_inv = np.linalg.inv(H)
            tpl_corners = np.float32(
                [[80, 60], [w - 60, 60], [w - 60, h - 50], [80, h - 50]]
            ).reshape(-1, 1, 2)
            cam_corners = cv2.perspectiveTransform(tpl_corners, H_inv).reshape(-1, 2)
            detected_quad = [
                [
                    round(float(np.clip(pt[0] / float(iw), 0.0, 1.0)), 4),
                    round(float(np.clip(pt[1] / float(ih), 0.0, 1.0)), 4),
                ]
                for pt in cam_corners
            ]
        except Exception:
            pass

        warped_bgr = cv2.warpPerspective(
            input_bgr, H, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
        )

        # Smooth grid-based residual correction for 3D paper curvature
        if mask is not None and inliers_count >= 40:
            inlier_idx = mask.ravel() == 1
            src_in = pts_src[inlier_idx].reshape(-1, 2)
            dst_in = pts_dst[inlier_idx].reshape(-1, 2)
            warped_in = cv2.perspectiveTransform(
                src_in.reshape(-1, 1, 2), H
            ).reshape(-1, 2)
            res = warped_in - dst_in

            valid = (np.abs(res[:, 0]) < 9.0) & (np.abs(res[:, 1]) < 9.0)
            dst_v = dst_in[valid]
            res_v = res[valid]

            if len(dst_v) >= 30:
                grid_rows, grid_cols = 8, 6
                dx_grid = np.zeros((grid_rows, grid_cols), dtype=np.float32)
                dy_grid = np.zeros((grid_rows, grid_cols), dtype=np.float32)
                cell_h = h / float(grid_rows)
                cell_w = w / float(grid_cols)

                for gr in range(grid_rows):
                    cy_cell = (gr + 0.5) * cell_h
                    for gc in range(grid_cols):
                        cx_cell = (gc + 0.5) * cell_w
                        dists = np.hypot(dst_v[:, 0] - cx_cell, dst_v[:, 1] - cy_cell)
                        near_mask = dists < 220.0
                        if np.sum(near_mask) >= 5:
                            weights = np.exp(-0.5 * (dists[near_mask] / 95.0) ** 2)
                            w_sum = float(np.sum(weights))
                            dx_grid[gr, gc] = float(
                                np.sum(weights * res_v[near_mask, 0]) / w_sum
                            )
                            dy_grid[gr, gc] = float(
                                np.sum(weights * res_v[near_mask, 1]) / w_sum
                            )

                dx_full = cv2.resize(dx_grid, (w, h), interpolation=cv2.INTER_CUBIC)
                dy_full = cv2.resize(dy_grid, (w, h), interpolation=cv2.INTER_CUBIC)
                gx, gy = np.meshgrid(
                    np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)
                )
                warped_bgr = cv2.remap(
                    warped_bgr,
                    gx + dx_full,
                    gy + dy_full,
                    interpolation=cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_REPLICATE,
                )

        return warped_bgr, inliers_count, detected_quad

    def _compute_local_offsets(
        self, page_no: int, warped_gray: np.ndarray, questions: List[QuestionCoordSpec]
    ) -> Dict[int, Tuple[float, float]]:
        """
        Computes local (dx, dy) sub-block refinement for each question using Sobel gradient
        template matching on its section block so paper corner curl is eliminated.
        """
        sb_blank = self.templates_sobel[page_no]
        sb_warp = self._compute_sobel_mag(warped_gray)
        h, w = sb_blank.shape

        groups: Dict[str, List[QuestionCoordSpec]] = {}
        for q in questions:
            prefix = q.question_code.split(".")[0]
            p_num = int(prefix)
            if p_num <= 5:
                g_key = "demo_1_5"
            elif p_num <= 10:
                g_key = "demo_6_10"
            elif p_num <= 15:
                g_key = "demo_11_15"
            else:
                sub_idx = (
                    int(q.question_code.split(".")[1])
                    if "." in q.question_code
                    else 1
                )
                band = (sub_idx - 1) // 3
                g_key = f"q_{prefix}_b{band}"
            groups.setdefault(g_key, []).append(q)

        offsets_by_col: Dict[int, Tuple[float, float]] = {}
        max_shift = 11

        for g_key, q_list in groups.items():
            all_x = [b.x for q in q_list for b in q.bubbles]
            all_y = [b.y for q in q_list for b in q.bubbles]
            x0 = max(max_shift + 2, int(round(min(all_x))) - 18)
            x1 = min(w - max_shift - 2, int(round(max(all_x))) + 18)
            y0 = max(max_shift + 2, int(round(min(all_y))) - 12)
            y1 = min(h - max_shift - 2, int(round(max(all_y))) + 12)

            dx_val, dy_val = 0.0, 0.0
            if x1 - x0 >= 30 and y1 - y0 >= 16:
                tpl = sb_blank[y0:y1, x0:x1]
                search = sb_warp[
                    y0 - max_shift : y1 + max_shift, x0 - max_shift : x1 + max_shift
                ]
                res = cv2.matchTemplate(search, tpl, cv2.TM_CCOEFF_NORMED)
                _, max_corr, _, max_loc = cv2.minMaxLoc(res)
                if max_corr >= 0.22:
                    dx_val = float(max_loc[0] - max_shift)
                    dy_val = float(max_loc[1] - max_shift)

            for q in q_list:
                offsets_by_col[q.excel_col] = (dx_val, dy_val)

        return offsets_by_col

    @staticmethod
    def _raw_disk_darkness(
        norm_img: np.ndarray,
        bx: float,
        by: float,
        br: float,
        search_rad: float = 2.5,
    ) -> float:
        """
        Measures peak relative darkness inside a disk of radius 0.80*br around (bx, by).
        """
        h, w = norm_img.shape
        r_inner = max(5.0, br * 0.80)
        pad = int(np.ceil(br + search_rad + 4))
        cx_i, cy_i = int(round(bx)), int(round(by))

        x0, x1 = max(0, cx_i - pad), min(w, cx_i + pad + 1)
        y0, y1 = max(0, cy_i - pad), min(h, cy_i + pad + 1)
        if x1 <= x0 or y1 <= y0:
            return 0.0

        patch = norm_img[y0:y1, x0:x1].astype(np.float32)
        yy, xx = np.mgrid[y0:y1, x0:x1]

        dist_c = np.hypot(xx - bx, yy - by)
        outer = (dist_c >= br + 1.5) & (dist_c <= br + 5.5)
        local_bg = float(np.percentile(patch[outer], 75)) if np.any(outer) else 245.0
        local_bg = max(local_bg, 150.0)

        steps = (
            [-search_rad, -search_rad / 2.0, 0.0, search_rad / 2.0, search_rad]
            if search_rad > 0
            else [0.0]
        )
        best = 0.0
        for dx in steps:
            for dy in steps:
                m = np.hypot(xx - (bx + dx), yy - (by + dy)) <= r_inner
                if not np.any(m):
                    continue
                rel = np.clip((local_bg - patch[m]) / local_bg, 0.0, 1.0)
                sc = 0.55 * float(np.mean(rel)) + 0.45 * float(np.mean(rel > 0.25))
                if sc > best:
                    best = sc
        return best

    def _compute_bubble_score(
        self,
        page_no: int,
        excel_col: int,
        option: int,
        norm_filled: np.ndarray,
        bx: float,
        by: float,
        br: float,
    ) -> float:
        """
        Computes template-subtracted net fill ratio in [0.0, 1.0].
        """
        sb = self.blank_bubble_baselines[page_no].get((excel_col, option), 0.35)
        sf = self._raw_disk_darkness(norm_filled, bx, by, br, search_rad=2.5)
        net = max(0.0, sf - sb)
        scaled = min(1.0, net * 3.0)
        return round(float(scaled), 4)

    def _auto_recover_question(
        self,
        page_no: int,
        q_spec: QuestionCoordSpec,
        norm_filled: np.ndarray,
        aligned_gray: np.ndarray,
        dx: float,
        dy: float,
        initial_res: ScannedQuestionResult,
    ) -> ScannedQuestionResult:
        """
        Secondary adaptive recovery pass for questions that initially scored low_confidence
        due to shadow, slight lens curvature at the bottom of the screen, or off-center marks.
        Never overrides double_mark or truly blank pages.
        """
        if initial_res.review_reason == "double_mark":
            return initial_res

        # Use wider search radius (4.5px at bottom of page, 4.0px elsewhere)
        mean_y = float(np.mean([b.y for b in q_spec.bubbles]))
        wide_rad = 4.5 if mean_y > 880.0 else 4.0

        recovered_scores: Dict[int, float] = {}
        for b in q_spec.bubbles:
            sb = self.blank_bubble_baselines[page_no].get(
                (q_spec.excel_col, b.option), 0.35
            )
            sf_wide = self._raw_disk_darkness(
                norm_filled, b.x + dx, b.y + dy, b.r, search_rad=wide_rad
            )
            net = max(0.0, sf_wide - sb)
            recovered_scores[b.option] = round(float(min(1.0, net * 3.2)), 4)

        vals = sorted(recovered_scores.items(), key=lambda kv: -kv[1])
        best_opt, best_sc = vals[0]
        second_opt, second_sc = vals[1] if len(vals) > 1 else (0, 0.0)
        other_vals = [v for _, v in vals[1:]]
        med_other = float(np.median(other_vals)) if other_vals else 0.0

        # If wide-search recovery clearly isolates a single mark above the other options:
        if (
            best_sc >= 0.15
            and (best_sc - second_sc) >= 0.11
            and second_sc <= 0.12
            and (best_sc - med_other) >= 0.13
        ):
            new_conf = round(
                float(np.clip(0.78 + (best_sc - second_sc) * 0.5, 0.78, 0.94)), 3
            )
            return ScannedQuestionResult(
                question_index=q_spec.question_index,
                page_no=q_spec.page_no,
                question_code=q_spec.question_code,
                excel_col=q_spec.excel_col,
                excel_col_letter=q_spec.excel_col_letter,
                num_options=q_spec.num_options,
                category=q_spec.category,
                question_text=q_spec.question_text,
                selected_option=best_opt,
                confidence=new_conf,
                needs_review=False,
                review_reason=None,
                auto_corrected=True,
                option_scores=recovered_scores,
            )

        return initial_res

    def evaluate_question(
        self,
        q_spec: QuestionCoordSpec,
        raw_scores: Dict[int, float],
    ) -> ScannedQuestionResult:
        """
        Applies decision mechanism and confidence scoring across a question's options.
        Flags blank, double-marked, or ambiguous responses with needs_review=True.
        """
        vals = sorted(raw_scores.items(), key=lambda kv: -kv[1])
        best_opt, best_score = vals[0]
        second_opt, second_score = vals[1] if len(vals) > 1 else (0, 0.0)

        asc_scores = sorted(raw_scores.values())
        half_n = max(1, len(asc_scores) // 2)
        baseline = float(np.mean(asc_scores[:half_n]))

        net_best = max(0.0, best_score - baseline)
        net_second = max(0.0, second_score - baseline)
        gap = best_score - second_score

        BLANK_THRESHOLD = 0.14
        LOW_CONF_THRESHOLD = 0.22
        DOUBLE_MARK_THRESHOLD = 0.28
        MIN_CLEAR_GAP = 0.12

        selected_option: Optional[int] = best_opt
        needs_review = False
        review_reason: Optional[str] = None

        if best_score < BLANK_THRESHOLD or net_best < 0.11:
            selected_option = None
            needs_review = True
            review_reason = "blank"
            confidence = round(
                float(np.clip(1.0 - (best_score / BLANK_THRESHOLD), 0.20, 0.70)), 3
            )
        elif net_second >= DOUBLE_MARK_THRESHOLD or (
            second_score >= 0.25 and gap < MIN_CLEAR_GAP
        ):
            selected_option = best_opt
            needs_review = True
            review_reason = "double_mark"
            ratio = gap / max(best_score, 0.01)
            confidence = round(float(np.clip(0.35 + 0.45 * ratio, 0.25, 0.74)), 3)
        elif best_score < LOW_CONF_THRESHOLD or gap < MIN_CLEAR_GAP:
            selected_option = best_opt
            needs_review = True
            review_reason = "low_confidence"
            confidence = round(
                float(
                    np.clip(
                        0.45 + 0.30 * (best_score / LOW_CONF_THRESHOLD), 0.45, 0.74
                    )
                ),
                3,
            )
        else:
            selected_option = best_opt
            snr = gap / max(best_score, 0.01)
            strength = min(1.0, best_score / 0.75)
            confidence = round(
                float(np.clip(0.58 + 0.22 * snr + 0.20 * strength, 0.76, 0.99)), 3
            )

        return ScannedQuestionResult(
            question_index=q_spec.question_index,
            page_no=q_spec.page_no,
            question_code=q_spec.question_code,
            excel_col=q_spec.excel_col,
            excel_col_letter=q_spec.excel_col_letter,
            num_options=q_spec.num_options,
            category=q_spec.category,
            question_text=q_spec.question_text,
            selected_option=selected_option,
            confidence=confidence,
            needs_review=needs_review,
            review_reason=review_reason,
            auto_corrected=False,
            option_scores=raw_scores,
        )

    def render_preview(
        self,
        aligned_bgr: np.ndarray,
        page_coords: PageCoordsFile,
        results: List[ScannedQuestionResult],
        offsets_by_col: Optional[Dict[int, Tuple[float, float]]] = None,
    ) -> Tuple[np.ndarray, str]:
        vis = aligned_bgr.copy()
        res_by_col = {r.excel_col: r for r in results}
        offsets_by_col = offsets_by_col or {}

        for q_spec in page_coords.questions:
            res = res_by_col[q_spec.excel_col]
            dx, dy = offsets_by_col.get(q_spec.excel_col, (0.0, 0.0))
            bubble_map = {b.option: b for b in q_spec.bubbles}

            if not res.needs_review and res.selected_option is not None:
                b = bubble_map[res.selected_option]
                cx = int(round(b.x + dx))
                cy = int(round(b.y + dy))
                r = int(round(b.r)) + 2
                cv2.circle(vis, (cx, cy), r, (0, 210, 0), 2, cv2.LINE_AA)
            else:
                sorted_opts = sorted(
                    res.option_scores.items(), key=lambda kv: -kv[1]
                )
                top_opts = [opt for opt, _ in sorted_opts[:2]]
                for b in q_spec.bubbles:
                    cx = int(round(b.x + dx))
                    cy = int(round(b.y + dy))
                    r = int(round(b.r)) + 2
                    if res.selected_option == b.option:
                        cv2.circle(vis, (cx, cy), r, (0, 180, 255), 2, cv2.LINE_AA)
                    elif res.review_reason == "double_mark" and b.option in top_opts:
                        cv2.circle(vis, (cx, cy), r, (0, 0, 255), 2, cv2.LINE_AA)
                    elif res.review_reason in ("blank", "low_confidence"):
                        cv2.circle(vis, (cx, cy), r - 1, (0, 0, 230), 1, cv2.LINE_AA)

                fb = q_spec.bubbles[0]
                cv2.putText(
                    vis,
                    f"!{q_spec.question_code}",
                    (max(4, int(round(fb.x + dx)) - 34), int(round(fb.y + dy)) + 4),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.35,
                    (0, 0, 240),
                    1,
                    cv2.LINE_AA,
                )

        ok, buf = cv2.imencode(".jpg", vis, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
        if not ok:
            raise RuntimeError("Failed to encode preview image to JPEG")
        b64_str = base64.b64encode(buf.tobytes()).decode("ascii")
        return vis, b64_str

    def scan_page(
        self, image_bytes_or_bgr: bytes | np.ndarray, page_no: int
    ) -> ScanPageResponse:
        t0 = time.perf_counter()
        if page_no not in (1, 2):
            raise ValueError("page_no must be 1 or 2")

        if isinstance(image_bytes_or_bgr, (bytes, bytearray)):
            arr = np.frombuffer(image_bytes_or_bgr, dtype=np.uint8)
            input_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if input_bgr is None:
                raise ValueError(
                    "Görüntü okunamadı. Lütfen geçerli bir JPEG/PNG fotoğraf gönderin."
                )
        else:
            input_bgr = image_bytes_or_bgr

        h, w = input_bgr.shape[:2]
        if min(h, w) < 300:
            raise ValueError(
                f"Görüntü çözünürlüğü çok düşük ({w}x{h}). En az 300 px gerekli."
            )

        raw_gray = cv2.cvtColor(input_bgr, cv2.COLOR_BGR2GRAY)
        sharpness = round(float(cv2.Laplacian(raw_gray, cv2.CV_64F).var()), 1)
        brightness = round(float(np.mean(raw_gray)), 1)

        aligned_bgr, inliers, detected_quad = self.align_to_template(
            input_bgr, page_no
        )
        aligned_gray = cv2.cvtColor(aligned_bgr, cv2.COLOR_BGR2GRAY)
        norm_filled = self._normalize_illumination(aligned_gray)
        page_coords = self.coords[page_no]

        offsets_by_col = self._compute_local_offsets(
            page_no, aligned_gray, page_coords.questions
        )

        results: List[ScannedQuestionResult] = []
        needs_review_codes: List[str] = []
        auto_corrected_count = 0

        for q_spec in page_coords.questions:
            dx, dy = offsets_by_col.get(q_spec.excel_col, (0.0, 0.0))
            raw_scores: Dict[int, float] = {}
            for b in q_spec.bubbles:
                score = self._compute_bubble_score(
                    page_no=page_no,
                    excel_col=q_spec.excel_col,
                    option=b.option,
                    norm_filled=norm_filled,
                    bx=b.x + dx,
                    by=b.y + dy,
                    br=b.r,
                )
                raw_scores[b.option] = score

            q_res = self.evaluate_question(q_spec, raw_scores)
            if q_res.needs_review and q_res.review_reason in ("low_confidence", "blank"):
                q_res = self._auto_recover_question(
                    page_no=page_no,
                    q_spec=q_spec,
                    norm_filled=norm_filled,
                    aligned_gray=aligned_gray,
                    dx=dx,
                    dy=dy,
                    initial_res=q_res,
                )
                if q_res.auto_corrected:
                    auto_corrected_count += 1

            results.append(q_res)
            if q_res.needs_review:
                needs_review_codes.append(q_res.question_code)

        confident_count = len(results) - len(needs_review_codes)
        is_aligned = inliers >= 40

        if not is_aligned:
            quality_status = "misaligned"
        elif brightness < 42.0:
            quality_status = "low_light"
        elif sharpness < 32.0:
            quality_status = "blurry"
        else:
            quality_status = "locked"

        _, b64_preview = self.render_preview(
            aligned_bgr, page_coords, results, offsets_by_col
        )
        elapsed_ms = int(round((time.perf_counter() - t0) * 1000))

        return ScanPageResponse(
            page_no=page_no,
            total_questions=len(results),
            confident_count=confident_count,
            needs_review_count=len(needs_review_codes),
            needs_review_codes=needs_review_codes,
            auto_corrected_count=auto_corrected_count,
            is_aligned=is_aligned,
            quality_status=quality_status,
            guidance_message="",
            sharpness_score=sharpness,
            brightness_score=brightness,
            detected_quad=detected_quad,
            results=results,
            preview_image_base64=b64_preview,
            alignment_inliers=inliers,
            processing_ms=elapsed_ms,
        )
