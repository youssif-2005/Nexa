"""What code can measure from the artwork crops (never from the whole screenshot, so the Facebook or
Instagram app frame never becomes a brand color): main colors with their share, readable text pairs,
a color band at the top or bottom, and the usual format.
"""

import math
from collections import Counter
from pathlib import Path

from PIL import Image

from app.services.colors import contrast

FORMATS = {"1:1": 1.0, "4:5": 0.8, "9:16": 9 / 16}
FORMAT_TOLERANCE = 0.06
MERGE_DISTANCE = 40  # RGB distance under which two colors count as one
MIN_SHARE = 0.03
READABLE = 4.5  # WCAG AA for normal text


def _hex(rgb) -> str:
    return "#" + "".join(f"{int(v):02X}" for v in rgb)


def _rgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


def _pixels(path: Path, size: int = 96) -> list[tuple[int, int, int]]:
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((size, size))
        data = im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()
        return [tuple(p) for p in data]


def palette(paths: list[Path], limit: int = 6) -> list[dict]:
    """Main colors across all crops, with their share of the pixels (0 to 1), biggest first."""
    buckets: dict[tuple[int, int, int], list[int]] = {}
    total = 0
    for path in paths:
        for r, g, b in _pixels(path):
            acc = buckets.setdefault((r >> 4, g >> 4, b >> 4), [0, 0, 0, 0])
            acc[0] += 1
            acc[1] += r
            acc[2] += g
            acc[3] += b
            total += 1
    if not total:
        return []
    clusters: list[list[float]] = []  # [count, r, g, b] (sums)
    for n, r, g, b in sorted(buckets.values(), reverse=True):
        rgb = (r / n, g / n, b / n)
        for c in clusters:
            if math.dist((c[1] / c[0], c[2] / c[0], c[3] / c[0]), rgb) < MERGE_DISTANCE:
                c[0] += n
                c[1] += r
                c[2] += g
                c[3] += b
                break
        else:
            clusters.append([n, r, g, b])
    clusters.sort(key=lambda c: c[0], reverse=True)
    out = []
    for n, r, g, b in clusters:
        share = n / total
        if share < MIN_SHARE:
            continue
        out.append({"hex": _hex((round(r / n), round(g / n), round(b / n))), "ratio": round(share, 3)})
        if len(out) == limit:
            break
    return out


def readable_pairs(colors: list[dict], limit: int = 6) -> list[dict]:
    """Background/text pairs from the palette (plus white and black text) that pass AA contrast."""
    hexes = [c["hex"] for c in colors]
    pairs = []
    for bg in hexes[:4]:
        for fg in [*hexes, "#FFFFFF", "#000000"]:
            if fg == bg:
                continue
            ratio = contrast(bg, fg)
            if ratio >= READABLE:
                pairs.append({"background": bg, "text": fg, "contrast": round(ratio, 2)})
    pairs.sort(key=lambda p: p["contrast"], reverse=True)
    seen, out = set(), []
    for p in pairs:
        if p["background"] in seen:
            continue  # the best text color for each background
        seen.add(p["background"])
        out.append(p)
    return out[:limit]


def _row_stats(img: Image.Image) -> list[tuple[tuple[float, float, float], float]]:
    w, h = img.size
    px = img.load()
    rows = []
    for y in range(h):
        vals = [px[x, y] for x in range(w)]
        mean = tuple(sum(v[i] for v in vals) / w for i in range(3))
        spread = sum(math.dist(v, mean) for v in vals) / w
        rows.append((mean, spread))
    return rows


def band(path: Path) -> dict:
    """A flat color strip at the top or bottom of the artwork (6% to 35% of its height)."""
    with Image.open(path) as im:
        im = im.convert("RGB")
        w, h = im.size
        small = im.resize((60, max(20, round(60 * h / w))))
    rows = _row_stats(small)
    n = len(rows)

    def run(order: list[int]) -> int:
        first = rows[order[0]][0]
        count = 0
        for i in order:
            mean, spread = rows[i]
            if spread > 14 or math.dist(mean, first) > 25:
                break
            count += 1
        return count

    best = {"present": False, "position": None, "color": None, "height_ratio": 0.0}
    for position, order in (("top", list(range(n))), ("bottom", list(range(n - 1, -1, -1)))):
        size = run(order)
        share = size / n
        if not 0.06 <= share <= 0.35:
            continue
        band_color = rows[order[0]][0]
        rest = [rows[i][0] for i in order[size:]]
        rest_mean = tuple(sum(r[i] for r in rest) / len(rest) for i in range(3))
        if math.dist(band_color, rest_mean) < 40:
            continue  # same as the picture: a plain background, not a band
        if share > best["height_ratio"]:
            best = {"present": True, "position": position, "color": _hex(tuple(round(v) for v in band_color)),
                    "height_ratio": round(share, 3)}  # fmt: skip
    return best


