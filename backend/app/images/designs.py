"""Quick designs: complete ads drawn in code around the real product photo (no model, no cost).

A design is a layout idea (badge, night, split, diagonal, spotlight, band, frame, corner) drawn from the brand's
own color roles and font, on a scene chosen for the business type (wood and warm lights for food, a clean
studio for a pharmacy or a shop). The owner's old designs steer it: their band, frame, text position and logo
position push the matching ideas first. Each idea has its own random choices (scene variant, product size and
angle, element shapes), so runs do not repeat.

Text is only what the caller passes (product name, typed tagline and call to action, the product's price), and
nothing is drawn when a text is None. The logo is drawn only when asked.
"""

from __future__ import annotations

import colorsys
import math
import random
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from app.images.kinds import KINDS, Kind
from app.images.overlay import contrast, fit_text, font, hex_rgb, visual
from app.images.product_ad import FORMAT_SIZE, _drop_islands

IDEAS = ("badge", "night", "split", "diagonal", "spotlight", "band", "frame", "corner")
# Scene by business type, used only when the owner's old designs did not show one. Any product works on any scene:
# a meal or a sandwich (warm wood), a medicine box or a cream (clean pale counter), clothes or devices (studio).
IDEA_NOTES = {
    "badge": "a big badge (octagon or circle) holding the name above the product, warm scene",
    "night": "a dark, dramatic scene with a glowing product and a big light headline",
    "split": "a pale scene with a colored block on one side holding the name",
    "diagonal": "bold diagonal color stripes behind the product, a white pill headline",
    "spotlight": "a seamless studio sweep with a spotlight on the product",
    "band": "a solid or wavy color band at the bottom holding the name",
    "frame": "a pale scene inside a double rounded frame, a quiet pattern",
    "corner": "a big colored quarter circle in the top corner holding the name",
}
FOOD = {"restaurant", "cafe", "bakery", "food", "coffee", "sweets", "juice", "مطعم", "كافيه", "حلوان"}
CLEAN = {"pharmacy", "clinic", "beauty", "salon", "cosmetic", "صيدلي", "عياد", "تجميل"}
MIN_CONTRAST = 4.5


# ---------------------------------------------------------------- inputs


@dataclass
class DesignText:
    headline: str | None = None  # product name or typed text
    tagline: str | None = None  # typed only
    cta: str | None = None  # typed only (the screen pre-fills an editable suggestion)
    price: str | None = None  # from the product record, formatted; None = no price


@dataclass
class Roles:
    """Color roles taken from the brand: main (most vivid), deep (darkest), accent (a second strong color),
    light (a pale tint). Always RGB tuples."""

    main: tuple[int, int, int]
    deep: tuple[int, int, int]
    accent: tuple[int, int, int]
    light: tuple[int, int, int]


@dataclass
class SceneSpec:
    """The scene, read from the owner's old backgrounds in code (style_measure.scene), else from the business
    type. surface: wood | stone | studio. mood: bright | dark | pale."""

    surface: str = "studio"
    mood: str = "bright"
    wall: tuple[int, int, int] | None = None
    floor: tuple[int, int, int] | None = None
    temperature: str = "neutral"
    lights: int = 14  # out-of-focus lights in the back
    pattern: bool = False
    soft: bool = True
    horizon: float = 0.6
    source: str = "business_type"  # old_designs | business_type
    force_mood: str | None = None  # an AI layout idea may set the mood


