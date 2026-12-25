"""Product cutout: a raw mask from a provider, then edge refinement in code.

Providers (CUTOUT_PROVIDER):
- "rembg": a local open-source segmentation model (rembg + onnxruntime, CUTOUT_MODEL, default
  isnet-general-use). Installed with `uv sync --extra cutout`; the model file (about 170 MB) is downloaded
  once on first use into ~/.u2net. Runs on the CPU, no image leaves the machine.
- "basic": code only. Estimates the background color from the photo's border and keys it out. Good for a
  product on a plain, evenly lit background; used in tests and as the fallback when rembg is not installed.

Before the model: a screenshot (a post with its header text, flat bars around the photo) is trimmed to the
photo itself, so the model never sees the page around it (photo_area). When the product is small in the photo,
the model runs a second time on a box around it, so it sees the product big.

Refinement (always, whatever the provider): thin-sliver removal (a hand edge, a strap, a streak of another
object glued to the outline), small-island removal, small-hole filling, edge smoothing,
a 1 to 2 px feather, color decontamination of the old background at the edge (no colored fringe), and a
conservative path for semi-transparent parts (steam, glass, sauces): where the raw mask is soft over a
large area the raw alpha is kept and the cutout is flagged low confidence.

The original photo is never changed. Pixels are never logged.
"""

import logging
import os
from dataclasses import dataclass, field
from functools import lru_cache

import cv2
import numpy as np

from app.core.config import get_settings

log = logging.getLogger("nexa.cutout")

MAX_SIDE = 2048
SOFT_LO, SOFT_HI = 25, 230  # raw alpha in this range is "soft" (unsure or semi-transparent)
SOFT_SHARE_LOW_CONF = 0.12  # soft pixels / object area above this means an unstable mask
MIN_OBJECT_SHARE = 0.02  # an object under 2% of the photo is a failed cutout
MAX_OBJECT_SHARE = 0.97  # nothing removed: the background was not found
ISLAND_KEEP = 0.03  # keep extra components larger than 3% of the main one
HOLE_FILL = 0.004  # fill enclosed holes smaller than this share of the object


class CutoutUnavailable(Exception):
    pass


@dataclass
class Cutout:
    rgba: np.ndarray  # HxWx4 uint8, decontaminated colors + refined alpha
    raw_alpha: np.ndarray  # HxW uint8, the provider's mask before refinement
    confidence: float
    flags: list[str] = field(default_factory=list)
    provider: str = "basic"


# ---------- providers ----------


