"""Smart blend: the model draws the scene with the product in it, then the code puts the REAL product back exactly
where the model drew it, so the scene's light and placement are the model's and the product is the owner's.

Works for any product (a meal, a sandwich, a medicine box, a shirt): nothing here knows what the product is.

- locate(): where the model drew the product (feature matching against the cutout, then a color-likelihood
  fallback, then the box we asked for).
- blend(): clears what the model drew around the real product's outline (inpaint), then places the real cutout
  with a contact shadow, a little color matching toward the scene and a soft light wrap.
- changed(): when the owner lets the model draw the whole product, how far the drawn product is from the real one.
- closeness(): how close a new design is to the old design it was inspired by (too close = a copy, too far = off
  brand).
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageFilter

from app.images.product_ad import color_match, ssim

Box = tuple[int, int, int, int]  # x, y, w, h in pixels


@dataclass
class Located:
    box: Box
    method: str  # features | color | requested
    confidence: float


def _alpha_box(rgba: np.ndarray) -> np.ndarray:
    ys, xs = np.nonzero(rgba[..., 3] > 20)
    if not len(xs):
        return rgba
    return rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def locate(product: np.ndarray, picture: Image.Image, requested: Box) -> Located:
    """Where the product is in the generated picture. requested: the box the prompt asked for."""
    prod = _alpha_box(product)
    pic = np.asarray(picture.convert("RGB"))
    H, W = pic.shape[:2]
    gray = cv2.cvtColor(pic, cv2.COLOR_RGB2GRAY)
    pg = cv2.cvtColor(np.ascontiguousarray(prod[..., :3]), cv2.COLOR_RGB2GRAY)
    mask = (prod[..., 3] > 128).astype(np.uint8) * 255
    # 1) Features: SIFT keypoints on the product, matched into the picture, a similarity transform.
    try:
        sift = cv2.SIFT_create(nfeatures=1500)
        k = 700 / max(pg.shape)
        pgs = cv2.resize(pg, None, fx=k, fy=k) if k < 1 else pg
        ms = cv2.resize(mask, (pgs.shape[1], pgs.shape[0]), interpolation=cv2.INTER_NEAREST)
        kp1, d1 = sift.detectAndCompute(pgs, ms)
        kp2, d2 = sift.detectAndCompute(gray, None)
        if d1 is not None and d2 is not None and len(kp1) >= 8 and len(kp2) >= 8:
            pairs = cv2.BFMatcher().knnMatch(d1, d2, k=2)
            good = [m for m, n in (p for p in pairs if len(p) == 2) if m.distance < 0.75 * n.distance]
            if len(good) >= 10:
                src = np.float32([kp1[m.queryIdx].pt for m in good])
                dst = np.float32([kp2[m.trainIdx].pt for m in good])
                M, inl = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC, ransacReprojThreshold=6)
                if M is not None and inl is not None and int(inl.sum()) >= 8:
                    h, w = pgs.shape
                    corners = np.float32([[0, 0], [w, 0], [w, h], [0, h]]).reshape(-1, 1, 2)
                    pts = cv2.transform(corners, M).reshape(-1, 2)
                    x0, y0 = np.clip(pts.min(0), 0, [W, H])
                    x1, y1 = np.clip(pts.max(0), 0, [W, H])
                    bw, bh = x1 - x0, y1 - y0
                    if bw > W * 0.08 and bh > H * 0.05:
                        conf = min(1.0, int(inl.sum()) / 40)
                        return Located((int(x0), int(y0), int(bw), int(bh)), "features", round(conf, 2))
    except cv2.error:
        pass
    # 2) Color: back-project the product's hue/saturation histogram, keep the blob nearest the requested box.
    hsv_p = cv2.cvtColor(np.ascontiguousarray(prod[..., :3]), cv2.COLOR_RGB2HSV)
    hist = cv2.calcHist([hsv_p], [0, 1], mask, [30, 32], [0, 180, 0, 256])
    cv2.normalize(hist, hist, 0, 255, cv2.NORM_MINMAX)
    bp = cv2.calcBackProject([cv2.cvtColor(pic, cv2.COLOR_RGB2HSV)], [0, 1], hist, [0, 180, 0, 256], 1)
    bp = cv2.GaussianBlur(bp, (0, 0), max(3, W / 120))
    _, th = cv2.threshold(bp, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    th = cv2.morphologyEx(th, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    n, _, stats, cent = cv2.connectedComponentsWithStats(th, 8)
    rx, ry, rw, rh = requested
    best, best_d = None, 1e9
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if area < W * H * 0.03 or w > W * 0.95 or h > H * 0.95:
            continue
        d = np.hypot(cent[i][0] - (rx + rw / 2), cent[i][1] - (ry + rh / 2)) / max(W, H)
        if d < best_d:
            best, best_d = (int(x), int(y), int(w), int(h)), d
    if best is not None and best_d < 0.25:
        return Located(best, "color", round(max(0.3, 0.8 - best_d * 2), 2))
    return Located(requested, "requested", 0.2)


def _fit(product: np.ndarray, box: Box, W: int, H: int, cover: float = 1.0) -> tuple[Image.Image, int, int]:
    """The real product scaled to the drawn box (one scale, never stretched), centered on it."""
    p = Image.fromarray(_alpha_box(product))
    x, y, w, h = box
    k = min(w / p.width, h / p.height) * cover
    k = min(k, W * 0.92 / p.width, H * 0.85 / p.height)
    p = p.resize((max(1, int(p.width * k)), max(1, int(p.height * k))), Image.Resampling.LANCZOS)
    px = int(x + w / 2 - p.width / 2)
    py = int(y + h - p.height)  # stands where the drawn one stood
    return p, max(0, min(W - p.width, px)), max(0, min(H - p.height, py))


def blend(
    picture: Image.Image, product: np.ndarray, loc: Located, shadow=(0, 0, 0), recolor: bool = True
) -> tuple[Image.Image, Box]:
    """Clears the drawn product and places the real one in its place."""
    pic = picture.convert("RGB")
    W, H = pic.size
    p, px, py = _fit(product, loc.box, W, H, cover=1.0 if loc.method != "requested" else 0.92)
    arr = np.asarray(pic).copy()
    # What the model drew = the located box; whatever the real product will not cover is inpainted from the scene.
    x, y, w, h = loc.box
    pad = int(0.04 * max(w, h))
    clear = np.zeros((H, W), np.uint8)
    clear[max(0, y - pad) : min(H, y + h + pad), max(0, x - pad) : min(W, x + w + pad)] = 255
    real = np.zeros((H, W), np.uint8)
    a = np.asarray(p)[..., 3]
    real[py : py + p.height, px : px + p.width] = (a > 30).astype(np.uint8) * 255
    real = cv2.dilate(real, np.ones((5, 5), np.uint8))
    hole = cv2.bitwise_and(clear, cv2.bitwise_not(cv2.erode(real, np.ones((9, 9), np.uint8))))
    if loc.method != "requested" and hole.any():
        small = 512 / max(W, H)
        sa = cv2.resize(arr, None, fx=small, fy=small, interpolation=cv2.INTER_AREA)
        sh = cv2.resize(hole, (sa.shape[1], sa.shape[0]), interpolation=cv2.INTER_NEAREST)
        filled = cv2.inpaint(sa, sh, 7, cv2.INPAINT_TELEA)
        big = cv2.resize(filled, (W, H), interpolation=cv2.INTER_CUBIC)
        soft = cv2.GaussianBlur(hole.astype(np.float32) / 255, (0, 0), 6)[..., None]
        arr = (arr * (1 - soft) + big * soft).astype(np.uint8)
    canvas = Image.fromarray(arr).convert("RGBA")
    # Contact shadow under the product, then the product, color-matched a little toward its surroundings.
    ell = Image.new("L", (W, H), 0)
    from PIL import ImageDraw

    bt = py + p.height
    ImageDraw.Draw(ell).ellipse(
        [px + p.width * 0.1, bt - p.height * 0.05, px + p.width * 0.9, bt + p.height * 0.04], fill=150
    )
    ell = ell.filter(ImageFilter.GaussianBlur(max(4, p.width * 0.04)))
    canvas.alpha_composite(Image.merge("RGBA", [Image.new("L", (W, H), v) for v in shadow] + [ell]))
    ring = np.asarray(pic)[max(0, py - 20) : min(H, bt + 20), max(0, px - 20) : min(W, px + p.width + 20)]
    pr = np.asarray(p).copy()
    if recolor and ring.size:  # never for labels or fabric: their true colors stay
        pr = _match(pr, ring)
    canvas.alpha_composite(Image.fromarray(pr), (px, py))
    return canvas.convert("RGB"), (px, py, p.width, p.height)


def _match(rgba: np.ndarray, around: np.ndarray) -> np.ndarray:
    """A light pull of the product's Lab mean toward its surroundings (same limits as the compositor)."""
    try:
        out, _ = color_match(rgba, np.ascontiguousarray(around).astype(np.float32))
        return out if out.shape == rgba.shape else rgba
    except Exception:  # noqa: BLE001  (color matching is a nicety, never a failure)
        return rgba


