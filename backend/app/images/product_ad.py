"""Ads with the real product: a deterministic compositing pipeline (Pillow + OpenCV, no model).

The product photo is never redrawn. Its cutout is placed on a canvas built from an Ad Template (one per old ad
of the owner): the background is recreated in code (solid, gradient, pattern) or comes from a generated plate
(photographic templates, never cut out of the old ad). Then, in order:

1. placement from the template's product slot: scaled to fit (never stretched), inside the safe margins;
2. light and color match: Reinhard transfer in Lab toward the background, at low strength and with hard limits
   (better, not different);
3. a contact shadow under the product and, for front shots, a soft cast shadow away from the light;
4. light wrap (a little background light on the product's edge), grain matched to the background, a light
   depth-of-field blur on photographic plates, and a halo check on the edge (retried tighter when it fails);
5. polish (gentle vignette and sharpening), then the optional text (off by default) and the logo badge.

Every variant is scored by quality gates (coverage, margins, halo, stretch, text contrast). The service retries a
failing variant up to two times and then falls back to a clean, centered design.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from app.images.overlay import contrast, fit_text, font, hex_rgb, readable_on, rgb_hex, visual

FORMAT_SIZE: dict[str, tuple[int, int]] = {"1:1": (1080, 1080), "4:5": (1080, 1350), "9:16": (1080, 1920)}
MARGIN = {"tight": 0.035, "normal": 0.055, "wide": 0.08}
TRANSFER_STRENGTH = 0.22  # how far the product's colors move toward the background (0 = untouched)
MAX_L_SHIFT, MAX_AB_SHIFT = 6.0, 4.0  # hard limits on the mean change in Lab (L 0..100, a/b about -128..127)
HALO_LIMIT = 0.12
MIN_COVERAGE, MAX_COVERAGE = 0.06, 0.62
MIN_TEXT_CONTRAST = 4.5


# ---------------------------------------------------------------- inputs and outputs


@dataclass
class TextOptions:
    """All off by default. Values come only from the product record or text the owner typed."""

    headline: str | None = None
    price: str | None = None  # already formatted with Western digits, e.g. "75 ج.م"; None = no price
    tagline: str | None = None
    font: str | None = None


@dataclass
class AdInput:
    product: np.ndarray  # RGBA uint8 cutout (or the original photo with an opaque alpha when use_original)
    template: dict | None  # an Ad Template value; None = the clean fallback design
    palette: list[str]  # brand/style colors, hex
    fmt: str = "1:1"
    light: dict | None = None  # product light analysis (direction, temperature)
    angle: str = "front"  # product photo angle
    plate: Image.Image | None = None  # generated background for photographic templates
    text: TextOptions = field(default_factory=TextOptions)
    logo: Image.Image | None = None
    seed: int = 0
    scale: float = 1.0  # variant: product size inside its slot
    shift: tuple[float, float] = (0.0, 0.0)  # variant: offset inside the slot (share of the slot)
    tighten: int = 0  # retries: pull the product's edge in by this many pixels


@dataclass
class AdResult:
    image: Image.Image  # final RGB
    base: Image.Image  # the same without text (logo included)
    gates: dict[str, bool]
    metrics: dict[str, float]
    score: int
    warnings: list[str]
    approximate_background: bool = False

    @property
    def ok(self) -> bool:
        return all(self.gates.values())


# ---------------------------------------------------------------- color helpers


def _rgb(h: str) -> np.ndarray:
    return np.array(hex_rgb(h), np.float32)


def _mix(a: np.ndarray, b: np.ndarray, t: float) -> np.ndarray:
    return a * (1 - t) + b * t


def _shade(c: np.ndarray, f: float) -> np.ndarray:
    """f < 0 darkens toward black, f > 0 lightens toward white."""
    return _mix(c, np.zeros(3) if f < 0 else np.full(3, 255.0), abs(f))


def _lab(rgb: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.clip(rgb, 0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)


def _from_lab(lab: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)


# ---------------------------------------------------------------- background


def _linear(w: int, h: int, c0: np.ndarray, c1: np.ndarray, angle: float) -> np.ndarray:
    a = math.radians(angle)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    t = ((xs / max(w - 1, 1) - 0.5) * math.cos(a) + (ys / max(h - 1, 1) - 0.5) * math.sin(a)) + 0.5
    t = np.clip(t, 0, 1)[..., None]
    return c0 * (1 - t) + c1 * t


def _radial(w: int, h: int, center: np.ndarray, edge: np.ndarray, cx: float = 0.5, cy: float = 0.45) -> np.ndarray:
    """A soft spotlight: light behind the product, falling off to the edges."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xs / w - cx) / 0.75) ** 2 + ((ys / h - cy) / 0.75) ** 2)
    t = np.clip(d, 0, 1)[..., None] ** 1.4
    return center * (1 - t) + edge * t