def bands(paths: list[Path]) -> dict:
    """The band most posts share (present only when at least half of them have one at the same place)."""
    found = [band(p) for p in paths]
    with_band = [b for b in found if b["present"]]
    if not found or len(with_band) * 2 < len(found):
        return {"present": False, "position": None, "color": None, "height_ratio": 0.0, "seen_in": len(with_band)}
    position = Counter(b["position"] for b in with_band).most_common(1)[0][0]
    same = [b for b in with_band if b["position"] == position]
    return {**same[0], "height_ratio": round(sum(b["height_ratio"] for b in same) / len(same), 3),
            "seen_in": len(same)}  # fmt: skip


def format_of(width: int, height: int) -> str:
    ratio = width / height
    for name, target in FORMATS.items():
        if abs(ratio - target) <= FORMAT_TOLERANCE:
            return name
    return "other"


def usual_format(sizes: list[tuple[int, int]]) -> str:
    if not sizes:
        return "other"
    return Counter(format_of(w, h) for w, h in sizes).most_common(1)[0][0]


__all__ = ["bands", "format_of", "palette", "readable_pairs", "usual_format", "_rgb"]


SOLID_STD = 7.0  # per-channel spread under which the background is one flat color
GRADIENT_RESIDUAL = 7.0  # what a straight-line fit leaves over, for a gradient
GRADIENT_RANGE = 18.0  # the fit must change by at least this much across the artwork


def background(path: Path, product_box: dict | None = None, band_info: dict | None = None) -> dict:
    """What is behind the product, measured in code: solid, gradient (two colors and an angle) or textured
    (a pattern or a photo; the vision model tells which). The product box and the band are left out."""
    import numpy as np

    with Image.open(path) as im:
        im = im.convert("RGB")
        w, h = im.size
        sw, sh = 96, max(24, round(96 * h / w))
        arr = np.asarray(im.resize((sw, sh), Image.Resampling.BOX), dtype=np.float32)
    keep = np.ones((sh, sw), bool)
    if product_box:
        x0 = max(0, int((product_box["x"] - 0.03) * sw))
        y0 = max(0, int((product_box["y"] - 0.03) * sh))
        x1 = min(sw, int(math.ceil((product_box["x"] + product_box["w"] + 0.03) * sw)))
        y1 = min(sh, int(math.ceil((product_box["y"] + product_box["h"] + 0.03) * sh)))
        keep[y0:y1, x0:x1] = False
    if band_info and band_info.get("present"):
        rows = int(math.ceil(band_info["height_ratio"] * sh)) + 1
        if band_info["position"] == "top":
            keep[:rows] = False
        else:
            keep[sh - rows :] = False
    if keep.sum() < 40:
        return {"type": "unknown", "colors": [], "angle": None}
    ys, xs = np.nonzero(keep)
    px = arr[ys, xs]
    spread = float(px.std(axis=0).max())
    mean = px.mean(axis=0)
    if spread <= SOLID_STD:
        return {"type": "solid", "colors": [_hex(tuple(round(float(v)) for v in mean))], "angle": None}
    # Straight-line fit of each channel over x and y: a gradient leaves little over.
    design = np.column_stack([xs / sw, ys / sh, np.ones_like(xs, dtype=np.float32)])
    coef, *_ = np.linalg.lstsq(design, px, rcond=None)
    residual = float((px - design @ coef).std(axis=0).max())
    gx, gy = coef[0], coef[1]  # change per full width / height, per channel
    lum_x = float(0.2126 * gx[0] + 0.7152 * gx[1] + 0.0722 * gx[2])
    lum_y = float(0.2126 * gy[0] + 0.7152 * gy[1] + 0.0722 * gy[2])
    change = float(np.abs(np.vstack([gx, gy])).sum(axis=0).max())
    if residual <= GRADIENT_RESIDUAL and change >= GRADIENT_RANGE:
        angle = round(math.degrees(math.atan2(lum_y, lum_x))) % 360
        a = np.array([0.5, 0.5]) - 0.5 * np.array([math.cos(math.radians(angle)), math.sin(math.radians(angle))])
        b = np.array([1.0, 1.0]) - a
        start = np.clip(np.array([*a, 1.0]) @ coef, 0, 255)
        end = np.clip(np.array([*b, 1.0]) @ coef, 0, 255)
        return {"type": "gradient", "colors": [_hex(tuple(round(float(v)) for v in start)),
                                               _hex(tuple(round(float(v)) for v in end))], "angle": angle}  # fmt: skip
    return {"type": "textured", "colors": [_hex(tuple(round(float(v)) for v in mean))], "angle": None,
            "texture": round(residual, 1)}  # fmt: skip