def _basic_mask(rgb: np.ndarray) -> np.ndarray:
    """Keys out a plain background: distance in Lab to the border's median color, with a soft ramp."""
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    b = max(2, min(h, w) // 40)
    border = np.concatenate([lab[:b].reshape(-1, 3), lab[-b:].reshape(-1, 3), lab[:, :b].reshape(-1, 3),
                             lab[:, -b:].reshape(-1, 3)])  # fmt: skip
    bg = np.median(border, axis=0)
    spread = float(np.percentile(np.linalg.norm(border - bg, axis=1), 90))
    d = np.linalg.norm(lab - bg, axis=2)
    lo = max(8.0, spread * 1.5)
    hi = lo + 14.0
    a = np.clip((d - lo) / (hi - lo), 0, 1)
    return (a * 255).astype(np.uint8)


@lru_cache(maxsize=2)
def _rembg_session(model: str):
    try:
        from rembg import new_session
    except ImportError as e:  # the optional extra is not installed
        raise CutoutUnavailable("rembg_not_installed") from e
    return new_session(model)


AUTO_MODELS = ("birefnet-general-lite", "isnet-general-use")  # tried in this order by CUTOUT_MODEL=auto


def _model_on_disk(model: str) -> bool:
    """True when the model file was already downloaded (auto mode never starts a download by itself)."""
    from rembg.sessions import sessions_class

    for cls in sessions_class:
        if cls.name() == model:
            d = cls.model_dir()
            return os.path.isdir(d) and any(f.endswith(".onnx") for f in os.listdir(d))
    return False


def _rembg_one(rgb: np.ndarray, model: str) -> np.ndarray:
    from PIL import Image
    from rembg import remove

    mask = remove(Image.fromarray(rgb), session=_rembg_session(model), only_mask=True, post_process_mask=False)
    return np.asarray(mask.convert("L"), dtype=np.uint8)


def mask_score(rgb: np.ndarray, raw: np.ndarray) -> float:
    """How trustworthy a mask looks, without a model: a decisive mask (few unsure pixels), one main object,
    not glued to the photo's frame (that usually means background things came along), and an outline that
    sits on real edges of the photo. Higher is better (about 0..1)."""
    hard = raw >= 128
    area = float(hard.sum())
    h, w = raw.shape
    if area < 0.01 * h * w or area > 0.97 * h * w:
        return 0.0
    near = cv2.dilate(hard.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    soft = float(((raw > SOFT_LO) & (raw < SOFT_HI) & near).sum()) / area
    n, _, stats, _ = cv2.connectedComponentsWithStats(hard.astype(np.uint8), connectivity=8)
    areas = sorted(stats[1:, cv2.CC_STAT_AREA], reverse=True)
    extra = sum(areas[1:]) / area if len(areas) > 1 else 0.0
    b = max(2, min(h, w) // 100)
    frame = np.zeros_like(hard)
    frame[:b], frame[-b:], frame[:, :b], frame[:, -b:] = True, True, True, True
    touch = float((hard & frame).sum()) / float(frame.sum())
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    grad = cv2.magnitude(cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3))
    edge = hard.astype(np.uint8) - cv2.erode(hard.astype(np.uint8), np.ones((3, 3), np.uint8))
    on_edges = float(np.mean(grad[edge > 0])) / (float(np.percentile(grad, 90)) + 1e-3) if edge.any() else 0.0
    score = 0.45 * min(1.0, on_edges) + 0.25 * (1 - min(1.0, soft * 4)) + 0.15 * (1 - min(1.0, extra * 5))
    score += 0.15 * (1 - min(1.0, touch * 3))
    return round(score, 4)


def _rembg_mask(rgb: np.ndarray, only: str | None = None) -> tuple[np.ndarray, str]:
    model = only or get_settings().cutout_model
    if model != "auto":
        return _rembg_one(rgb, model), model
    models = [m for m in AUTO_MODELS if _model_on_disk(m)] or [AUTO_MODELS[-1]]
    best: tuple[float, np.ndarray, str] | None = None
    for i, m in enumerate(models):
        raw = _rembg_one(rgb, m)
        score = mask_score(rgb, raw) + (0.02 if i == 0 else 0.0)  # a small tie-break for the stronger model
        log.info("cutout: model %s scored %.3f", m, score)
        if best is None or score > best[0]:
            best = (score, raw, m)
    return best[1], best[2]


def provider_name() -> str:
    name = get_settings().cutout_provider
    if name == "rembg":
        try:
            import rembg  # noqa: F401
        except ImportError:
            return "basic"
    return name if name in ("rembg", "basic") else "basic"


def _flat_share(lines: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For each row of pixels: the share close to that row's median color (1.0 = one flat color), and that color."""
    med = np.median(lines, axis=1, keepdims=True)
    share = (np.abs(lines.astype(np.int16) - med.astype(np.int16)).max(axis=2) <= 10).mean(axis=1)
    return share, med[:, 0, :].astype(np.int16)


def _gaps(std: np.ndarray, n: int) -> list[tuple[int, int]]:
    """Thin runs of perfectly flat lines inside an image (the gaps of a grid of posts): flat along their whole
    length, at most 2.5% of the size wide, busy on both sides, and not near the edges."""
    flat = std < 4
    runs, i = [], int(0.08 * n)
    while i < n - int(0.08 * n):
        if flat[i]:
            j = i
            while j + 1 < n and flat[j + 1]:
                j += 1
            near = (std[max(0, i - 4)], std[min(n - 1, j + 4)])
            if j - i + 1 <= max(2, 0.025 * n) and min(near) > 15:
                runs.append((i, j + 1))
            i = j + 1
        else:
            i += 1
    return runs


def main_panel(rgb: np.ndarray) -> tuple[int, int, int, int]:
    """A screenshot of several posts in a grid (an album or a profile grid): the biggest whole panel, so a model
    copies one design and not the grid. The whole image when there is no grid. Returns (x0, y0, x1, y1)."""
    h, w = rgb.shape[:2]
    a = rgb.astype(np.int16)
    cols = _gaps(a.std(axis=0).mean(axis=1), w)
    rows = _gaps(a.std(axis=1).mean(axis=1), h)
    if not cols and not rows:
        return (0, 0, w, h)
    xs = [0, *[c for g in cols for c in g], w]
    ys = [0, *[r for g in rows for r in g], h]
    cells = [(xs[i], ys[j], xs[i + 1], ys[j + 1]) for i in range(0, len(xs) - 1, 2) for j in range(0, len(ys) - 1, 2)]
    best = max(cells, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    if (best[2] - best[0]) * (best[3] - best[1]) < 0.12 * w * h:
        return (0, 0, w, h)
    return best


def design_area(rgb: np.ndarray) -> tuple[int, int, int, int]:
    """The one design inside an old post screenshot: its main panel (when it is a grid), then the photo inside it
    without the page's bars or header. Returns (x0, y0, x1, y1) in the screenshot."""
    x0, y0, x1, y1 = main_panel(rgb)
    px0, py0, px1, py1 = photo_area(rgb[y0:y1, x0:x1])
    return (x0 + px0, y0 + py0, x0 + px1, y0 + py1)


def photo_area(rgb: np.ndarray) -> tuple[int, int, int, int]:
    """The photo inside a screenshot: rows and columns at the edges that are mostly one flat color (a post's
    header with its text, letterbox bars) are trimmed. Never more than 40% from one side; a product's own rows
    are never flat, so the product is never cut. Returns (x0, y0, x1, y1)."""
    h, w = rgb.shape[:2]
    small = max(1, max(h, w) // 600)
    view = rgb[::small, ::small]

    def ends(lines: np.ndarray) -> tuple[int, int]:
        share, color = _flat_share(lines)
        n = len(share)

        def bar(i: int, prev: int, edge: int) -> bool:
            # Mostly flat and the same color as the line before (one bar, not the product); a thin border line
            # (1 to 3 px at the very edge, any color) is allowed.
            if share[i] <= 0.6:
                return False
            return abs(i - edge) < 3 or int(np.abs(color[i] - color[prev]).max()) <= 18

        a = 0
        while a < n * 0.4 and bar(a, max(0, a - 1), 0):
            a += 1
        b = n
        while b > n * 0.6 and bar(b - 1, min(n - 1, b), n - 1):
            b -= 1
        ref_a, ref_b = max(0, a - 1), min(n - 1, b)

        def photo_starts(i0: int, i1: int, edge: int) -> bool:
            # Right after a real bar the photo starts: busy (not one flat color) and not the bar's color. A product
            # on a plain background fails this (the background goes on past the "bar"), so it is never trimmed.
            band = lines[i0:i1].reshape(-1, 3).astype(np.int16)
            same = float((np.abs(band - color[edge]).max(axis=1) <= 18).mean())
            return same < 0.35 and float(share[i0:i1].mean()) < 0.45

        step = max(2, n // 80)
        if a and not photo_starts(a, min(n, a + step), ref_a):
            a = 0
        if b < n and not photo_starts(max(0, b - step), b, ref_b):
            b = n
        return a, b

    y0, y1 = ends(view)
    x0, x1 = ends(view.transpose(1, 0, 2))
    x0, x1, y0, y1 = x0 * small, min(w, x1 * small), y0 * small, min(h, y1 * small)
    if (x1 - x0) * (y1 - y0) < 0.3 * h * w:  # trimming that much means the photo itself is plain: keep it all
        return 0, 0, w, h
    return x0, y0, x1, y1


def _in_frame(rgb: np.ndarray, x0: int, y0: int, x1: int, y1: int, provider: str | None,
              only: str | None = None) -> tuple[np.ndarray, str]:  # fmt: skip
    h, w = rgb.shape[:2]
    part, name = _raw_mask_whole(np.ascontiguousarray(rgb[y0:y1, x0:x1]), provider, only)
    raw = np.zeros((h, w), np.uint8)
    raw[y0:y1, x0:x1] = part
    return raw, name


def raw_mask(rgb: np.ndarray, provider: str | None = None) -> tuple[np.ndarray, str]:
    """The model's mask, looking only at the photo (not the page around it); when the product turns out small,
    once more on a box around it."""
    h, w = rgb.shape[:2]
    x0, y0, x1, y1 = photo_area(rgb)
    raw, name = _in_frame(rgb, x0, y0, x1, y1, provider)
    if (x0, y0, x1, y1) != (0, 0, w, h) and _touches_trim(raw >= 128, x0, y0, x1, y1, w, h):
        # The product runs into a trimmed side (a bottle's cap on a white page): the trim was wrong, use it all.
        raw, name = _in_frame(rgb, 0, 0, w, h, provider)
    core = _core(raw >= 128)
    if core is not None and name != "basic":
        bx0, by0, bx1, by1 = core
        if (bx1 - bx0) * (by1 - by0) < 0.3 * (x1 - x0) * (y1 - y0):
            mx, my = int((bx1 - bx0) * 0.12), int((by1 - by0) * 0.12)
            box = max(x0, bx0 - mx), max(y0, by0 - my), min(x1, bx1 + mx), min(y1, by1 + my)
            if box[2] - box[0] >= 32 and box[3] - box[1] >= 32:
                # Only the model that won the first pass runs again (half the time and memory).
                try:
                    again, _ = _in_frame(rgb, *box, provider, only=_model_of(name))
                except Exception:  # noqa: BLE001 - the first pass is still a good mask
                    log.info("cutout: the second, closer pass failed; keeping the first")
                    again = np.zeros_like(raw)
                if (again >= 128).sum() > 0.5 * (raw >= 128).sum():
                    raw = again
    return raw, name


def _touches_trim(hard: np.ndarray, x0: int, y0: int, x1: int, y1: int, w: int, h: int) -> bool:
    edges = []
    if y0 > 0:
        edges.append(hard[y0 : y0 + 2, x0:x1])
    if y1 < h:
        edges.append(hard[y1 - 2 : y1, x0:x1])
    if x0 > 0:
        edges.append(hard[y0:y1, x0 : x0 + 2])
    if x1 < w:
        edges.append(hard[y0:y1, x1 - 2 : x1])
    return any(int(e.sum()) > 6 for e in edges)


def _core(hard: np.ndarray) -> tuple[int, int, int, int] | None:
    """Bounding box of the main object (thin parts removed), or None when there is none."""
    if hard.sum() < 64:
        return None
    n, labels, stats, _ = cv2.connectedComponentsWithStats(hard.astype(np.uint8), connectivity=8)
    if n <= 1:
        return None
    i = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    x, y, bw, bh, _ = stats[i]
    return int(x), int(y), int(x + bw), int(y + bh)


def _model_of(name: str) -> str | None:
    short = name.split(":", 1)[1] if ":" in name else ""
    return next((m for m in AUTO_MODELS if m.split("-")[0] == short), None)


def _raw_mask_whole(rgb: np.ndarray, provider: str | None = None, only: str | None = None) -> tuple[np.ndarray, str]:
    name = provider or provider_name()
    if name == "rembg":
        try:
            raw, model = _rembg_mask(rgb, only)
            return raw, f"rembg:{model.split('-')[0]}"
        except CutoutUnavailable:
            log.info("cutout: rembg unavailable, using the basic cutout")
    return _basic_mask(rgb), "basic"


# ---------- refinement ----------


def _largest_components(binary: np.ndarray) -> np.ndarray:
    n, labels, stats, _ = cv2.connectedComponentsWithStats(binary.astype(np.uint8), connectivity=8)
    if n <= 1:
        return binary
    areas = stats[1:, cv2.CC_STAT_AREA]
    main = areas.max()
    keep = [i + 1 for i, a in enumerate(areas) if a >= max(main * ISLAND_KEEP, 16)]
    return np.isin(labels, keep)


def _drop_slivers(binary: np.ndarray) -> np.ndarray:
    """Thin parts glued to the product's outline (the edge of a hand, a strap, a streak of another object, a
    shadow line) go: an opening sized to the object finds the solid body, and only what lies close to that body
    is kept, so the product's own outline detail stays."""
    area = float(binary.sum())
    r = max(2, round(0.012 * area**0.5))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    body = cv2.morphologyEx(binary.astype(np.uint8), cv2.MORPH_OPEN, k) > 0
    if body.sum() < 0.6 * area:  # a thin product (a pen, a necklace): leave it alone
        return binary
    body = _largest_components(body)
    near = cv2.dilate(body.astype(np.uint8), k) > 0
    return binary & near


def _fill_small_holes(binary: np.ndarray) -> np.ndarray:
    inv = (~binary).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    h, w = binary.shape
    limit = binary.sum() * HOLE_FILL
    out = binary.copy()
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        touches = x == 0 or y == 0 or x + bw == w or y + bh == h
        if not touches and area <= limit:  # an enclosed hole, small: noise inside the product
            out[labels == i] = True
    return out


def _smooth(binary: np.ndarray, radius: int) -> np.ndarray:
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    m = binary.astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, k)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k)
    m = cv2.GaussianBlur(m, (0, 0), radius)  # rounds jagged steps, then back to a clean edge
    return m >= 128


def _feather(binary: np.ndarray, px: float) -> np.ndarray:
    m = binary.astype(np.float32)
    if px > 0:
        m = cv2.GaussianBlur(m, (0, 0), px)
    return m


def decontaminate(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Removes the old background's color from edge pixels.

    For partly transparent pixels C = a*F + (1-a)*B, so F = (C - (1-a)*B) / a, with B the local background
    color (from nearby pixels the mask removed). Opaque pixels within 2 px of the edge are pulled toward the
    nearby interior color, which removes the thin colored ring a segmentation mask leaves behind.
    """
    img = rgb.astype(np.float32)
    a = alpha.astype(np.float32) / 255.0
    bgw = (a < 0.05).astype(np.float32)
    fgw = (a > 0.98).astype(np.float32)

    def local_mean(weights: np.ndarray, sigma: float) -> np.ndarray:
        num = cv2.GaussianBlur(img * weights[..., None], (0, 0), sigma)
        den = cv2.GaussianBlur(weights, (0, 0), sigma)[..., None]
        return num / np.maximum(den, 1e-4), den[..., 0]

    bg, bg_den = local_mean(bgw, 6)
    fg, fg_den = local_mean(fgw, 3)
    out = img.copy()
    edge = (a > 0.02) & (a < 0.98) & (bg_den > 1e-3)
    ae = np.maximum(a[edge], 0.2)[..., None]
    est = (img[edge] - (1 - ae) * bg[edge]) / ae
    # Blend toward the interior color where the estimate is unreliable (small alpha).
    w = np.clip((a[edge] - 0.2) / 0.6, 0, 1)[..., None]
    out[edge] = np.clip(w * est + (1 - w) * fg[edge], 0, 255)
    ring = (a >= 0.98) & (cv2.erode((a >= 0.98).astype(np.uint8), np.ones((5, 5), np.uint8)) == 0)
    ring &= fg_den > 1e-3
    out[ring] = 0.5 * img[ring] + 0.5 * fg[ring]
    return out.astype(np.uint8)


def refine(
    rgb: np.ndarray, raw: np.ndarray, feather_px: float = 1.2, shrink_px: int = 0
) -> tuple[np.ndarray, float, list[str]]:
    """Returns (alpha uint8, confidence 0..1, flags)."""
    h, w = raw.shape
    hard = raw >= 128
    flags: list[str] = []
    if hard.sum() < 16:
        return np.zeros_like(raw), 0.0, ["empty"]
    hard = _largest_components(hard)
    hard = _drop_slivers(hard)
    hard = _fill_small_holes(hard)
    radius = max(1, round(min(h, w) / 700), round(float(hard.sum()) ** 0.5 / 250))
    hard = _smooth(hard, radius)
    if shrink_px:
        k = np.ones((2 * abs(shrink_px) + 1,) * 2, np.uint8)
        op = cv2.erode if shrink_px > 0 else cv2.dilate
        hard = op(hard.astype(np.uint8), k) > 0
    alpha = _feather(hard, feather_px)

    area = float(hard.sum())
    near = cv2.dilate(hard.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    soft = (raw > SOFT_LO) & (raw < SOFT_HI) & near
    soft_share = float(soft.sum()) / max(area, 1.0)
    # Semi-transparent parts (steam, glass): keep the provider's own soft alpha there instead of a hard edge.
    interior_soft = soft & (cv2.erode(hard.astype(np.uint8), np.ones((5, 5), np.uint8)) == 0)
    alpha = np.where(interior_soft, np.minimum(alpha, raw / 255.0), alpha)

    share = area / (h * w)
    confidence = 1.0
    if soft_share > SOFT_SHARE_LOW_CONF:
        flags.append("unstable_mask")
        confidence -= min(0.5, soft_share)
    if share < MIN_OBJECT_SHARE:
        flags.append("too_small")
        confidence -= 0.5
    if share > MAX_OBJECT_SHARE:
        flags.append("background_not_found")
        confidence -= 0.6
    n, _, stats, _ = cv2.connectedComponentsWithStats(hard.astype(np.uint8), connectivity=8)
    if n - 1 > 3:
        flags.append("fragmented")
        confidence -= 0.2
    return (np.clip(alpha, 0, 1) * 255).astype(np.uint8), round(max(0.0, confidence), 2), flags


def apply_strokes(alpha: np.ndarray, strokes: list[dict]) -> np.ndarray:
    """Manual erase/restore brush. Points are normalized 0..1; radius is a share of the longer side."""
    out = alpha.copy()
    h, w = alpha.shape
    side = max(h, w)
    for s in strokes:
        value = 0 if s.get("mode") == "erase" else 255
        r = max(1, round(float(s.get("radius", 0.02)) * side))
        pts = [(round(float(p[0]) * w), round(float(p[1]) * h)) for p in s.get("points", [])][:500]
        for i, p in enumerate(pts):
            cv2.circle(out, p, r, value, -1, lineType=cv2.LINE_AA)
            if i:
                cv2.line(out, pts[i - 1], p, value, 2 * r, lineType=cv2.LINE_AA)
    return out


def cut(rgb: np.ndarray, provider: str | None = None, raw: np.ndarray | None = None, feather_px: float = 1.2,
        shrink_px: int = 0, strokes: list[dict] | None = None) -> Cutout:  # fmt: skip
    """The whole pipeline. Pass raw to re-refine a stored mask (manual refine) without running the model."""
    name = "stored"
    if raw is None:
        raw, name = raw_mask(rgb, provider)
    alpha, confidence, flags = refine(rgb, raw, feather_px, shrink_px)
    if strokes:
        alpha = apply_strokes(alpha, strokes)
        flags = [f for f in flags if f != "unstable_mask"] + ["manually_refined"]
    colors = decontaminate(rgb, alpha)
    rgba = np.dstack([colors, alpha])
    if confidence < 0.6 and "low_confidence" not in flags:
        flags.append("low_confidence")
    return Cutout(rgba=rgba, raw_alpha=raw, confidence=confidence, flags=flags, provider=name)


def cut_in_box(rgb: np.ndarray, box: dict, provider: str | None = None, feather_px: float = 1.2) -> Cutout:
    """The cutout again, looking only inside a box around the product (from the owner or a vision check): the
    model sees the product big and nothing else, and nothing outside the box can stay in the cutout."""
    h, w = rgb.shape[:2]
    mx, my = box["w"] * 0.06, box["h"] * 0.06
    x0, y0 = max(0, int((box["x"] - mx) * w)), max(0, int((box["y"] - my) * h))
    x1, y1 = min(w, int((box["x"] + box["w"] + mx) * w) + 1), min(h, int((box["y"] + box["h"] + my) * h) + 1)
    if x1 - x0 < 16 or y1 - y0 < 16:
        return cut(rgb, provider, feather_px=feather_px)
    raw, name = _in_frame(rgb, x0, y0, x1, y1, provider)
    out = cut(rgb, provider, raw=raw, feather_px=feather_px)
    out.provider = name
    out.flags = [*out.flags, "boxed"]
    return out


def fringe_score(rgba: np.ndarray, background: np.ndarray) -> float:
    """How much the old background color shows on the cutout edge: mean similarity (0..1) of edge pixels to
    the old background color, weighted by alpha. Used by tests and the quality gates."""
    a = rgba[..., 3].astype(np.float32) / 255.0
    edge = (a > 0.1) & (a < 0.95)
    if not edge.any():
        return 0.0
    px = rgba[..., :3][edge].astype(np.float32)
    bg = np.asarray(background, np.float32)
    dist = np.linalg.norm(px - bg, axis=1) / 441.7
    return float(np.mean(np.clip(1 - dist * 3, 0, 1)))