def scene_from(measures: list[dict], business_type: str | None, product_kind: Kind | None = None) -> SceneSpec:
    """Majority vote over the old designs' measured scenes; the product kind (else the business type) fills what
    was not seen."""
    surface0 = (
        product_kind.scene
        if product_kind
        else {"warm": "wood", "clean": "stone"}.get(scene_for(business_type), "studio")
    )
    base = SceneSpec(
        surface=surface0,
        temperature="warm" if surface0 == "wood" else "neutral",
        lights=30 if surface0 == "wood" else 12,
    )
    ms = [m for m in measures or [] if m.get("known")]
    if not ms:
        return base

    def vote(key, default):
        vals = [m.get(key) for m in ms if m.get(key) not in (None, "none", "textured")]
        return max(set(vals), key=vals.count) if vals else default

    bright = sum(m["brightness"] for m in ms) / len(ms)
    surface = vote("surface", base.surface)
    surface = {"plain": "studio"}.get(surface, surface)
    walls = [hex_rgb(m["wall"]) for m in ms if m.get("wall")]
    floors = [hex_rgb(m["floor"]) for m in ms if m.get("floor")]
    avg = lambda cs: tuple(int(sum(c[i] for c in cs) / len(cs)) for i in range(3)) if cs else None  # noqa: E731
    horizons = sorted(m["horizon"] for m in ms if m.get("horizon"))
    return SceneSpec(
        surface=surface,
        mood="dark" if bright < 0.33 else "pale" if bright > 0.68 else "bright",
        wall=avg(walls),
        floor=avg(floors),
        temperature=vote("temperature", base.temperature),
        lights=max(base.lights // 2, min(40, 8 * max(m.get("bokeh", 0) for m in ms)))
        if any(m.get("bokeh", 0) >= 2 for m in ms)
        else base.lights,
        pattern=sum(1 for m in ms if m.get("pattern")) * 2 >= len(ms),
        soft=sum(1 for m in ms if m.get("soft")) * 2 >= len(ms) or surface == "wood",
        horizon=max(0.52, min(0.68, horizons[len(horizons) // 2])) if horizons else 0.6,
        source="old_designs",
    )


@dataclass
class DesignInput:
    product: np.ndarray  # RGBA cutout
    roles: Roles
    idea: str
    fmt: str = "4:5"
    text: DesignText = field(default_factory=DesignText)
    logo: Image.Image | None = None  # None = no logo
    logo_position: str = "top_end"
    scene: SceneSpec = field(default_factory=SceneSpec)
    font: str | None = None
    seed: int = 0
    kind: Kind = KINDS["general"]


@dataclass
class DesignResult:
    image: Image.Image
    product_box: tuple[int, int, int, int]
    coverage: float
    text_contrast: float | None
    idea: str


# ---------------------------------------------------------------- colors


def _hsv(c):
    return colorsys.rgb_to_hsv(*(v / 255 for v in c))


def _rgb_from_hsv(h, s, v):
    return tuple(int(round(x * 255)) for x in colorsys.hsv_to_rgb(h, max(0, min(1, s)), max(0, min(1, v))))


def _mix(a, b, t: float):
    return tuple(int(round(x * (1 - t) + y * t)) for x, y in zip(a, b, strict=True))


def roles_from(colors: list[str]) -> Roles:
    """Brand colors (hex, most important first) -> color roles. Missing roles are derived from the main color."""
    rgb = [hex_rgb(c) for c in colors if c] or [(227, 111, 28)]
    main = max(rgb, key=lambda c: _hsv(c)[1] * (0.4 + _hsv(c)[2]))
    h, s, v = _hsv(main)
    darks = [c for c in rgb if _hsv(c)[2] < 0.5]
    deep = min(darks, key=lambda c: _hsv(c)[2]) if darks else _rgb_from_hsv(h, min(1, s + 0.1), 0.32)
    others = [c for c in rgb if c not in (main, deep) and _hsv(c)[1] > 0.35 and abs(_hsv(c)[0] - h) > 0.03]
    # The accent: another strong brand color, else a deeper, redder neighbor of the main color.
    accent = others[0] if others else _rgb_from_hsv((h - 0.05) % 1, min(1, s + 0.1), max(0.35, v * 0.55))
    lights = [c for c in rgb if _hsv(c)[2] > 0.85 and _hsv(c)[1] < 0.25]
    light = lights[0] if lights else _mix(main, (255, 255, 255), 0.88)
    return Roles(main=main, deep=deep, accent=accent, light=light)


def scene_for(business_type: str | None) -> str:
    b = (business_type or "").lower()
    if any(k in b for k in FOOD):
        return "warm"
    if any(k in b for k in CLEAN):
        return "clean"
    return "studio"


def rank_ideas(profile_layout: dict | None, templates: list[dict] | None) -> list[str]:
    """The brand's old designs push the matching ideas to the front (badge text on top, bands, frames)."""
    score = dict.fromkeys(IDEAS, 0.0)
    lay = profile_layout or {}
    if lay.get("band", {}).get("present") or lay.get("band_shape") not in (None, "none"):
        score["band"] += 2
    if lay.get("text_position") == "top":
        score["badge"] += 1
        score["night"] += 1
    if lay.get("text_style") in ("boxed", "badge", "label"):
        score["badge"] += 2
    for t in templates or []:
        v = t.get("value") or {}
        if v.get("frame") in ("border", "rounded_border"):
            score["frame"] += 1
        if v.get("frame") == "corner_shapes":
            score["corner"] += 1.5
        if v.get("bands"):
            score["band"] += 1
        if (v.get("background") or {}).get("type") == "photographic":
            score["spotlight"] += 0.5
            score["badge"] += 0.5
    return sorted(IDEAS, key=lambda k: -score[k])


def pick_ideas(ranked: list[str], count: int, seed: int) -> list[str]:
    """count ideas: the brand's best match first, the rest varied run to run (never the same idea twice)."""
    rng = random.Random(seed)  # noqa: S311  (design variety, not security)
    first = ranked[: max(1, count // 2)]
    rest = [i for i in ranked if i not in first]
    rng.shuffle(rest)
    return (first + rest)[:count]


# ---------------------------------------------------------------- drawing helpers


class Canvas:
    def __init__(self, w: int, h: int, rng: random.Random):
        self.w, self.h, self.rng = w, h, rng
        self.u = min(w, h) / 1080  # one unit = 1 px on a 1080 canvas

    def lin(self, c0, c1, angle=90.0) -> np.ndarray:
        a = math.radians(angle)
        yy, xx = np.mgrid[0 : self.h, 0 : self.w].astype(np.float32)
        t = np.clip(((xx / self.w - 0.5) * math.cos(a) + (yy / self.h - 0.5) * math.sin(a)) + 0.5, 0, 1)[..., None]
        return np.array(c0, np.float32) * (1 - t) + np.array(c1, np.float32) * t

    def radial(self, base: np.ndarray, glow, cx, cy, r, strength=1.0) -> np.ndarray:
        yy, xx = np.mgrid[0 : self.h, 0 : self.w].astype(np.float32)
        d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r
        t = (np.clip(1 - d, 0, 1) ** 1.6 * strength)[..., None]
        return base * (1 - t) + np.array(glow, np.float32) * t

    def bokeh(self, arr: np.ndarray, colors, n: int, y1: float) -> np.ndarray:
        layer = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        for _ in range(n):
            r = self.rng.uniform(16, 70) * self.u
            x, y = self.rng.uniform(-50, self.w + 50), self.rng.uniform(0, y1)
            col = colors[self.rng.randrange(len(colors))]
            d.ellipse([x - r, y - r, x + r, y + r], fill=(*col, int(self.rng.uniform(50, 150))))
        layer = layer.filter(ImageFilter.GaussianBlur(10 * self.u))
        base = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).convert("RGBA")
        base.alpha_composite(layer)
        return np.asarray(base, np.float32)[..., :3]

    def wood(self, light, dark, y0: int) -> np.ndarray:
        """A table top seen at an angle: planks, grain, darker and softer far away."""
        th, w = self.h - y0, self.w
        nrng = np.random.default_rng(self.rng.randrange(1, 10_000))
        yy, xx = np.mgrid[0:th, 0 : w * 2].astype(np.float32)
        pw = 190 * self.u
        plank = (xx // pw) % 2
        grain = np.sin(xx / (9 * self.u) + np.sin(yy / (37 * self.u)) * 3 + plank * 2) * 0.5 + 0.5
        noise = cv2.GaussianBlur(nrng.normal(0, 1, (th, w * 2)).astype(np.float32), (0, 0), 2)
        t = np.clip(0.55 + 0.25 * grain + 0.08 * noise - 0.12 * plank, 0, 1)[..., None]
        tex = np.array(dark, np.float32) * (1 - t) + np.array(light, np.float32) * t
        tex[(xx % pw) < 3 * self.u] *= 0.55
        src = np.float32([[0, 0], [w * 2, 0], [w * 2, th], [0, th]])
        dst = np.float32([[w * 0.2, 0], [w * 0.8, 0], [w * 1.35, th], [-w * 0.35, th]])
        tex = cv2.warpPerspective(
            tex.astype(np.uint8), cv2.getPerspectiveTransform(src, dst), (w, th), borderMode=cv2.BORDER_REFLECT
        ).astype(np.float32)
        tex *= np.linspace(0.55, 1.0, th)[:, None, None]
        far = cv2.GaussianBlur(tex, (0, 0), 5)
        k = np.clip(np.linspace(1, 0, th) * 1.6 - 0.3, 0, 1)[:, None, None]
        return tex * (1 - k) + far * k

    def stone(self, light, y0: int) -> np.ndarray:
        """A pale counter (clean scenes): soft speckle, a light sheen."""
        th = self.h - y0
        nrng = np.random.default_rng(self.rng.randrange(1, 10_000))
        n = cv2.GaussianBlur(nrng.normal(0, 1, (th, self.w)).astype(np.float32), (0, 0), 3)
        base = np.broadcast_to(np.array(light, np.float32), (th, self.w, 3)) * (0.97 + 0.02 * n[..., None])
        return base * np.linspace(0.9, 1.0, th)[:, None, None]

    def stars(self, color, alpha: int, step: float, limit_y: float | None = None) -> Image.Image:
        """A quiet eight-point star lattice drawn in code."""
        layer = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        step = int(step * self.u)
        for y in range(-step, self.h + step, step):
            if limit_y is not None and y > limit_y:
                break
            for x in range(-step, self.w + step, step):
                ox = x + (step // 2 if (y // step) % 2 else 0)
                pts = []
                for i in range(16):
                    rr = step * (0.32 if i % 2 == 0 else 0.18)
                    a = math.pi / 8 * i
                    pts.append((ox + rr * math.cos(a), y + rr * math.sin(a)))
                d.polygon(pts, outline=(*color, alpha), width=max(2, int(3 * self.u)))
        return layer


def _img(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).convert("RGBA")


def _octagon(cx, cy, r):
    return [
        (cx + r * math.cos(math.pi / 8 + i * math.pi / 4), cy + r * math.sin(math.pi / 8 + i * math.pi / 4))
        for i in range(8)
    ]


def _vignette(c: Image.Image, amount: float) -> Image.Image:
    w, h = c.size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - amount * (((xx - w / 2) / (w / 1.2)) ** 2 + ((yy - h / 2) / (h / 1.2)) ** 2)
    arr = np.asarray(c).astype(np.float32)
    arr[..., :3] *= np.clip(v, 0, 1)[..., None]
    return Image.fromarray(arr.astype(np.uint8))


class Writer:
    """Draws text that fits its box, readable on what is behind it; keeps the worst contrast."""

    def __init__(self, family: str | None):
        self.family = family
        self.worst: float | None = None

    def put(self, c: Image.Image, s: str | None, cx, cy, box_w, size, fill, behind=None, shadow=True, lines=1):
        if not s:
            return 0
        lay = fit_text(s, self.family, int(box_w), int(size * 1.4 * lines), lines, int(size), max(14, int(size * 0.45)))
        f = font(self.family, lay.size)
        asc, desc = f.getmetrics()
        line_h = int(lay.size * 1.3)
        top = cy - line_h * len(lay.lines) / 2
        if shadow:
            sh = Image.new("RGBA", c.size, (0, 0, 0, 0))
            dsh = ImageDraw.Draw(sh)
        d = ImageDraw.Draw(c)
        for i, line in enumerate(lay.lines):
            v = visual(line)
            x = cx - f.getlength(v) / 2
            y = top + i * line_h + (line_h - asc - desc) / 2
            if shadow:
                dsh.text((x, y + lay.size * 0.05), v, font=f, fill=(20, 6, 0, 150))
            d.text((x, y), v, font=f, fill=fill)
        if shadow:
            c.alpha_composite(sh.filter(ImageFilter.GaussianBlur(lay.size * 0.06)))
            d = ImageDraw.Draw(c)
            for i, line in enumerate(lay.lines):  # redraw on top of the shadow
                v = visual(line)
                d.text((cx - f.getlength(v) / 2, top + i * line_h + (line_h - asc - desc) / 2), v, font=f, fill=fill)
        if behind is None:
            region = np.asarray(
                c.convert("RGB").crop(
                    (
                        int(cx - lay.width / 2),
                        int(top),
                        int(cx + lay.width / 2) + 1,
                        int(top + line_h * len(lay.lines)) + 1,
                    )
                )
            )
            behind = tuple(int(v) for v in np.median(region.reshape(-1, 3), 0)) if region.size else (0, 0, 0)
        ratio = contrast(fill, behind)
        self.worst = ratio if self.worst is None else min(self.worst, ratio)
        return lay.width


def readable(bg, light=(255, 255, 255), dark=(30, 12, 4)):
    return light if contrast(light, bg) >= contrast(dark, bg) else dark


def pill(c, wr: Writer, s, cx, cy, size, fill, unit):
    """A rounded button with its text; the text color is computed for the fill."""
    if not s:
        return
    f = font(wr.family, int(size))
    tw = min(f.getlength(visual(s)), c.size[0] * 0.8)
    pad_x, h = 44 * unit, size * 1.7
    ImageDraw.Draw(c).rounded_rectangle(
        [cx - tw / 2 - pad_x, cy - h / 2, cx + tw / 2 + pad_x, cy + h / 2], radius=h / 2, fill=fill
    )
    tc = readable(fill)
    wr.put(c, s, cx, cy, tw + 10, size, tc, behind=fill, shadow=False)


def price_tag(c, wr: Writer, s, cx, cy, roles: Roles, unit):
    """A round price sticker (only when the product has a price)."""
    if not s:
        return
    r = 92 * unit
    d = ImageDraw.Draw(c)
    d.ellipse([cx - r - 6 * unit, cy - r - 6 * unit, cx + r + 6 * unit, cy + r + 6 * unit], fill=roles.light)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=roles.accent)
    wr.put(c, s, cx, cy, r * 1.6, 46 * unit, readable(roles.accent), behind=roles.accent, shadow=False)


def put_logo(c: Image.Image, logo: Image.Image | None, position: str, unit: float, avoid_top=False, inset=0.0):
    if logo is None:
        return
    w, h = c.size
    size = int(118 * unit)
    lg = logo.convert("RGBA")
    k = size / max(lg.size)
    lg = lg.resize((max(1, int(lg.width * k)), max(1, int(lg.height * k))), Image.Resampling.LANCZOS)
    m = int((56 + inset) * unit)
    top = position.startswith("top") and not avoid_top
    y = m if top else h - m - lg.height
    x = {"start": w - m - lg.width, "end": m, "center": (w - lg.width) // 2}.get(
        position.split("_")[-1], w - m - lg.width
    )
    # RTL: "start" is the right side. A light plate when the area behind the logo is busy.
    region = np.asarray(c.convert("L").crop((x, y, x + lg.width, y + lg.height)), np.float32)
    if region.size and region.std() > 30:
        ImageDraw.Draw(c).rounded_rectangle(
            [x - 10 * unit, y - 10 * unit, x + lg.width + 10 * unit, y + lg.height + 10 * unit],
            radius=20 * unit,
            fill=(255, 255, 255),
        )
    c.alpha_composite(lg, (x, y))


def place(
    c: Image.Image,
    product: np.ndarray,
    width: float,
    cx: float,
    bottom: float,
    rot: float,
    light,
    shadow,
    edge_light: float = 0.22,
    max_h: float = 0.62,
):
    """The real product (a meal, a box, a bottle, a piece of clothing): fitted by width (one scale, never
    stretched), a soft drop shadow and contact shadow in
    the scene's dark tone, and a little of the scene's light on the edge. Returns its box."""
    p = Image.fromarray(product)
    if rot:
        p = p.rotate(rot, resample=Image.Resampling.BICUBIC, expand=True)
    w, h = c.size
    k = min(width / p.width, (h * max_h) / p.height)
    p = p.resize((max(1, int(p.width * k)), max(1, int(p.height * k))), Image.Resampling.LANCZOS)
    x, y = int(cx - p.width / 2), int(bottom - p.height)
    x, y = max(0, min(w - p.width, x)), max(0, min(h - p.height, y))
    a = np.asarray(p)[..., 3].astype(np.float32) / 255
    sh = Image.new("L", c.size, 0)
    sh.paste(Image.fromarray((a * 255).astype(np.uint8)), (x + int(p.width * 0.03), y + int(p.height * 0.05)))
    sh = sh.filter(ImageFilter.GaussianBlur(p.width * 0.035)).point(lambda v: int(v * 0.55))
    c.alpha_composite(Image.merge("RGBA", [Image.new("L", c.size, v) for v in shadow] + [sh]))
    ell = Image.new("L", c.size, 0)
    bt = y + p.height
    ImageDraw.Draw(ell).ellipse(
        [x + p.width * 0.1, bt - p.height * 0.06, x + p.width * 0.9, bt + p.height * 0.05], fill=160
    )
    c.alpha_composite(
        Image.merge(
            "RGBA", [Image.new("L", c.size, v) for v in shadow] + [ell.filter(ImageFilter.GaussianBlur(p.width * 0.05))]
        )
    )
    arr = np.asarray(p).astype(np.float32)
    edge = a - cv2.erode(a, np.ones((3, 3), np.uint8), iterations=6)
    edge = cv2.GaussianBlur(np.clip(edge, 0, 1), (0, 0), 3) * a * edge_light
    arr[..., :3] = arr[..., :3] * (1 - edge[..., None]) + np.array(light, np.float32) * edge[..., None]
    c.alpha_composite(Image.fromarray(arr.astype(np.uint8)), (x, y))
    return x, y, p.width, p.height


# ---------------------------------------------------------------- scenes


def scene(
    cv: Canvas, roles: Roles, spec: SceneSpec, mood: str | None = None, horizon: float | None = None
) -> np.ndarray:
    """The back wall (brand colors, tinted toward the old backgrounds' wall color), out-of-focus lights and the
    surface the product stands on, as the old designs showed them."""
    w, h = cv.w, cv.h
    r = roles
    mood = spec.force_mood or mood or spec.mood
    horizon = spec.horizon if spec.source == "old_designs" else (horizon or spec.horizon)
    tint = (
        (255, 214, 160)
        if spec.temperature == "warm"
        else (210, 228, 255)
        if spec.temperature == "cool"
        else (255, 246, 236)
    )
    wall = _mix(r.main, spec.wall, 0.45) if spec.wall else r.main
    if mood == "dark":
        top, bottom, glow = _mix(r.deep, (0, 0, 0), 0.55), _mix(r.deep, (0, 0, 0), 0.75), _mix(r.main, tint, 0.15)
    elif mood == "pale":
        top, bottom, glow = _mix(r.light, (255, 255, 255), 0.3), r.light, _mix((255, 250, 240), tint, 0.3)
    else:
        top, bottom, glow = _mix(wall, (255, 255, 255), 0.08), _mix(wall, r.deep, 0.35), _mix(wall, tint, 0.55)
    arr = cv.radial(cv.lin(top, bottom), glow, w / 2, h * horizon - 80 * cv.u, 650 * cv.u, 0.55)
    y0 = int(h * horizon)
    if spec.surface == "studio":
        floor = cv.lin(_mix(bottom, glow, 0.25), _mix(bottom, (0, 0, 0), 0.25))
        t = np.clip((np.arange(h)[:, None, None] - y0) / (h * 0.12), 0, 1)
        return arr * (1 - t) + floor * t
    if spec.lights:
        lights = [_mix(glow, (255, 255, 255), 0.4), glow, _mix(r.main, tint, 0.5)]
        arr = cv.bokeh(arr, lights, spec.lights, h * horizon)
    if spec.surface == "wood":
        wl = spec.floor if spec.floor and mood != "dark" else _mix(r.main, (176, 112, 62), 0.6)
        if mood == "dark":
            wl = (110, 62, 30)
        arr[y0:] = cv.wood(wl, _mix(wl, (0, 0, 0), 0.55), y0)
    else:
        arr[y0:] = cv.stone(_mix(spec.floor or r.light, (255, 255, 255), 0.5), y0)
    edge = np.exp(-(((np.arange(h) - y0) / (6.0 * cv.u)) ** 2))[:, None, None]
    return arr * (1 - edge * 0.3) + np.array(glow, np.float32) * edge * 0.3


# ---------------------------------------------------------------- ideas


def render(inp: DesignInput) -> DesignResult:
    w, h = FORMAT_SIZE.get(inp.fmt, FORMAT_SIZE["4:5"])
    rng = random.Random(inp.seed)  # noqa: S311  (design variety, not security)
    cv = Canvas(w, h, rng)
    u, r, t = cv.u, inp.roles, inp.text
    wr = Writer(inp.font)
    prod = _drop_islands(inp.product, keep=0.08)
    ys, xs = np.nonzero(prod[..., 3] > 20)
    prod = prod[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1] if len(xs) else prod
    tall = h / w > 1.4
    pw = w * rng.uniform(0.6, 0.7) * (1.1 if tall else 1.0)
    tilt = rng.choice((-1, 1)) * rng.uniform(inp.kind.max_tilt * 0.3, inp.kind.max_tilt) if inp.kind.max_tilt else 0.0
    white = (255, 255, 255)
    idea = inp.idea

    def put(*args):
        # A square leaves less room above the product for the name: the product stays a bit shorter there.
        return place(*args, edge_light=inp.kind.edge_light, max_h=0.62 if h / w >= 1.2 else 0.5)

    avoid_logo_top = False

    if idea == "badge":
        c = _img(scene(cv, r, inp.scene, "bright", 0.58))
        if inp.scene.pattern or rng.random() < 0.3:
            c.alpha_composite(cv.stars(_mix(r.light, white, 0.5), 26, 120, limit_y=h * 0.58))
        cy, rad = 0.2 * h, 250 * u
        if t.headline:
            glow = Image.new("RGBA", c.size, (0, 0, 0, 0))
            shape = _octagon if rng.random() < 0.6 else (lambda x, y, rr: None)
            if shape(0, 0, 1) is None:
                ImageDraw.Draw(glow).ellipse(
                    [w / 2 - rad, cy + 14 * u - rad, w / 2 + rad, cy + 14 * u + rad], fill=(40, 0, 0, 160)
                )
            else:
                ImageDraw.Draw(glow).polygon(_octagon(w / 2, cy + 14 * u, rad), fill=(40, 0, 0, 160))
            c.alpha_composite(glow.filter(ImageFilter.GaussianBlur(16 * u)))
            d = ImageDraw.Draw(c)
            if shape(0, 0, 1) is None:
                d.ellipse([w / 2 - rad, cy - rad, w / 2 + rad, cy + rad], fill=r.light)
                d.ellipse(
                    [w / 2 - rad + 14 * u, cy - rad + 14 * u, w / 2 + rad - 14 * u, cy + rad - 14 * u], fill=r.accent
                )
            else:
                d.polygon(_octagon(w / 2, cy, rad), fill=r.light)
                d.polygon(_octagon(w / 2, cy, rad - 14 * u), fill=r.accent)
                d.polygon(
                    _octagon(w / 2, cy, rad - 36 * u), outline=_mix(r.light, r.accent, 0.3), width=max(2, int(4 * u))
                )
            wr.put(c, t.headline, w / 2, cy, rad * 1.45, 92 * u, readable(r.accent), behind=r.accent, lines=2)
            wr.put(c, t.tagline, w / 2, cy + rad + 40 * u, w * 0.8, 40 * u, readable(r.main))
        box = put(c, prod, pw, w / 2, h - 150 * u, tilt, _mix(r.main, white, 0.5), _mix(r.deep, (0, 0, 0), 0.5))
        pill(c, wr, t.cta, w / 2, h - 82 * u, 44 * u, r.accent, u)
        price_tag(c, wr, t.price, w - 150 * u, h * 0.5, r, u)
        out = _vignette(c, 0.28)

    elif idea == "night":
        c = _img(scene(cv, r, inp.scene, "dark", 0.56))
        y = 0.17 * h
        wr.put(c, t.headline, w / 2, y, w * 0.86, 112 * u, white, lines=2)
        if t.headline:
            ImageDraw.Draw(c).rounded_rectangle(
                [w / 2 - 110 * u, y + 82 * u, w / 2 + 110 * u, y + 90 * u], radius=4 * u, fill=r.main
            )
        wr.put(c, t.tagline, w / 2, y + 140 * u, w * 0.8, 44 * u, _mix(r.main, white, 0.55), shadow=False)
        box = put(c, prod, pw, w / 2, h - 150 * u, tilt * 0.5, _mix(r.main, white, 0.3), (0, 0, 0))
        pill(c, wr, t.cta, w / 2, h - 82 * u, 44 * u, r.main, u)
        price_tag(c, wr, t.price, 150 * u, h * 0.55, r, u)
        out = _vignette(c, 0.5)

    elif idea == "split":
        c = _img(scene(cv, r, inp.scene, "pale", 0.62))
        d = ImageDraw.Draw(c)
        side = rng.choice(("right", "left"))
        x0, x1 = (w * 0.46, w + 40 * u) if side == "right" else (-40 * u, w * 0.54)
        d.rounded_rectangle([x0, -40 * u, x1, h * 0.4], radius=70 * u, fill=r.main)
        bx = (x0 + x1) / 2
        words = (t.headline or "").split()
        if len(words) >= 2:
            mid = len(words) // 2
            wr.put(c, " ".join(words[:mid]), bx, 0.11 * h, (x1 - x0) * 0.85, 118 * u, readable(r.main), behind=r.main)
            wr.put(c, " ".join(words[mid:]), bx, 0.23 * h, (x1 - x0) * 0.85, 130 * u, readable(r.main), behind=r.main)
        else:
            wr.put(c, t.headline, bx, 0.17 * h, (x1 - x0) * 0.85, 130 * u, readable(r.main), behind=r.main)
        other = w * 0.25 if side == "right" else w * 0.75
        pill(c, wr, t.cta, other, 0.33 * h, 40 * u, r.accent, u)
        wr.put(c, t.tagline, other, 0.26 * h, w * 0.4, 36 * u, readable(r.light), shadow=False, lines=2)
        avoid_logo_top = (side == "right") == inp.logo_position.endswith("start")
        box = put(c, prod, pw * 1.02, w * 0.5, h - 110 * u, tilt, _mix(r.light, white, 0.4), _mix(r.deep, r.light, 0.3))
        price_tag(c, wr, t.price, other, h * 0.5, r, u)
        out = _vignette(c, 0.15)

    elif idea == "diagonal":
        arr = np.broadcast_to(np.array(r.deep, np.float32), (h, w, 3)).copy()
        stripes = Image.fromarray(arr.astype(np.uint8))
        d = ImageDraw.Draw(stripes)
        sgn = rng.choice((1, -1))
        for i, col in enumerate((r.main, _mix(r.main, r.deep, 0.35), r.accent)):
            o = i * 200 * u
            a, b = (h * 0.5 + o, h * 0.15 + o) if sgn > 0 else (h * 0.15 + o, h * 0.5 + o)
            d.polygon([(-200, a), (w + 200, b), (w + 200, b + 160 * u), (-200, a + 160 * u)], fill=col)
        arr = cv.radial(np.asarray(stripes, np.float32), _mix(r.main, white, 0.4), w / 2, h * 0.55, 600 * u, 0.5)
        y0 = int(h * 0.66)
        if inp.scene.surface == "wood":
            arr[y0:] = cv.wood(_mix(r.main, (150, 92, 48), 0.6), _mix(r.deep, (0, 0, 0), 0.4), y0)
        c = _img(arr)
        if t.headline:
            ImageDraw.Draw(c).rounded_rectangle(
                [120 * u, 0.08 * h, w - 120 * u, 0.08 * h + 140 * u], radius=70 * u, fill=white
            )
            wr.put(c, t.headline, w / 2, 0.08 * h + 70 * u, w - 300 * u, 92 * u, r.accent, behind=white, shadow=False)
        wr.put(c, t.tagline, w / 2, 0.08 * h + 190 * u, w * 0.8, 40 * u, white)
        box = put(c, prod, pw, w / 2, h - 170 * u, tilt * 0.6, _mix(r.main, white, 0.4), _mix(r.deep, (0, 0, 0), 0.5))
        wr.put(c, t.cta, w * 0.3, h - 92 * u, w * 0.5, 54 * u, white)
        price_tag(c, wr, t.price, w - 160 * u, h * 0.42, r, u)
        avoid_logo_top = bool(t.headline)
        out = _vignette(c, 0.3)

    elif idea == "spotlight":
        mood = rng.choice(("bright", "dark"))
        c = _img(
            scene(
                cv, r, SceneSpec(surface="studio", temperature=inp.scene.temperature, wall=inp.scene.wall), mood, 0.64
            )
        )
        tc = white if mood == "dark" else readable(_mix(r.main, white, 0.08))
        wr.put(c, t.headline, w / 2, 0.12 * h, w * 0.86, 104 * u, tc, lines=2)
        wr.put(c, t.tagline, w / 2, 0.21 * h, w * 0.8, 42 * u, tc, shadow=False)
        box = put(c, prod, pw * 1.05, w / 2, h - 170 * u, 0, _mix(r.main, white, 0.5), _mix(r.deep, (0, 0, 0), 0.4))
        pill(c, wr, t.cta, w / 2, h - 90 * u, 44 * u, r.light if mood == "dark" else r.deep, u)
        price_tag(c, wr, t.price, w - 150 * u, h * 0.32, r, u)
        out = _vignette(c, 0.35)

    elif idea == "band":
        c = _img(scene(cv, r, inp.scene, "bright", 0.6))
        bh = 0.2 * h
        band = Image.new("RGBA", c.size, (0, 0, 0, 0))
        dd = ImageDraw.Draw(band)
        wave = rng.random() < 0.5
        if wave:
            pts = [(x, h - bh + math.sin(x / w * 2 * math.pi) * 18 * u) for x in range(0, w + 1, 12)]
            dd.polygon([(0, h), *pts, (w, h)], fill=(*r.deep, 255))
        else:
            dd.rectangle([0, h - bh, w, h], fill=(*r.deep, 255))
        dd.rectangle([0, h - bh - 10 * u, w, h - bh], fill=(*r.main, 255)) if not wave else None
        box = put(
            c, prod, pw, w / 2, h - bh + 30 * u, tilt * 0.5, _mix(r.main, white, 0.5), _mix(r.deep, (0, 0, 0), 0.5)
        )
        c.alpha_composite(band)
        wr.put(
            c,
            t.headline,
            w / 2,
            h - bh / 2 - (36 * u if t.cta else 0),
            w * 0.86,
            78 * u,
            readable(r.deep),
            behind=r.deep,
        )
        wr.put(
            c,
            t.cta,
            w / 2,
            h - bh / 2 + 58 * u,
            w * 0.8,
            38 * u,
            _mix(r.main, white, 0.45),
            behind=r.deep,
            shadow=False,
        )
        wr.put(c, t.tagline, w / 2, 0.1 * h, w * 0.8, 52 * u, readable(r.main))
        price_tag(c, wr, t.price, w - 150 * u, h * 0.2, r, u)
        out = _vignette(c, 0.25)

    elif idea == "frame":
        c = _img(scene(cv, r, inp.scene, "pale", 0.6))
        if inp.scene.pattern or rng.random() < 0.5:
            c.alpha_composite(cv.stars(_mix(r.main, r.light, 0.6), 34, 150))
        d = ImageDraw.Draw(c)
        m = 34 * u
        d.rounded_rectangle([m, m, w - m, h - m], radius=40 * u, outline=r.main, width=max(4, int(10 * u)))
        d.rounded_rectangle(
            [m + 18 * u, m + 18 * u, w - m - 18 * u, h - m - 18 * u],
            radius=30 * u,
            outline=r.accent,
            width=max(2, int(3 * u)),
        )
        wr.put(
            c,
            t.headline,
            w / 2,
            0.13 * h,
            w * 0.78,
            100 * u,
            r.accent if contrast(r.accent, r.light) >= 4.5 else readable(r.light),
            lines=2,
        )
        wr.put(c, t.tagline, w / 2, 0.22 * h, w * 0.74, 40 * u, readable(r.light), shadow=False)
        box = put(c, prod, pw * 0.95, w / 2, h - 170 * u, tilt, _mix(r.light, white, 0.4), _mix(r.deep, r.light, 0.35))
        pill(c, wr, t.cta, w / 2, h - 110 * u, 42 * u, r.main, u)
        price_tag(c, wr, t.price, 170 * u, h * 0.36, r, u)
        avoid_logo_top = False
        out = _vignette(c, 0.1)

    else:  # corner: a big colored corner shape with the name, the product across the rest
        c = _img(scene(cv, r, inp.scene, "bright" if rng.random() < 0.5 else "pale", 0.62))
        d = ImageDraw.Draw(c)
        R = 0.62 * w
        d.ellipse([w - R, -R, w + R, R], fill=r.accent)
        d.ellipse(
            [w - R + 24 * u, -R + 24 * u, w + R - 24 * u, R - 24 * u],
            outline=_mix(r.accent, white, 0.4),
            width=max(2, int(4 * u)),
        )
        wr.put(c, t.headline, w - R * 0.42, R * 0.32, R * 0.7, 96 * u, readable(r.accent), behind=r.accent, lines=2)
        wr.put(c, t.tagline, w - R * 0.42, R * 0.6, R * 0.66, 38 * u, readable(r.accent), behind=r.accent, shadow=False)
        box = put(c, prod, pw, w * 0.46, h - 140 * u, tilt, _mix(r.main, white, 0.5), _mix(r.deep, (0, 0, 0), 0.45))
        pill(c, wr, t.cta, w * 0.3, h - 78 * u, 42 * u, r.main, u)
        price_tag(c, wr, t.price, 150 * u, h * 0.3, r, u)
        avoid_logo_top = inp.logo_position.endswith("start")
        out = _vignette(c, 0.22)

    out = out.convert("RGBA")
    pos = (
        inp.logo_position
        if not (avoid_logo_top and inp.logo_position.startswith("top"))
        else inp.logo_position.replace("top", "bottom")
    )
    put_logo(out, inp.logo, pos, u, inset=40 if idea == "frame" else 0)
    px, py, pw_, ph_ = box
    coverage = float(
        (np.asarray(Image.fromarray(prod).resize((max(1, pw_), max(1, ph_))))[..., 3] > 128).sum() / (w * h)
    )
    return DesignResult(
        image=out.convert("RGB"), product_box=box, coverage=round(coverage, 4), text_contrast=wr.worst, idea=idea
    )


def overlay_text(
    img: Image.Image,
    roles: Roles,
    text: DesignText,
    family: str | None,
    logo: Image.Image | None,
    logo_position: str,
    avoid: tuple[int, int, int, int] | None = None,
) -> tuple[Image.Image, float | None]:
    """Text on an AI picture, drawn in code (models misspell Arabic): the headline where the picture is calm
    (top or bottom, away from the product box), a soft scrim when it is busy, the price sticker and button only
    when given. Returns the picture and the worst text contrast."""
    c = img.convert("RGBA")
    w, h = c.size
    u = min(w, h) / 1080
    wr = Writer(family)
    gray = c.convert("L")

    def band_std(yc: float) -> float:
        return float(np.asarray(gray.crop((0, int(yc - 0.09 * h), w, int(yc + 0.1 * h))), np.float32).std())

    top_free = avoid is None or avoid[1] > h * 0.24
    if top_free and avoid is None and (text.headline or text.tagline):
        # The headline goes where the picture is calmer (the top unless the bottom is clearly calmer).
        top_free = band_std(0.11 * h) <= 1.15 * band_std(0.8 * h)
    # When the top is taken, the headline block (headline, tagline, button) goes to the bottom together, never
    # split with the button alone at the top.
    y = 0.11 * h if top_free else h - (0.3 if text.cta else 0.2) * h
    if text.headline or text.tagline:
        g = np.asarray(gray.crop((0, int(y - 0.09 * h), w, int(y + 0.1 * h))), np.float32)
        busy = g.std() > 24
        mean = float(g.mean())
        # On a busy spot: white text on a soft dark scrim (the usual ad look); on a calm one, by its brightness.
        fill = (255, 255, 255) if busy or mean < 150 else (30, 12, 4)
        if busy:
            band = Image.new("RGBA", c.size, (0, 0, 0, 0))
            shade = (0, 0, 0) if fill == (255, 255, 255) else (255, 255, 255)
            # A soft gradient from the picture's edge (top or bottom) past the headline, the usual ad scrim.
            y0, y1 = (0, int(y + 0.13 * h)) if top_free else (int(y - 0.13 * h), h)
            arr = np.zeros((h, w, 4), np.uint8)
            arr[..., :3] = shade
            ramp = np.zeros(h, np.float32)
            ramp[max(0, y0) : min(h, y1)] = 0.62
            ramp = cv2.GaussianBlur(ramp.reshape(-1, 1), (1, 0), h * 0.03).ravel()
            arr[..., 3] = (np.clip(ramp, 0, 0.62) * 255).astype(np.uint8)[:, None]
            band = Image.fromarray(arr)
            c.alpha_composite(band)
        wr.put(c, text.headline, w / 2, y, w * 0.86, 104 * u, fill, lines=2)
        wr.put(c, text.tagline, w / 2, y + 96 * u, w * 0.8, 40 * u, fill, shadow=True)
    if text.cta:
        # Headline at the top: the button at the bottom (the classic ad), or under the headline when the product
        # reaches the bottom. Headline at the bottom: the button under it.
        under = y + (190 if text.tagline else 150) * u
        low_free = avoid is None or avoid[1] + avoid[3] < h - 120 * u  # avoid is (x, y, w, h)
        cta_y = h - 82 * u if (top_free and low_free) or not (text.headline or text.tagline) else under
        cta_y = min(cta_y, h - 60 * u)
        pill(c, wr, text.cta, w / 2, cta_y, 44 * u, roles.accent, u)
    if text.price:
        price_tag(c, wr, text.price, w - 150 * u, h * 0.42, roles, u)
    pos = logo_position if top_free or not logo_position.startswith("top") else logo_position.replace("top", "bottom")
    if text.headline and pos.startswith("top") and top_free:
        pos = pos.replace("top", "bottom")  # the headline owns the top
    put_logo(c, logo, pos, u)
    return c.convert("RGB"), wr.worst