def changed(product: np.ndarray, picture: Image.Image, box: Box) -> float:
    """0 = the drawn product looks like the real one, 1 = very different (color histogram + structure)."""
    prod = _alpha_box(product)
    x, y, w, h = box
    crop = np.asarray(picture.convert("RGB"))[y : y + h, x : x + w]
    if crop.size == 0:
        return 1.0
    ref = Image.fromarray(np.ascontiguousarray(prod[..., :3])).resize((128, 128))
    got = Image.fromarray(np.ascontiguousarray(crop)).resize((128, 128))
    m = (np.asarray(Image.fromarray(prod[..., 3]).resize((128, 128))) > 128).astype(np.uint8)
    hr = cv2.calcHist([cv2.cvtColor(np.asarray(ref), cv2.COLOR_RGB2LAB)], [1, 2], m, [16, 16], [0, 256, 0, 256])
    hg = cv2.calcHist([cv2.cvtColor(np.asarray(got), cv2.COLOR_RGB2LAB)], [1, 2], m, [16, 16], [0, 256, 0, 256])
    hist = 1 - max(0.0, float(cv2.compareHist(hr, hg, cv2.HISTCMP_CORREL)))
    struct = 1 - max(0.0, ssim(np.asarray(ref.convert("L")), np.asarray(got.convert("L"))))
    return round(min(1.0, 0.5 * hist + 0.5 * struct), 3)


