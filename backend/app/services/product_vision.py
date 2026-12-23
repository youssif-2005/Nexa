"""Measurements on real product photos, in code only (no model call): quality checks and light analysis.

Quality never blocks an upload: it returns flags with Arabic and English tips. The light analysis (direction,
color temperature, contrast, the product's average color) drives the compositing later, so the background
light agrees with the light already in the photo.
"""

import cv2
import numpy as np

WORK_SIDE = 1024  # measurements run on a copy with this longer side

MIN_SIDE_OK = 800
BLUR_VAR = 60.0  # Laplacian variance below this is blurry (on WORK_SIDE images)
DARK, BRIGHT = 70.0, 200.0  # mean luminance 0..255
LOW_CONTRAST = 32.0  # luminance standard deviation
CLIP_SHARE = 0.06  # share of pixels at pure black or pure white
CLUTTER_EDGES = 0.14  # share of edge pixels in the border ring

TIPS: dict[str, dict[str, str]] = {
    "low_resolution": {
        "ar": "الصورة صغيرة. صوّر بالكاميرا الأساسية من غير زوم، وابعت الصورة بجودتها الأصلية.",
        "en": "The photo is small. Use the main camera without zoom and send it at full quality.",
    },
    "blurry": {
        "ar": "الصورة مش واضحة. ثبّت الموبايل، ودوس على المنتج علشان الكاميرا تركّز عليه.",
        "en": "The photo is blurry. Hold the phone steady and tap the product to focus.",
    },
    "too_dark": {
        "ar": "الصورة ضلمة. صوّر جنب شباك في النهار أو في مكان منوّر.",
        "en": "The photo is dark. Shoot near a window in daylight or in a bright place.",
    },
    "too_bright": {
        "ar": "الصورة منوّرة زيادة. ابعد عن الشمس المباشرة أو قلّل الإضاءة.",
        "en": "The photo is too bright. Avoid direct sun or lower the light.",
    },
    "low_contrast": {
        "ar": "المنتج شبه الخلفية. حطه على خلفية لونها مختلف عنه.",
        "en": "The product blends into the background. Use a background of a different color.",
    },
    "clipped": {
        "ar": "في أجزاء محروقة أو سودا خالص. خلّي الإضاءة أهدى ومن جنب.",
        "en": "Parts are pure white or pure black. Use softer light from the side.",
    },
    "cluttered": {
        "ar": "الخلفية فيها حاجات كتير. صوّر المنتج على سطح سادة من غير حاجات حواليه.",
        "en": "The background is busy. Shoot the product on a plain surface with nothing around it.",
    },
}


def _work(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    scale = WORK_SIDE / max(h, w)
    if scale < 1:
        rgb = cv2.resize(rgb, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    return rgb


def luminance(rgb: np.ndarray) -> np.ndarray:
    return (0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]).astype(np.float32)


def quality(rgb: np.ndarray, lang: str = "ar") -> dict:
    """rgb: HxWx3 uint8 at the photo's real size."""
    h, w = rgb.shape[:2]
    small = _work(rgb)
    lum = luminance(small)
    gray = lum.astype(np.uint8)
    metrics = {
        "minSide": int(min(h, w)),
        "sharpness": round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 1),
        "brightness": round(float(lum.mean()), 1),
        "contrast": round(float(lum.std()), 1),
        "clipped": round(float(((gray <= 2) | (gray >= 253)).mean()), 3),
    }
    edges = cv2.Canny(gray, 60, 160) > 0
    sh, sw = gray.shape
    ring = np.ones_like(edges)
    ring[sh // 6 : sh - sh // 6, sw // 6 : sw - sw // 6] = False
    metrics["clutter"] = round(float(edges[ring].mean()), 3)

    flags = []
    if metrics["minSide"] < MIN_SIDE_OK:
        flags.append("low_resolution")
    if metrics["sharpness"] < BLUR_VAR:
        flags.append("blurry")
    if metrics["brightness"] < DARK:
        flags.append("too_dark")
    elif metrics["brightness"] > BRIGHT:
        flags.append("too_bright")
    if metrics["contrast"] < LOW_CONTRAST:
        flags.append("low_contrast")
    if metrics["clipped"] > CLIP_SHARE:
        flags.append("clipped")
    if metrics["clutter"] > CLUTTER_EDGES:
        flags.append("cluttered")
    key = "en" if lang == "en" else "ar"
    return {"flags": flags, "tips": [TIPS[f][key] for f in flags], "metrics": metrics}


DIRECTIONS = {
    (0, -1): "top",
    (0, 1): "bottom",
    (-1, 0): "left",
    (1, 0): "right",
    (-1, -1): "top_left",
    (1, -1): "top_right",
    (-1, 1): "bottom_left",
    (1, 1): "bottom_right",
}


def light(rgb: np.ndarray, alpha: np.ndarray | None = None) -> dict:
    """Light on the product: where it comes from, how warm it is, contrast and the product's average color.

    alpha (HxW, 0..255) limits the measurement to the product; without it the central part of the photo is used.
    Direction comes from the luminance-weighted centroid of the brightest pixels relative to the product's
    centroid: the lit side is brighter. A weak offset means frontal or diffuse light ("front").
    """
    rgb = _work(rgb)
    h, w = rgb.shape[:2]
    if alpha is not None:
        a = cv2.resize(alpha, (w, h), interpolation=cv2.INTER_AREA) > 128
    else:
        a = np.zeros((h, w), bool)
        a[h // 6 : h - h // 6, w // 6 : w - w // 6] = True
    if a.sum() < 100:
        a[:] = True
    lum = luminance(rgb)
    ys, xs = np.nonzero(a)
    vals = lum[ys, xs]
    span = max(xs.max() - xs.min(), ys.max() - ys.min(), 1)
    top = vals >= np.percentile(vals, 85)
    low = vals <= np.percentile(vals, 15)
    dx = (xs[top].mean() - xs[low].mean()) / span if top.any() and low.any() else 0.0
    dy = (ys[top].mean() - ys[low].mean()) / span if top.any() and low.any() else 0.0
    strength = float(np.hypot(dx, dy))
    if strength < 0.12:
        direction = "front"
    else:
        ang = np.arctan2(dy, dx)
        sx, sy = round(np.cos(ang)), round(np.sin(ang))
        direction = DIRECTIONS.get((int(sx), int(sy)), "front")

    px = rgb[ys, xs].astype(np.float32)
    # White balance estimate on the brighter half (highlights carry the light's color).
    bright = px[vals >= np.median(vals)]
    r, g, b = (bright.mean(axis=0) + 1e-3).tolist()
    warmth = float(np.log(r / b))  # > 0 warm, < 0 cool
    temperature = "warm" if warmth > 0.12 else "cool" if warmth < -0.08 else "neutral"
    mean = px.mean(axis=0)
    return {
        "direction": direction,
        "vector": [round(float(dx), 3), round(float(dy), 3)],
        "strength": round(strength, 3),
        "temperature": temperature,
        "warmth": round(warmth, 3),
        "contrast": round(float(vals.std()), 1),
        "brightness": round(float(vals.mean()), 1),
        "averageColor": "#{:02X}{:02X}{:02X}".format(*(int(round(c)) for c in mean)),
    }