def _surface(w: int, h: int, wall: np.ndarray, floor: np.ndarray, horizon: float) -> np.ndarray:
    """A wall and a floor with a soft horizon, so a front shot stands on something."""
    ys = np.arange(h, dtype=np.float32)[:, None, None] / h
    t = np.clip((ys - horizon) / 0.04 + 0.5, 0, 1)
    top = _linear(w, h, _shade(wall, 0.08), wall, 90)
    bottom = _linear(w, h, floor, _shade(floor, -0.12), 90)
    return top * (1 - t) + bottom * t


def _pattern(w: int, h: int, base: np.ndarray, ink: np.ndarray, kind: int, rng: random.Random) -> np.ndarray:
    """A quiet pattern made in code (dots, diagonal lines or soft circles) close to the template's colors."""
    img = Image.new("RGB", (w, h), tuple(int(v) for v in base))
    d = ImageDraw.Draw(img)
    ink_c = tuple(int(v) for v in _mix(base, ink, 0.18))
    step = int(w / rng.choice((14, 18, 22)))
    if kind == 0:
        r = max(2, step // 7)
        for y in range(0, h + step, step):
            off = (y // step % 2) * step // 2
            for x in range(-step, w + step, step):
                d.ellipse([x + off - r, y - r, x + off + r, y + r], fill=ink_c)
    elif kind == 1:
        lw = max(2, step // 6)
        for x in range(-h, w + h, step):
            d.line([(x, 0), (x + h, h)], fill=ink_c, width=lw)
    else:
        for _ in range(9):
            r = rng.randint(w // 8, w // 3)
            x, y = rng.randint(-r // 2, w), rng.randint(-r // 2, h)
            d.ellipse(
                [x - r, y - r, x + r, y + r], fill=tuple(int(v) for v in _mix(base, ink, rng.uniform(0.06, 0.14)))
            )
        img = img.filter(ImageFilter.GaussianBlur(w / 60))
    return np.asarray(img, np.float32)


def _cover(plate: Image.Image, w: int, h: int) -> np.ndarray:
    pw, ph = plate.size
    s = max(w / pw, h / ph)
    im = plate.convert("RGB").resize((max(w, round(pw * s)), max(h, round(ph * s))), Image.Resampling.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return np.asarray(im.crop((x, y, x + w, y + h)), np.float32)


def background(inp: AdInput, w: int, h: int) -> tuple[np.ndarray, bool]:
    """Returns (RGB float32 canvas, approximate). Colors come from the template, then the palette."""
    rng = random.Random(inp.seed)  # noqa: S311  (design variation, not security)
    pal = [_rgb(c) for c in inp.palette] or [np.array([240.0, 236, 228])]
    tpl = inp.template or {}
    bg = tpl.get("background") or {}
    kind = bg.get("type", "not_analyzed")
    colors = [_rgb(c) for c in bg.get("colors") or []] or pal
    variant = inp.seed % 4
    if inp.template is None or kind == "not_analyzed":
        return _soft_scene(
            pal[0], pal[min(1, len(pal) - 1)], variant, w, h, light=0.8, top_view=inp.angle == "top"
        ), False
    if kind == "solid":
        c = colors[0]
        # Variants: the same color, flat or with a very soft light falloff (never a different color).
        if variant % 2:
            return _linear(w, h, _shade(c, 0.06), _shade(c, -0.06), 90.0), False
        return np.broadcast_to(c, (h, w, 3)).astype(np.float32).copy(), False
    if kind == "gradient":
        c0, c1 = colors[0], colors[1] if len(colors) > 1 else _shade(colors[0], -0.2)
        angle = float(bg.get("angle") or 90) + (variant - 1.5) * 8
        return _linear(w, h, c0, c1, angle), False
    if kind == "pattern":
        ink = pal[1] if len(pal) > 1 and np.abs(pal[1] - colors[0]).sum() > 30 else _shade(colors[0], -0.5)
        return _pattern(w, h, colors[0], ink, variant % 3, rng), True
    # photographic: a generated plate when there is one, else a brand gradient (both approximate)
    if inp.plate is not None:
        arr = _cover(inp.plate, w, h)
        # Depth of field: the plate goes a little soft so the sharp real product stands out.
        return cv2.GaussianBlur(arr, (0, 0), 2.2 + variant * 0.4), True
    return _soft_scene(colors[0], pal[0], variant, w, h, light=0.25, top_view=inp.angle == "top"), True


def _soft_scene(
    main: np.ndarray, second: np.ndarray, variant: int, w: int, h: int, light: float, top_view: bool = False
) -> np.ndarray:
    """Four clearly different, quiet scenes from the same colors (fallback design and photographic templates
    without a plate): a gradient, a spotlight, a wall-and-floor, and a two-color diagonal."""
    a = _shade(main, light)
    if variant == 0:
        return _linear(w, h, a, _shade(main, light - 0.35), 90)
    if variant == 1:
        return _radial(w, h, _shade(main, min(0.9, light + 0.3)), _shade(main, light - 0.3))
    if variant == 2 and top_view:  # a top view lies on a surface: a second, off-center spotlight
        return _radial(w, h, _mix(_shade(main, light + 0.2), second, 0.2), _shade(main, light - 0.4), 0.38, 0.6)
    if variant == 2:
        return _surface(w, h, a, _mix(_shade(main, light - 0.25), second, 0.35), 0.66)
    return _linear(w, h, _mix(a, second, 0.25), _shade(_mix(main, second, 0.5), light - 0.2), 35)


def draw_bands_and_frame(canvas: Image.Image, tpl: dict | None) -> None:
    if not tpl:
        return
    w, h = canvas.size
    d = ImageDraw.Draw(canvas)
    for b in tpl.get("bands") or []:
        bh = int(h * float(b["heightRatio"]))
        color = hex_rgb(b["color"])
        top = b["position"] == "top"
        y0, y1 = (0, bh) if top else (h - bh, h)
        shape = b.get("shape", "straight")
        if shape == "rounded":
            d.rounded_rectangle(
                [-40, y0 - (40 if top else 0), w + 40, y1 + (0 if top else 40)], radius=bh // 2, fill=color
            )
        elif shape == "diagonal":
            pts = (
                [(0, 0), (w, 0), (w, int(bh * 0.6)), (0, bh)]
                if top
                else [(0, h - int(bh * 0.6)), (w, h - bh), (w, h), (0, h)]
            )
            d.polygon(pts, fill=color)
        elif shape == "wave":
            edge = y1 if top else y0
            pts = [(x, edge + int(math.sin(x / w * 2 * math.pi) * bh * 0.15)) for x in range(0, w + 1, 12)]
            d.polygon([(0, 0 if top else h), *pts, (w, 0 if top else h)], fill=color)
        else:
            d.rectangle([0, y0, w, y1], fill=color)
    frame = tpl.get("frame", "none")
    ink = (255, 255, 255)
    bgs = (tpl.get("background") or {}).get("colors") or []
    if bgs:
        ink = hex_rgb(readable_on(hex_rgb(bgs[0]))[0])
    m = int(w * 0.03)
    if frame == "border":
        d.rectangle([m, m, w - m, h - m], outline=ink, width=max(3, w // 200))
    elif frame == "rounded_border":
        d.rounded_rectangle([m, m, w - m, h - m], radius=w // 18, outline=ink, width=max(3, w // 200))
    elif frame == "corner_shapes":
        s = w // 9
        for x, y, sx, sy in ((m, m, 1, 1), (w - m, m, -1, 1), (m, h - m, 1, -1), (w - m, h - m, -1, -1)):
            d.line([(x, y + sy * s), (x, y), (x + sx * s, y)], fill=ink, width=max(4, w // 160))


def frame_behind_product(
    canvas: Image.Image, tpl: dict | None, slot: tuple[int, int, int, int], palette: list[str]
) -> None:
    """Shapes the template puts behind the product (a circle or a brush stroke)."""
    if not tpl or tpl.get("frame") not in ("circle_behind_product", "brush_stroke"):
        return
    x, y, sw, sh = slot
    bgc = _rgb(((tpl.get("background") or {}).get("colors") or palette or ["#F0ECE4"])[0])
    accent = _rgb(palette[1]) if len(palette) > 1 else _shade(bgc, 0.3)
    color = tuple(int(v) for v in _mix(bgc, accent, 0.55))
    layer = Image.new("L", canvas.size, 0)
    d = ImageDraw.Draw(layer)
    cx, cy, r = x + sw // 2, y + sh // 2, int(min(sw, sh) * 0.52)
    if tpl["frame"] == "circle_behind_product":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    else:
        d.rounded_rectangle([x - sw // 12, cy - sh // 5, x + sw + sw // 12, cy + sh // 3], radius=sh // 4, fill=255)
        layer = layer.filter(ImageFilter.GaussianBlur(3))
    canvas.paste(Image.new("RGB", canvas.size, color), (0, 0), layer)


# ---------------------------------------------------------------- product


def _bbox(alpha: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(alpha > 12)
    if not len(xs):
        return 0, 0, alpha.shape[1], alpha.shape[0]
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _tighten(rgba: np.ndarray, px: int) -> np.ndarray:
    if px <= 0:
        return rgba
    a = rgba[..., 3]
    eroded = cv2.erode(a, np.ones((3, 3), np.uint8), iterations=px)
    soft = cv2.GaussianBlur(eroded, (0, 0), 0.8)
    out = rgba.copy()
    out[..., 3] = np.minimum(a, soft)
    return out


def _drop_islands(rgba: np.ndarray, keep: float = 0.03) -> np.ndarray:
    """Removes small pieces left apart from the product (crumbs of the old background)."""
    hard = (rgba[..., 3] > 128).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(hard, connectivity=8)
    if n <= 2:
        return rgba
    areas = stats[1:, cv2.CC_STAT_AREA]
    big = areas.max()
    small = [i + 1 for i, a in enumerate(areas) if a < big * keep]
    if not small:
        return rgba
    out = rgba.copy()
    grow = cv2.dilate(np.isin(labels, small).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=2)
    out[..., 3] = np.where(grow > 0, 0, out[..., 3])
    return out


def slot_px(inp: AdInput, w: int, h: int) -> tuple[int, int, int, int]:
    """The product slot in pixels, inside the safe margins. Fallback: centered, 62% of the short side."""
    tpl = inp.template or {}
    m = MARGIN.get(tpl.get("margins", "normal"), MARGIN["normal"])
    s = tpl.get("productSlot")
    if s:
        x, y, sw, sh = s["x"] * w, s["y"] * h, s["w"] * w, s["h"] * h
    else:
        side = min(w, h) * 0.62
        x, y, sw, sh = (w - side) / 2, (h - side) / 2 + h * 0.03, side, side
    lo_x, lo_y, hi_x, hi_y = m * w, m * h, w - m * w, h - m * h
    x0, y0 = max(lo_x, x), max(lo_y, y)
    x1, y1 = min(hi_x, x + sw), min(hi_y, y + sh)
    if x1 - x0 < w * 0.15 or y1 - y0 < h * 0.12:  # a tiny or outside slot: use the fallback size
        side = min(w, h) * 0.5
        x0, y0, x1, y1 = (w - side) / 2, (h - side) / 2, (w + side) / 2, (h + side) / 2
    return int(x0), int(y0), int(x1 - x0), int(y1 - y0)


def place(inp: AdInput, w: int, h: int) -> tuple[np.ndarray, tuple[int, int, int, int], float]:
    """The product scaled to fit its slot (one scale for both sides: never stretched) on a transparent canvas.
    Returns (RGBA canvas-sized layer, the product's box on the canvas, the source aspect ratio)."""
    rgba = _drop_islands(_tighten(inp.product, inp.tighten))
    x0, y0, x1, y1 = _bbox(rgba[..., 3])
    crop = rgba[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    sx, sy, sw, sh = slot_px(inp, w, h)
    s = min(sw / cw, sh / ch) * max(0.6, min(1.05, inp.scale))
    nw, nh = max(1, round(cw * s)), max(1, round(ch * s))
    rot = 0
    if inp.template and inp.template.get("productSlot"):
        rot = int(inp.template["productSlot"].get("rotation") or 0)
    im = Image.fromarray(crop, "RGBA").resize((nw, nh), Image.Resampling.LANCZOS)
    if rot:
        im = im.rotate(rot, resample=Image.Resampling.BICUBIC, expand=True)
        nw, nh = im.size
    # Inside the slot, bottom-aligned for front shots (things stand on something), centered for top views.
    dx, dy = inp.shift
    # The variant's shift moves the product inside the free room of its slot (never out of the safe margins).
    free_x, free_y = max(0, sw - nw), max(0, sh - nh)
    px = sx + free_x // 2 + int(dx * free_x / 2)
    py = sy + free_y // 2 + int(dy * free_y / 2) if inp.angle == "top" else sy + free_y - int(sh * 0.02)
    m = MARGIN.get((inp.template or {}).get("margins", "normal"), MARGIN["normal"])
    px = max(int(m * w), min(w - int(m * w) - nw, px))
    py = max(int(m * h), min(h - int(m * h) - nh, py))
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    layer.paste(im, (px, py), im)
    return np.asarray(layer).copy(), (px, py, nw, nh), cw / ch


def color_match(product: np.ndarray, bg: np.ndarray, strength: float = TRANSFER_STRENGTH) -> tuple[np.ndarray, dict]:
    """Reinhard color transfer in Lab, product toward the background, at low strength and with hard limits on
    how far the mean may move. Only the product's opaque pixels count. Returns (RGBA, the applied shift)."""
    a = product[..., 3].astype(np.float32) / 255
    inside = a > 0.5
    if inside.sum() < 50:
        return product, {"dL": 0.0, "da": 0.0, "db": 0.0}
    lab = _lab(product[..., :3].astype(np.float32))
    blab = _lab(bg)
    pm, ps = lab[inside].mean(0), lab[inside].std(0) + 1e-3
    bm, bs = blab.reshape(-1, 3).mean(0), blab.reshape(-1, 3).std(0) + 1e-3
    target_m = pm + (bm - pm) * strength
    target_s = ps * np.clip(1 + (bs / ps - 1) * strength * 0.5, 0.9, 1.1)  # contrast moves at most 10%
    shift = target_m - pm
    # OpenCV Lab: L is 0..255 for 0..100, a/b are offset by 128.
    lim = np.array([MAX_L_SHIFT * 2.55, MAX_AB_SHIFT, MAX_AB_SHIFT])
    shift = np.clip(shift, -lim, lim)
    out = (lab - pm) * (target_s / ps) + pm + shift
    rgb = _from_lab(out)
    res = product.copy()
    res[..., :3] = rgb
    return res, {
        "dL": round(float(shift[0] / 2.55), 2),
        "da": round(float(shift[1]), 2),
        "db": round(float(shift[2]), 2),
    }


def _light_vector(light: dict | None) -> tuple[float, float]:
    d = (light or {}).get("direction", "top")
    vectors = {"top": (0, -1), "bottom": (0, 1), "left": (-1, 0), "right": (1, 0), "top_left": (-0.7, -0.7),
               "top_right": (0.7, -0.7), "bottom_left": (-0.7, 0.7), "bottom_right": (0.7, 0.7)}  # fmt: skip
    return vectors.get(d, (0, -1))


def shadows(canvas: np.ndarray, layer: np.ndarray, box, inp: AdInput, bg_color: np.ndarray) -> np.ndarray:
    """A contact shadow under the product and, for front and side shots, a soft cast shadow away from the
    light. The shadow color is the background darkened, never pure black."""
    h, w = canvas.shape[:2]
    px, py, nw, nh = box
    alpha = layer[..., 3].astype(np.float32) / 255
    tone = _shade(bg_color, -0.62)
    out = canvas.copy()
    # Contact: an ellipse at the product's base (top views: a soft halo-free footprint under the whole product).
    mask = np.zeros((h, w), np.float32)
    if inp.angle == "top":
        mask = cv2.GaussianBlur(alpha, (0, 0), max(4, nw / 22))
        mask = np.roll(mask, (int(nh * 0.03), int(nw * 0.015)), (0, 1)) * 0.38
    else:
        cx, base = px + nw / 2, py + nh
        cv2.ellipse(
            mask, (int(cx), int(base - nh * 0.01)), (int(nw * 0.46), max(3, int(nh * 0.045))), 0, 0, 360, 1.0, -1
        )
        mask = cv2.GaussianBlur(mask, (0, 0), max(3, nw / 30)) * 0.5
        # Cast: the silhouette squashed onto the ground, pushed away from the light.
        lx, _ = _light_vector(inp.light)
        sil = cv2.resize(alpha[py : py + nh, px : px + nw], (nw, max(2, int(nh * 0.28))), interpolation=cv2.INTER_AREA)
        cast = np.zeros((h, w), np.float32)
        ox = int(px - lx * nw * 0.22)
        oy = int(base - sil.shape[0] * 0.55)
        x0, y0 = max(0, ox), max(0, oy)
        x1, y1 = min(w, ox + sil.shape[1]), min(h, oy + sil.shape[0])
        if x1 > x0 and y1 > y0:
            cast[y0:y1, x0:x1] = sil[y0 - oy : y1 - oy, x0 - ox : x1 - ox]
            cast = cv2.GaussianBlur(cast, (0, 0), max(6, nw / 14)) * 0.22
            mask = np.maximum(mask, cast)
    mask = mask * (1 - alpha)  # never on the product itself
    out = out * (1 - mask[..., None]) + tone * mask[..., None]
    return out


def light_wrap(fg: np.ndarray, alpha: np.ndarray, bg: np.ndarray, amount: float = 0.22) -> np.ndarray:
    """A little of the background's light spills onto the product's edge, so it sits in the scene."""
    blur = cv2.GaussianBlur(bg, (0, 0), 9)
    edge = alpha - cv2.erode(alpha, np.ones((3, 3), np.uint8), iterations=5)
    edge = cv2.GaussianBlur(np.clip(edge, 0, 1), (0, 0), 2) * alpha * amount
    return fg * (1 - edge[..., None]) + blur * edge[..., None]


def grain(fg: np.ndarray, alpha: np.ndarray, bg: np.ndarray, seed: int) -> np.ndarray:
    """Adds grain to the product when the background is noisier (a photographic plate), never removes detail."""

    def noise(img: np.ndarray) -> float:
        g = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32)
        return float(np.std(g - cv2.GaussianBlur(g, (0, 0), 1.5)))

    inside = alpha > 0.5
    if inside.sum() < 50:
        return fg
    diff = noise(bg) - noise(np.where(inside[..., None], fg, np.median(fg[inside], 0)))
    if diff <= 0.5:
        return fg
    rng = np.random.default_rng(seed)
    n = rng.normal(0, min(diff, 6.0), fg.shape[:2]).astype(np.float32)[..., None]
    return fg + n * alpha[..., None]


def halo_score(final: np.ndarray, alpha: np.ndarray, product_rgb: np.ndarray) -> float:
    """How much the product's edge differs from both the product inside it and the background outside it
    (a light or dark rim left from the old background). 0 = clean."""
    hard = (alpha > 0.5).astype(np.uint8)
    if hard.sum() < 100:
        return 0.0
    ring = hard - cv2.erode(hard, np.ones((3, 3), np.uint8), iterations=2)
    inner = cv2.erode(hard, np.ones((3, 3), np.uint8), iterations=6) - cv2.erode(
        hard, np.ones((3, 3), np.uint8), iterations=10
    )
    outer = cv2.dilate(hard, np.ones((3, 3), np.uint8), iterations=6) - cv2.dilate(
        hard, np.ones((3, 3), np.uint8), iterations=3
    )
    if ring.sum() < 20 or inner.sum() < 20 or outer.sum() < 20:
        return 0.0
    lab = _lab(final)
    ring_l = lab[ring > 0][:, 0].mean()
    in_l, out_l = lab[inner > 0][:, 0].mean(), lab[outer > 0][:, 0].mean()
    lo, hi = min(in_l, out_l), max(in_l, out_l)
    over = max(0.0, ring_l - hi, lo - ring_l)  # outside the range between the two sides = a visible rim
    return round(float(over / 255), 4)


# ---------------------------------------------------------------- text and logo


def _region_extremes(img: Image.Image, box) -> list[tuple[int, int, int]]:
    reg = np.asarray(img.crop(box).convert("RGB")).reshape(-1, 3)
    lum = reg @ np.array([0.2126, 0.7152, 0.0722])
    order = np.argsort(lum)
    return [
        tuple(int(v) for v in reg[order[int(len(order) * 0.05)]]),
        tuple(int(v) for v in reg[order[int(len(order) * 0.95)]]),
    ]


def draw_text(img: Image.Image, tpl: dict | None, text: TextOptions, product_box) -> float | None:
    """Draws the enabled texts in the template's slots (or default places). Returns the worst contrast,
    or None when nothing was drawn. A soft scrim goes behind a text that would not reach 4.5:1."""
    items = [("headline", text.headline), ("price", text.price), ("tagline", text.tagline)]
    items = [(r, v.strip()) for r, v in items if v and v.strip()]
    if not items:
        return None
    w, h = img.size
    slots = {s["role"]: s for s in (tpl or {}).get("textSlots") or []}
    m = MARGIN.get((tpl or {}).get("margins", "normal"), MARGIN["normal"])
    defaults = {
        "headline": (m, m, 1 - 2 * m, 0.13),
        "tagline": (m, 1 - m - 0.08, 1 - 2 * m, 0.07),
        "price": (m, 0.2, 0.32, 0.09),
    }
    d = ImageDraw.Draw(img)
    worst = 99.0
    for role, value in items:
        s = slots.get(role)
        x, y, bw, bh = (s["x"], s["y"], s["w"], s["h"]) if s else defaults[role]
        box = (int(x * w), int(y * h), int((x + bw) * w), int((y + bh) * h))
        bw_px, bh_px = max(40, box[2] - box[0]), max(30, box[3] - box[1])
        size = int(h * (s["sizeRatio"] if s else {"headline": 0.07, "price": 0.06, "tagline": 0.04}[role]))
        layout = fit_text(value, text.font, bw_px, bh_px, 2, max(16, size), 14)
        extremes = _region_extremes(img, box)
        color_hex, _ = readable_on(tuple(int(sum(c) / 2) for c in zip(*extremes, strict=False)))
        c_rgb = hex_rgb(color_hex)
        c = min(contrast(c_rgb, e) for e in extremes)
        if c < MIN_TEXT_CONTRAST:
            scrim_rgb = (0, 0, 0) if color_hex == "#FFFFFF" else (255, 255, 255)
            pad = int(layout.size * 0.35)
            over = Image.new("RGBA", img.size, (0, 0, 0, 0))
            ImageDraw.Draw(over).rounded_rectangle(
                [box[0] - pad, box[1] - pad, box[0] + layout.width + 2 * pad, box[1] + layout.height + pad],
                radius=pad,
                fill=(*scrim_rgb, 150),
            )
            img.paste(Image.alpha_composite(img.convert("RGBA"), over).convert("RGB"))
            d = ImageDraw.Draw(img)
            c = max(
                c,
                contrast(c_rgb, tuple(int(a * 0.41 + b * 0.59) for a, b in zip(extremes[0], scrim_rgb, strict=False))),
            )
        worst = min(worst, c)
        f = font(text.font, layout.size)
        align = (s or {}).get("align", "center")
        line_h = int(layout.size * 1.35)
        for i, line in enumerate(layout.lines):
            lw = f.getlength(visual(line))
            lx = box[0] + {"start": bw_px - lw, "end": 0, "center": (bw_px - lw) / 2}.get(align, (bw_px - lw) / 2)
            d.text((lx, box[1] + i * line_h), visual(line), font=f, fill=c_rgb)
    return round(worst, 2)


def draw_logo(img: Image.Image, logo: Image.Image | None, tpl: dict | None) -> None:
    if logo is None:
        return
    w, h = img.size
    s = (tpl or {}).get("logoSlot")
    m = MARGIN.get((tpl or {}).get("margins", "normal"), MARGIN["normal"])
    if s:
        box_w, box_h = int(s["w"] * w), int(s["h"] * h)
        x, y = int(s["x"] * w), int(s["y"] * h)
    else:
        box_w = box_h = int(w * 0.14)
        x, y = int(w - m * w - box_w), int(m * h)
    lg = logo.convert("RGBA")
    k = min(box_w / lg.width, box_h / lg.height)
    lg = lg.resize((max(1, int(lg.width * k)), max(1, int(lg.height * k))), Image.Resampling.LANCZOS)
    # A light badge behind the logo when the area behind it is busy or close to the logo's colors.
    reg = np.asarray(img.crop((x, y, x + lg.width, y + lg.height)).convert("L"), np.float32)
    if reg.size and reg.std() > 28:
        pad = max(6, lg.width // 10)
        badge = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(badge).rounded_rectangle(
            [x - pad, y - pad, x + lg.width + pad, y + lg.height + pad], radius=pad, fill=(255, 255, 255, 220)
        )
        img.paste(Image.alpha_composite(img.convert("RGBA"), badge).convert("RGB"))
    img.paste(lg, (x, y), lg)


# ---------------------------------------------------------------- the pipeline


def render(inp: AdInput) -> AdResult:
    w, h = FORMAT_SIZE.get(inp.fmt, FORMAT_SIZE["1:1"])
    bg, approximate = background(inp, w, h)
    canvas = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8))
    draw_bands_and_frame(canvas, inp.template)
    slot = slot_px(inp, w, h)
    frame_behind_product(canvas, inp.template, slot, inp.palette)
    bg = np.asarray(canvas, np.float32)

    layer, box, src_aspect = place(inp, w, h)
    px, py, nw, nh = box
    around = bg[max(0, py - nh // 4) : min(h, py + nh + nh // 4), max(0, px - nw // 4) : min(w, px + nw + nw // 4)]
    matched, shift = color_match(layer, around if around.size else bg)
    alpha = matched[..., 3].astype(np.float32) / 255
    bg_color = np.median(around.reshape(-1, 3), 0) if around.size else bg.reshape(-1, 3).mean(0)

    scene = shadows(bg, matched, box, inp, bg_color)
    fg = matched[..., :3].astype(np.float32)
    fg = light_wrap(fg, alpha, scene)
    if inp.plate is not None and (inp.template or {}).get("background", {}).get("type") == "photographic":
        fg = grain(fg, alpha, scene, inp.seed)  # only a photographic plate has grain worth matching
    comp = scene * (1 - alpha[..., None]) + fg * alpha[..., None]

    # Polish: a gentle vignette and a light unsharp mask on the product only.
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - 0.06 * (((xs - w / 2) / (w / 2)) ** 2 + ((ys - h / 2) / (h / 2)) ** 2)
    comp = comp * v[..., None]
    sharp = cv2.addWeighted(comp, 1.25, cv2.GaussianBlur(comp, (0, 0), 1.2), -0.25, 0)
    comp = comp * (1 - alpha[..., None]) + sharp * alpha[..., None]
    comp_u8 = np.clip(comp, 0, 255).astype(np.uint8)

    halo = halo_score(comp_u8, alpha, matched[..., :3])
    base = Image.fromarray(comp_u8)
    draw_logo(base, inp.logo, inp.template)
    final = base.copy()
    text_contrast = draw_text(final, inp.template, inp.text, box)

    coverage = float((alpha > 0.5).sum() / (w * h))
    m = MARGIN.get((inp.template or {}).get("margins", "normal"), MARGIN["normal"])
    inside = px >= m * w - 2 and py >= m * h - 2 and px + nw <= w - m * w + 2 and py + nh <= h - m * h + 2
    rot = bool(inp.template and (inp.template.get("productSlot") or {}).get("rotation"))
    placed_aspect = nw / nh
    gates = {
        "coverage": MIN_COVERAGE <= coverage <= MAX_COVERAGE,
        "margins": inside,
        "halo": halo <= HALO_LIMIT,
        "no_stretch": rot or abs(placed_aspect / src_aspect - 1) <= 0.03,
        "color_limits": abs(shift["dL"]) <= MAX_L_SHIFT + 0.01
        and max(abs(shift["da"]), abs(shift["db"])) <= MAX_AB_SHIFT + 0.01,
        "text_contrast": text_contrast is None or text_contrast >= MIN_TEXT_CONTRAST,
    }
    score = 100
    score -= 0 if gates["coverage"] else 25
    score -= 0 if gates["margins"] else 20
    score -= int(min(30, halo * 200))
    score -= 0 if gates["no_stretch"] else 30
    score -= 0 if gates["text_contrast"] else 20
    score -= 8 if approximate else 0
    warnings = ["approximate_background"] if approximate else []
    return AdResult(
        image=final, base=base, gates=gates, score=max(0, min(100, score)), warnings=warnings,
        approximate_background=approximate,
        metrics={"coverage": round(coverage, 4), "halo": halo, "aspect_src": round(src_aspect, 4),
                 "aspect_placed": round(placed_aspect, 4), **{f"shift_{k}": v for k, v in shift.items()},
                 "text_contrast": text_contrast or 0.0},
    )  # fmt: skip


# ---------------------------------------------------------------- diversity and checks


def dhash(img: Image.Image, size: int = 8) -> int:
    """A 64-bit difference hash: near-identical images have a small Hamming distance."""
    g = np.asarray(img.convert("L").resize((size + 1, size), Image.Resampling.LANCZOS), np.int16)
    bits = (g[:, 1:] > g[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


MIN_DISTANCE = 6  # dHash bits between any two variants


def ssim(a: np.ndarray, b: np.ndarray) -> float:
    """Structural similarity of two grayscale images of the same size (used to check that an AI scene kept the
    real product intact, Mode B)."""
    a, b = a.astype(np.float64), b.astype(np.float64)
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    mu_a, mu_b = cv2.GaussianBlur(a, (11, 11), 1.5), cv2.GaussianBlur(b, (11, 11), 1.5)
    va = cv2.GaussianBlur(a * a, (11, 11), 1.5) - mu_a**2
    vb = cv2.GaussianBlur(b * b, (11, 11), 1.5) - mu_b**2
    cov = cv2.GaussianBlur(a * b, (11, 11), 1.5) - mu_a * mu_b
    m = ((2 * mu_a * mu_b + c1) * (2 * cov + c2)) / ((mu_a**2 + mu_b**2 + c1) * (va + vb + c2))
    return float(m.mean())


def opaque(rgb: np.ndarray) -> np.ndarray:
    """The original photo used as is ("use original"): an RGBA with a fully opaque alpha."""
    return np.dstack([rgb, np.full(rgb.shape[:2], 255, np.uint8)])


def to_hex(c) -> str:
    return rgb_hex(c)