def closeness(new: Image.Image, old: Image.Image, ignore: Box | None = None) -> dict:
    """structure: SSIM of the two layouts (product area left out); palette: mean Lab distance of the colors."""
    a = np.asarray(new.convert("RGB").resize((192, 192))).copy()
    b = np.asarray(old.convert("RGB").resize((192, 192))).copy()
    if ignore:
        W, H = new.size
        x, y, w, h = ignore
        sx, sy = 192 / W, 192 / H
        a[int(y * sy) : int((y + h) * sy), int(x * sx) : int((x + w) * sx)] = 128
        b[int(y * sy) : int((y + h) * sy), int(x * sx) : int((x + w) * sx)] = 128
    structure = ssim(cv2.cvtColor(a, cv2.COLOR_RGB2GRAY), cv2.cvtColor(b, cv2.COLOR_RGB2GRAY))
    la = cv2.cvtColor(a, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    lb = cv2.cvtColor(b, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    palette = float(np.linalg.norm(np.sort(la, 0)[::64] - np.sort(lb, 0)[::64], axis=1).mean())
    return {"structure": round(float(structure), 3), "palette": round(palette, 1)}


# Closeness targets (structure similarity, palette distance): too close = a copy, too far = off brand.
CLOSENESS = {"close": (0.75, 0.32, 38), "balanced": (0.62, 0.2, 48), "bold": (0.5, 0.0, 62)}


def closeness_flag(c: dict, level: str) -> str | None:
    too_close, too_far_struct, too_far_palette = CLOSENESS.get(level, CLOSENESS["balanced"])
    if c["structure"] > too_close:
        return "too_close"
    if c["palette"] > too_far_palette or c["structure"] < too_far_struct:
        return "too_far"
    return None