def scene(path: Path, product_box: dict | None = None) -> dict:
    """The background read in code, as scene facts the design engine can rebuild (never copied):

    - wall/floor colors (above and below the horizon), brightness, saturation, temperature (warm/neutral/cool);
    - sharpness (blurred backgrounds read as depth of field), bokeh (soft bright discs = out-of-focus lights);
    - horizon (where a table or floor starts, as a share of the height, or None);
    - surface below the horizon: wood (oriented grain, brownish), stone (pale, fine speckle), plain, or none;
    - pattern (a repeating motif, from autocorrelation peaks) and the light side (where the background is brightest).
    The product box is left out of every measure."""
    import cv2
    import numpy as np

    with Image.open(path) as im:
        im = im.convert("RGB")
        w0, h0 = im.size
        sw = 320
        sh = max(80, round(sw * h0 / w0))
        rgb = np.asarray(im.resize((sw, sh), Image.Resampling.LANCZOS), dtype=np.uint8)
    keep = np.ones((sh, sw), bool)
    if product_box:
        x0, y0 = max(0, int((product_box["x"] - 0.02) * sw)), max(0, int((product_box["y"] - 0.02) * sh))
        x1 = min(sw, int(math.ceil((product_box["x"] + product_box["w"] + 0.02) * sw)))
        y1 = min(sh, int(math.ceil((product_box["y"] + product_box["h"] + 0.02) * sh)))
        keep[y0:y1, x0:x1] = False
    # Flat bars around a screenshot (letterbox) are not part of the scene.
    g0 = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    flat_cols = g0.std(axis=0) < 4
    flat_rows = g0.std(axis=1) < 4
    for i in range(sw // 3):
        if not flat_cols[i]:
            break
        keep[:, i] = False
    for i in range(sw - 1, sw - sw // 3, -1):
        if not flat_cols[i]:
            break
        keep[:, i] = False
    for i in range(sh // 3):
        if not flat_rows[i]:
            break
        keep[i] = False
    for i in range(sh - 1, sh - sh // 3, -1):
        if not flat_rows[i]:
            break
        keep[i] = False
    if keep.sum() < 500:
        return {"known": False}
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV).astype(np.float32)

    # Horizon: the strongest horizontal change in the row means (lower 30% to 85% of the height).
    rows = np.array([lab[y][keep[y]].mean(0) if keep[y].sum() > sw * 0.2 else lab[y].mean(0) for y in range(sh)])
    rows = cv2.GaussianBlur(rows.reshape(-1, 1, 3), (1, 0), 3).reshape(-1, 3) if len(rows) > 6 else rows
    step = np.linalg.norm(rows[6:] - rows[:-6], axis=1)
    lo, hi = int(sh * 0.3), int(sh * 0.85)
    horizon = None
    if hi - 6 > lo:
        y = int(np.argmax(step[lo : hi - 6])) + lo + 3
        if step[y - 3] > 14:
            horizon = round(y / sh, 3)
    split = int((horizon or 1.0) * sh)

    def region_color(mask):
        px = rgb[mask]
        return _hex(tuple(int(v) for v in np.median(px, 0))) if len(px) > 50 else None

    top_mask = keep.copy()
    top_mask[split:] = False
    bottom_mask = keep.copy()
    bottom_mask[:split] = False
    bg = keep
    a, b = float(lab[..., 1][bg].mean() - 128), float(lab[..., 2][bg].mean() - 128)
    temperature = "warm" if b > 8 and b > -a * 0.5 else "cool" if b < -4 else "neutral"
    brightness = round(float(lab[..., 0][bg].mean() / 255), 3)
    saturation = round(float(hsv[..., 1][bg].mean() / 255), 3)
    lap = cv2.Laplacian(gray, cv2.CV_32F)
    sharpness = round(float(lap[top_mask if top_mask.sum() > 500 else bg].var()), 1)

    # Bokeh: bright, round, soft blobs in the upper part.
    bokeh = 0
    up = gray.copy()
    up[~top_mask] = 0
    blur = cv2.GaussianBlur(up, (0, 0), 3)
    thr = float(np.percentile(blur[top_mask], 90)) if top_mask.sum() > 500 else 255
    blobs = (blur > max(thr, float(blur[top_mask].mean() + 25) if top_mask.sum() > 500 else 255)).astype(np.uint8)
    n, _, stats, _ = cv2.connectedComponentsWithStats(blobs, 8)
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if 12 <= area <= sw * sh * 0.02 and 0.6 <= bw / max(bh, 1) <= 1.6 and area / (bw * bh) > 0.55:
            # out of focus: little fine detail inside the disc
            if float(np.abs(lap[y : y + bh, x : x + bw]).mean()) < 6:
                bokeh += 1
    soft = sharpness < 120

    # Surface under the horizon: oriented grain = wood, pale fine speckle = stone, flat = plain.
    surface = "none"
    if horizon is not None and bottom_mask.sum() > 500:
        gx, gy = cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1)
        jxx, jyy, jxy = (cv2.GaussianBlur(v, (0, 0), 4) for v in (gx * gx, gy * gy, gx * gy))
        coh = np.sqrt((jxx - jyy) ** 2 + 4 * jxy**2) / (jxx + jyy + 1e-3)
        coherence = float(coh[bottom_mask].mean())
        energy = float(np.sqrt(jxx + jyy)[bottom_mask].mean())
        hue = float(np.median(hsv[..., 0][bottom_mask]))  # OpenCV hue 0..180, browns about 5..25
        light = float(lab[..., 0][bottom_mask].mean() / 255)
        if coherence > 0.45 and energy > 6 and 3 <= hue <= 28:
            surface = "wood"
        elif light > 0.7 and energy < 14:
            surface = "stone"
        elif energy < 5:
            surface = "plain"
        else:
            surface = "textured"

    # Pattern: a repeating motif shows as strong off-center peaks of the autocorrelation.
    pattern = False
    g = gray - gray.mean()
    g[~keep] = 0
    f = np.fft.fft2(g)
    ac = np.fft.fftshift(np.real(np.fft.ifft2(f * np.conj(f))))
    ac /= ac.max() + 1e-6
    cy, cx = sh // 2, sw // 2
    ac[cy - 6 : cy + 7, cx - 6 : cx + 7] = 0
    # Several strong peaks on a lattice = a repeating motif (one peak alone is just a big shape).
    peaks = (ac > 0.45) & (ac == cv2.dilate(ac.astype(np.float32), np.ones((9, 9), np.uint8)))
    if int(peaks.sum()) >= 4:
        pattern = True

    # Light side: where the background is brightest (thirds of the frame).
    thirds = {}
    for name, sl in (("left", np.s_[:, : sw // 3]), ("right", np.s_[:, 2 * sw // 3 :]), ("top", np.s_[: sh // 3, :])):
        m = keep[sl]
        thirds[name] = float(gray[sl][m].mean()) if m.sum() > 50 else 0.0
    side = max(thirds, key=thirds.get)
    light_side = side if thirds[side] - float(gray[keep].mean()) > 10 else "even"

    return {
        "known": True,
        "wall": region_color(top_mask), "floor": region_color(bottom_mask) if horizon is not None else None,
        "brightness": brightness, "saturation": saturation, "temperature": temperature,
        "sharpness": sharpness, "soft": soft, "bokeh": int(bokeh), "horizon": horizon, "surface": surface,
        "pattern": pattern, "lightSide": light_side,
    }  # fmt: skip
