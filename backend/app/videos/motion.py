"""Standard reel videos: the business's own pictures, moved by code. No video model, so no cost per clip.

A plan (short texts, mood) and the material (cutouts of the real product, clean scenes made for it) become a
timeline on the music's beat, and every frame is drawn here: an opening in the brand color, wide and close shots,
texts that appear word by word, and an ending with the logo and the call to action. Nothing in it depends on the
kind of business: colors, logo, font, words and pictures all come in with the job.
"""

from __future__ import annotations

import math
import os
import re
import tempfile
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from app.images.overlay import ARABIC, arabic_letters, contrast, font, hex_rgb, readable_on, visual
from app.videos import encode, music

W, H, FPS = 1080, 1920, 30
UNIT = music.BEAT * 2  # shots start and end on the beat: 1.25 s
OPENING_UNITS = ENDING_UNITS = 2
OPENINGS = ("doors", "drop", "iris")
TEXT_W = 920  # inside the safe sides of a reel
TEXT_TOP, TEXT_BOTTOM = 220, 680  # under the app's own top bar


# ---------------------------------------------------------------- what comes in


@dataclass(frozen=True)
class Line:
    text: str
    strong: str = ""  # the word or two shown in a color pill (a part of `text`)


@dataclass(frozen=True)
class Plan:
    hook: Line
    points: tuple[Line, ...]
    cta: Line
    comment_word: str = ""  # typed inside a comment box at the end, when the idea asks for a comment
    comment_hint: str = ""  # "write in the comments"
    mood: str = "upbeat"
    steam: bool = False


@dataclass(frozen=True)
class Media:
    """One picture. RGBA = a cutout of the real product; RGB = a clean scene. box = where the product is (shares)."""

    image: np.ndarray
    box: tuple[float, float, float, float] = (0.15, 0.4, 0.7, 0.5)
    lying: bool = False  # photographed from above: it floats over the background instead of standing on it

    @property
    def cutout(self) -> bool:
        return self.image.shape[2] == 4


@dataclass(frozen=True)
class MotionJob:
    seconds: int
    plan: Plan
    media: tuple[Media, ...]
    colors: dict[str, str]
    brand_name: str
    logo: Image.Image | None = None
    font: str | None = None
    seed: int = 0


@dataclass
class Shot:
    start: float
    end: float
    kind: str  # opening | wide | close | words | ending
    line: Line | None
    media: int | None  # index in job.media
    spot: tuple[float, float] | None = None  # close shots: where to look, in shares of the picture
    data: dict = field(default_factory=dict)


# ---------------------------------------------------------------- small helpers


def _c01(x: float) -> float:
    return min(1.0, max(0.0, x))


def _out(x: float) -> float:
    return 1 - (1 - _c01(x)) ** 3


def _io(x: float) -> float:
    x = _c01(x)
    return x * x * (3 - 2 * x)


def _back(x: float) -> float:
    x = _c01(x)
    return 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2


def _shade(c, f: float) -> tuple[int, int, int]:
    """f < 0 darkens toward black, f > 0 lightens toward white."""
    to = 0 if f < 0 else 255
    return tuple(int(round(v + (to - v) * abs(f))) for v in c)


def _deep(c, want: float = 6.0) -> tuple[int, int, int]:
    """The same color, dark enough for white text."""
    c = tuple(c)
    while contrast(c, (255, 255, 255)) < want:
        c = tuple(int(v * 0.93) for v in c)
    return c


def _bgr(c) -> np.ndarray:
    return np.array(c[::-1], np.float32) / 255


def _premultiplied(im: Image.Image) -> np.ndarray:
    a = np.asarray(im.convert("RGBA"), np.float32) / 255
    return np.dstack([a[..., 2::-1] * a[..., 3:], a[..., 3]])


def _stick(img: np.ndarray, a: np.ndarray, cx: float, cy: float, scale: float = 1.0, opacity: float = 1.0) -> None:
    """Draws a premultiplied sticker centered at (cx, cy), in place."""
    if opacity <= 0.01 or scale <= 0.02:
        return
    h, w = a.shape[:2]
    x0, y0 = int(max(0, cx - w * scale / 2 - 2)), int(max(0, cy - h * scale / 2 - 2))
    x1, y1 = int(min(W, cx + w * scale / 2 + 2)), int(min(H, cy + h * scale / 2 + 2))
    if x1 <= x0 or y1 <= y0:
        return
    m = np.float32([[scale, 0, cx - w * scale / 2 - x0], [0, scale, cy - h * scale / 2 - y0]])
    g = cv2.warpAffine(a, m, (x1 - x0, y1 - y0), flags=cv2.INTER_AREA if scale < 0.7 else cv2.INTER_LINEAR) * opacity
    img[y0:y1, x0:x1] = g[..., :3] + img[y0:y1, x0:x1] * (1 - g[..., 3:])


@lru_cache(maxsize=1)
def _grid() -> tuple[np.ndarray, np.ndarray]:
    yy, xx = np.mgrid[0:240, 0:135].astype(np.float32)
    return xx * 8, yy * 8  # eighth-size maps of the frame, for soft things (steam, light)


@lru_cache(maxsize=1)
def _smoke() -> np.ndarray:
    r = np.random.default_rng(4)
    h = np.zeros((1024, 512), np.float32)
    for k, a in ((4, 1), (8, 0.6), (16, 0.35), (32, 0.2)):
        t = np.pad(r.random((k * 2, k)).astype(np.float32), 2, mode="wrap")
        big = cv2.resize(t, None, fx=512 // k, fy=512 // k, interpolation=cv2.INTER_CUBIC)
        o = 2 * 512 // k
        h += a * big[o : o + 1024, o : o + 512]
    return (h - h.min()) / (h.max() - h.min())


@lru_cache(maxsize=1)
def _grain() -> list[np.ndarray]:
    r = np.random.default_rng(9)
    return [cv2.resize(r.normal(0, 0.010, (H // 2, W // 2)).astype(np.float32), (W, H))[..., None] for _ in range(4)]


# ---------------------------------------------------------------- texts


def tokens(line: Line) -> list[tuple[str, bool]]:
    """Words in reading order. Neighbouring Latin words in an Arabic line stay together, so they never flip."""
    text = " ".join(line.text.split())
    strong = " ".join(line.strong.split())
    parts: list[tuple[str, bool]] = []
    at = text.find(strong) if strong else -1
    # only whole words: a match inside a longer word is ignored
    if (
        at >= 0
        and (at == 0 or text[at - 1] == " ")
        and text[at + len(strong) : at + len(strong) + 1] in ("", " ", "؟", "!", "?", "،", ".", ",")
    ):
        end = at + len(strong)
        while end < len(text) and text[end] != " ":
            end += 1
        chunks = [(text[:at], False), (text[at:end], True), (text[end:], False)]
    else:
        chunks = [(text, False)]
    arabic = bool(ARABIC.search(text))
    for chunk, is_strong in chunks:
        for w in [" ".join(chunk.split())] if is_strong and len(chunk.split()) <= 3 else chunk.split():
            latin = arabic and not ARABIC.search(w)
            if latin and parts and parts[-1][1] == is_strong and not ARABIC.search(parts[-1][0]):
                parts[-1] = (f"{parts[-1][0]} {w}", is_strong)
            else:
                parts.append((w, is_strong))
    return parts


@dataclass
class Word:
    sticker: np.ndarray
    x: float
    y: float
    order: int


def _word_width(w: str, size: int, family: str | None, pill: bool) -> float:
    return font(family, size).getlength(visual(w)) + (size * 0.68 if pill else 0)


def _word_sticker(w: str, size: int, family: str | None, ink, pill) -> np.ndarray:
    f, v = font(family, size), visual(w)
    left, _, right, _ = f.getbbox(v)
    asc, des = f.getmetrics()
    px, m = int(size * 0.34) if pill else 0, 40
    im = Image.new("RGBA", (int(right - left) + 2 * px + 2 * m, asc + des + 2 * m), (0, 0, 0, 0))
    box = (m, m, im.width - m, im.height - m)
    light_ink = sum(ink) > 380
    if pill or light_ink:  # a soft shadow keeps white words clear on any picture
        base = Image.new("RGBA", im.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(base)
        if pill:
            d.rounded_rectangle(box, radius=int(size * 0.34), fill=(0, 0, 0, 130))
        else:
            d.text((m - left, m), v, font=f, fill=(0, 0, 0, 215))
        im = base.filter(ImageFilter.GaussianBlur(11))
        if not pill:
            im = Image.alpha_composite(im, base.filter(ImageFilter.GaussianBlur(3)))
    d = ImageDraw.Draw(im)
    if pill:
        d.rounded_rectangle(box, radius=int(size * 0.34), fill=(*pill, 255))
    d.text((m + px - left, m), v, font=f, fill=(*ink, 255))
    return _premultiplied(im)


def set_text(line: Line, family: str | None, ink, pill, top: float, bottom: float, biggest: int = 150) -> list[Word]:
    """The biggest size that fits, centered between top and bottom, broken into balanced lines."""
    parts = tokens(line)
    if not parts:
        return []
    rtl = bool(ARABIC.search(line.text))
    size = biggest

    def wrap(limit: float) -> list[list[int]]:
        rows: list[list[int]] = []
        width = 0.0
        for i, wd in enumerate(widths):
            if rows and width + gap + wd <= limit:
                rows[-1].append(i)
                width += gap + wd
            else:
                rows.append([i])
                width = wd
        return rows

    while True:
        gap, step = size * 0.27, size * 1.46
        widths = [_word_width(w, size, family, s) for w, s in parts]
        rows = wrap(TEXT_W)
        if (max(widths) <= TEXT_W and len(rows) <= 3 and step * len(rows) <= bottom - top) or size <= 44:
            break
        size = int(size * 0.94)
    limit = TEXT_W  # same number of lines, as even as possible
    while limit - 20 >= max(widths) and len(wrap(limit - 20)) == len(rows):
        limit -= 20
    rows = wrap(limit)
    out, y = [], (top + bottom) / 2 - step * (len(rows) - 1) / 2
    for row in rows:
        whole = sum(widths[i] for i in row) + gap * (len(row) - 1)
        x = W / 2 + (whole / 2 if rtl else -whole / 2)
        for i in row:
            w, s = parts[i]
            cx = x - widths[i] / 2 if rtl else x + widths[i] / 2
            out.append(
                Word(_word_sticker(w, size, family, readable_ink(pill) if s else ink, pill if s else None), cx, y, i)
            )
            x += (-1 if rtl else 1) * (widths[i] + gap)
        y += step
    return out


def readable_ink(fill) -> tuple[int, int, int]:
    return hex_rgb(readable_on(fill)[0])


def draw_text(img: np.ndarray, words: list[Word], t: float, end: float = 1e9, step: float = 0.09) -> None:
    for w in words:
        p, gone = (t - w.order * step) / 0.3, _c01((end - t) / 0.14)
        if p > 0:
            size = 0.72 + 0.28 * _back(p) if p < 1 else 1
            _stick(img, w.sticker, w.x, w.y + (1 - _out(p)) * 46 - (1 - gone) * 40, size, _c01(p * 2.2) * gone)


# ---------------------------------------------------------------- pictures


def spots(m: Media, count: int = 3) -> list[tuple[float, float]]:
    """The most interesting places of the product (detail and color), away from each other: the close shots."""
    h, w = m.image.shape[:2]
    x, y, bw, bh = m.box
    small = cv2.resize(m.image, (96, max(8, round(96 * h / w))), interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    hsv = cv2.cvtColor(small[..., :3], cv2.COLOR_RGB2HSV).astype(np.float32) / 255
    g = cv2.cvtColor(small[..., :3], cv2.COLOR_RGB2GRAY).astype(np.float32)
    score = cv2.GaussianBlur(np.abs(cv2.Laplacian(g, cv2.CV_32F)) / 60 + hsv[..., 1] * hsv[..., 2], (0, 0), 6)
    keep = np.zeros_like(score)
    keep[
        int((y + bh * 0.2) * sh) : int((y + bh * 0.8) * sh) + 1, int((x + bw * 0.2) * sw) : int((x + bw * 0.8) * sw) + 1
    ] = 1
    if m.cutout:
        keep *= cv2.erode((small[..., 3] > 200).astype(np.float32), np.ones((7, 7)))
    score *= keep
    found = []
    for _ in range(count):
        if score.max() <= 0:
            break
        yy, xx = np.unravel_index(int(score.argmax()), score.shape)
        found.append((xx / sw, yy / sh))
        gy, gx = np.mgrid[0:sh, 0:sw]
        score[
            ((gx / sw - xx / sw) / max(bw * 0.3, 0.05)) ** 2 + ((gy / sh - yy / sh) / max(bh * 0.3, 0.05)) ** 2 < 1
        ] = 0
    return found or [(x + bw / 2, y + bh / 2)]


def _tall(m: Media) -> tuple[np.ndarray, int]:
    """A scene continued up and down (its own wall and table), so a square picture fills a tall screen.
    Only the rows outside the product are used, or a second product would show in the added part."""
    img = m.image[..., :3][..., ::-1]
    h, w = img.shape[:2]
    pad = int(w * 0.62)
    top_free, bottom_free = max(4, int(m.box[1] * h * 0.85)), max(4, int((1 - m.box[1] - m.box[3]) * h * 0.85))

    def extend(strip: np.ndarray, upward: bool) -> np.ndarray:
        # Mirrored back and forth from the edge of the picture: never stretched, which shows as stripes.
        rows = np.arange(pad) % (2 * len(strip))
        rows = np.minimum(rows, 2 * len(strip) - 1 - rows)
        strip = strip[rows][::-1] if upward else strip[len(strip) - 1 - rows]
        soft = cv2.GaussianBlur(strip, (0, 0), w / 30)
        away = (np.arange(pad)[::-1] if upward else np.arange(pad)) / pad
        far = np.clip(away * 5, 0, 1)[:, None, None]
        soft = soft * (1 - 0.3 * np.clip(away * 1.6, 0, 1))[:, None, None]
        return (strip * (1 - far) + soft * far).astype(np.uint8)

    img = np.vstack([extend(img[: min(top_free, pad)], True), img, extend(img[-min(bottom_free, pad) :], False)])
    return np.ascontiguousarray(img), pad


def _sharp(img: np.ndarray, amount: float) -> np.ndarray:
    return cv2.addWeighted(img, 1 + amount, cv2.GaussianBlur(img, (0, 0), 1.6), -amount, 0)


@dataclass
class Look:
    """The colors of one background made in code."""

    base: tuple[int, int, int]
    glow: tuple[int, int, int]
    ink: tuple[int, int, int]
    pill: tuple[int, int, int]


def looks(colors: dict[str, str]) -> tuple[Look, Look]:
    """A dark one and a light one from the brand's own colors. Texts on both always pass AA."""
    primary, second, accent = (hex_rgb(colors[k]) for k in ("primary", "secondary", "accent"))
    # A pale brand color would turn muddy when darkened: another brand color that is already dark is used instead.
    dark = primary
    if contrast(primary, (255, 255, 255)) < 2.9:
        dark = max((primary, second, accent), key=lambda c: contrast(c, (255, 255, 255)))
    deep = _deep(dark, 5.0)
    light = second if min(second) > 200 else _shade(primary, 0.88)
    ink = _deep(dark, 9)
    while contrast(light, ink) < 7:
        light = _shade(light, 0.15)

    def pill_on(bg, choices):
        return next((c for c in choices if contrast(c, bg) >= 2.4 and readable_on(c)[1] >= 4.5), choices[-1])

    dark_look = Look(
        deep,
        tuple(min(255, int(v * 1.22 + 6)) for v in deep),
        (255, 255, 255),
        pill_on(deep, (primary, accent, second, (255, 255, 255))),
    )
    light_look = Look(light, _shade(light, 0.6), ink, pill_on(light, (primary, accent, deep)))
    return dark_look, light_look


def _backdrop(look: Look, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """(the still background, a square of soft rays that turns slowly behind the product). BGR float."""
    yy, xx = np.mgrid[0 : H // 4, 0 : W // 4].astype(np.float32)
    d = np.clip(np.hypot((xx / (W / 4) - 0.5) * 0.9, yy / (H / 4) - 0.6) / 0.62, 0, 1)[..., None] ** 1.3
    img = _bgr(look.glow) * (1 - d) + _bgr(_shade(look.base, -0.22 if sum(look.ink) > 380 else -0.05)) * d
    img = cv2.resize(img.astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
    n = 1500
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) - n / 2
    ang, r = np.arctan2(yy, xx), np.hypot(xx, yy) / (n / 2)
    blades = 12 + 2 * (seed % 3)
    rays = np.clip(np.sin(ang * blades) * 6, -1, 1) * 0.5 + 0.5
    ring = np.exp(-(((r - 0.62) / 0.006) ** 2)) * 0.9
    return img, ((rays * np.clip(1 - r, 0, 1) ** 1.2 * 0.8 + ring) * 0.13).astype(np.float32)


# ---------------------------------------------------------------- the timeline


def timeline(job: MotionJob) -> list[Shot]:
    """Shots on the beat: opening, one shot per text (long texts stay longer), ending."""
    units = round(job.seconds / UNIT)
    middle = max(0, units - OPENING_UNITS - ENDING_UNITS)
    lines: list[Line | None] = [p for p in job.plan.points if p.text.strip()][:middle]
    while middle and len(lines) < math.ceil(middle / 3):
        lines.append(None)  # a shot without words
    sizes = [1] * len(lines)
    while sum(sizes) < middle:
        i = max(range(len(lines)), key=lambda i: ((len(tokens(lines[i])) if lines[i] else 1.5) / sizes[i], -i))
        sizes[i] += 1

    n = len(job.media)
    cut = next((i for i, m in enumerate(job.media) if m.cutout), None)
    close: list[tuple[int, tuple[float, float]]] = []
    found = [spots(m) for m in job.media]
    for j in range(3):  # one detail of each picture first, then second details
        close += [(i, f[j]) for i, f in enumerate(found) if j < len(f)]
    close = close[1:] + close[:1]
    wide = list(range(1, n)) + ([0] if n else [])

    shots = [Shot(0, OPENING_UNITS * UNIT, "opening" if n else "words", job.plan.hook, 0 if n else None)]
    at = OPENING_UNITS * UNIT
    for i, (line, size) in enumerate(zip(lines, sizes, strict=True)):
        if not n:
            shot = Shot(at, 0, "words", line or Line(job.brand_name), None)
        elif i % 2 == 0 and close:
            m, spot = close.pop(0)
            shot = Shot(at, 0, "close", line, m, spot)
        else:
            shot = Shot(at, 0, "wide", line, wide[(i // 2) % len(wide)])
        at += size * UNIT
        shot.end = at
        shots.append(shot)
    last = cut if cut is not None else (n - 1 if n else None)
    shots.append(Shot(at, float(job.seconds), "ending", job.plan.cta, last))
    return shots


# ---------------------------------------------------------------- the film


class Film:
    def __init__(self, job: MotionJob):
        self.job = job
        self.dark, self.light = looks(job.colors)
        self.shots = timeline(job)
        self.opening = OPENINGS[job.seed % len(OPENINGS)]
        self.fast = job.plan.mood != "calm"
        self._backs: dict = {}
        self._tall: dict = {}
        self.logo = self._logo_card()
        for i, s in enumerate(self.shots):
            self._prepare(i, s)

    # ---- once per shot
    def _prepare(self, i: int, s: Shot) -> None:
        job, d = self.job, s.data
        m = job.media[s.media] if s.media is not None else None
        d["scene"] = m is not None and not m.cutout
        # Made backgrounds alternate between the dark and the light version of the brand's colors.
        light = not d["scene"] and (i + job.seed) % 2 == 1 and s.kind != "ending"
        look = self.light if light else self.dark
        d["look"] = look
        ink, pill = look.ink, look.pill
        if d["scene"]:
            self._frame_scene(s, m)
            ink = (255, 255, 255)
            pill = next(
                (c for c in (hex_rgb(job.colors["primary"]), self.dark.pill) if readable_on(c)[1] >= 4.5),
                self.dark.pill,
            )
        elif m is not None:
            if s.line and s.kind == "close":
                d["words"] = set_text(s.line, job.font, ink, pill, TEXT_TOP, TEXT_BOTTOM)
            self._frame_cutout(s, m)
        else:
            d["back"] = self._back(look)
        if s.kind == "words":
            d["words"] = set_text(s.line, job.font, ink, pill, 480, 1300, 190)
        elif s.kind == "ending":
            self._prepare_ending(s, ink, pill)
        elif s.line and "words" not in d:
            d["words"] = set_text(s.line, job.font, ink, pill, TEXT_TOP, TEXT_BOTTOM)
        if s.kind == "opening":
            d["cover"] = self._cover()
            # The first words sit on the closed cover (always the dark look), so they must read on both.
            if not d["scene"] and sum(ink) < 380:
                d["look"], d["back"] = self.dark, self._back(self.dark)
                d["words"] = set_text(s.line, job.font, self.dark.ink, self.dark.pill, TEXT_TOP, TEXT_BOTTOM)
        d["shade"] = self._shade_map(s)

    def _back(self, look: Look):
        key = look.base
        if key not in self._backs:
            self._backs[key] = _backdrop(look, self.job.seed)
        return self._backs[key]

    def _frame_scene(self, s: Shot, m: Media) -> None:
        if s.media not in self._tall:
            img, pad = _tall(m)
            self._tall[s.media] = (_sharp(img, 0.45), pad)
        s.data["plate"], pad = self._tall[s.media]
        h, w = m.image.shape[:2]
        x, y, bw, bh = m.box
        fill = max(W / w, min(0.94 * W / (bw * w), 0.42 * H / (bh * h)))
        if s.kind == "close":
            fx, fy = s.spot
            z = min(max(fill * 1.75, W / w * 1.5), max(2.6, W / w * 1.4))
            place = 1090.0
        else:
            fx, fy = x + bw / 2, y + bh / 2
            z, place = fill, 1210.0 if s.kind != "ending" else 1440.0
        # The camera never leaves the picture (with room for the slow push and the shake).
        half = W / 2 / z + 14
        cx = min(max(fx * w, half), w - half) if w > 2 * half else w / 2
        cy = fy * h + pad
        cy = min(max(cy, place / z + 14), len(s.data["plate"]) - (H - place) / z - 14)
        s.data["cam"] = (cx, cy, z, place)

    def _frame_cutout(self, s: Shot, m: Media) -> None:
        d = s.data
        d["back"] = self._back(d["look"])
        a = m.image[..., 3]
        ys, xs = np.nonzero(a > 12)
        x0, x1, y0, y1 = (
            (int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1)
            if len(xs)
            else (0, a.shape[1], 0, a.shape[0])
        )
        crop = m.image[y0:y1, x0:x1]
        ch, cw = crop.shape[:2]
        z = min(900 / cw, 880 / ch)
        if s.kind == "ending":
            z = min(760 / cw, 560 / ch)
        if s.kind == "close":
            z = min(z * 1.75, max(z, 3.2))
        size = (max(2, round(cw * z)), max(2, round(ch * z)))
        im = Image.fromarray(crop, "RGBA").resize(size, Image.Resampling.LANCZOS)
        rgba = _premultiplied(im)
        rgba[..., :3] = np.clip(_sharp(rgba[..., :3], 0.35), 0, rgba[..., 3:])
        margin = 90  # empty edge, so turning never cuts it
        d["product"] = np.pad(rgba, ((margin, margin), (margin, margin), (0, 0)))
        alpha = d["product"][..., 3]
        if m.lying or s.kind == "close":
            d["shadow"] = cv2.GaussianBlur(alpha, (0, 0), 34) * 0.5
            d["shadow_at"] = (18, 40)
        else:
            flat = np.zeros_like(alpha)
            hh, ww = alpha.shape
            cv2.ellipse(
                flat,
                (ww // 2, hh - margin - int(size[1] * 0.01)),
                (int(size[0] * 0.44), max(6, int(size[1] * 0.045))),
                0,
                0,
                360,
                1.0,
                -1,
            )
            d["shadow"] = cv2.GaussianBlur(flat, (0, 0), 20) * 0.62
            d["shadow_at"] = (0, 8)
        shift = (0.0, 0.0)
        if s.kind == "close":
            # The product starts under the last line of words. Only a very tall one still fades out behind them.
            low = max((w.y + w.sticker.shape[0] / 2 - 25 for w in d.get("words", ())), default=0)
            y = np.arange(H, dtype=np.float32)
            d["veil"] = _smooth(np.clip((y - (low - 20 if low else 0)) / 130, 0, 1))[:, None, None]
        if s.kind == "close":
            fx, fy = s.spot[0] * m.image.shape[1] - x0, s.spot[1] * m.image.shape[0] - y0
            shift = ((cw / 2 - fx) * z * 0.8, (ch / 2 - fy) * z * 0.8)
            if low:
                top = 1200 + shift[1] - size[1] * 0.55
                shift = (shift[0], shift[1] + min(max(low + 30 - top, 0), 280))
        d["at"] = (W / 2 + shift[0], {"ending": 1440.0, "close": 1200.0}.get(s.kind, 1200.0) + shift[1])

    def _shade_map(self, s: Shot) -> np.ndarray:
        """Darkens the top behind the words just enough for white text (AA on the lightest part), and the edges."""
        y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
        x = np.linspace(-1, 1, W, dtype=np.float32)[None, :]
        if not s.data["scene"]:
            return np.ones((H, W, 1), np.float32)
        edges = 1 - 0.35 * np.clip(x * x * 0.6 + (y * 2 - 1) ** 2 * 0.3, 0, 1) ** 1.6
        bottom = 1 - 0.55 * np.clip((y - 0.72) / 0.28, 0, 1) ** 1.4
        fall = np.clip(1 - np.clip(y - 0.30, 0, 1) / 0.22, 0, 1)
        plain = self._scene(s, 0.5)
        band = plain[TEXT_TOP:TEXT_BOTTOM] if s.kind != "ending" else plain[200:1080]
        if s.kind == "ending":
            fall = np.clip(1 - np.clip(y - 0.52, 0, 1) / 0.16, 0, 1)
        lin = np.percentile(cv2.resize(band, (90, 40), interpolation=cv2.INTER_AREA).reshape(-1, 3), 96, axis=0)
        k = 1.0
        while k > 0.12 and contrast(tuple(lin[::-1] * 255 * k), (255, 255, 255)) < 4.6:
            k -= 0.03
        k = min(k, 0.72)
        return (edges * bottom * (1 - (1 - k) * _smooth(fall)))[..., None].astype(np.float32)

    def _logo_card(self) -> np.ndarray | None:
        logo = self.job.logo
        if logo is None:
            return None
        lg = logo.convert("RGBA")
        box = lg.getbbox()
        lg = lg.crop(box) if box else lg
        k = min(420 / lg.width, 330 / lg.height)
        lg = lg.resize((max(1, round(lg.width * k)), max(1, round(lg.height * k))), Image.Resampling.LANCZOS)
        a = np.asarray(lg)
        solid = (a[..., 3] > 250).mean() > 0.97
        seen = a[a[..., 3] > 128]
        mean = seen[:, :3].mean(0) if len(seen) else np.zeros(3)
        card = (255, 255, 255) if solid or contrast(tuple(mean), (255, 255, 255)) >= 1.8 else self.dark.base
        inner = 0 if solid else 34
        m, r = 60, 58
        w, h = lg.width + 2 * inner + 16, lg.height + 2 * inner + 16
        im = Image.new("RGBA", (w + 2 * m, h + 2 * m), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle((m, m + 14, m + w, m + h + 14), r, fill=(0, 0, 0, 150))
        im = im.filter(ImageFilter.GaussianBlur(20))
        ImageDraw.Draw(im).rounded_rectangle((m, m, m + w, m + h), r, fill=(*card, 255))
        if solid:
            mask = Image.new("L", (lg.width * 3, lg.height * 3), 0)
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), (r - 8) * 3, fill=255)
            lg.putalpha(mask.resize(lg.size, Image.Resampling.LANCZOS))
        im.alpha_composite(lg, (m + 8 + inner, m + 8 + inner))
        return _premultiplied(im)

    def _name(self, ink, y: float, biggest: int) -> list[Word]:
        name = self.job.brand_name.strip()
        return set_text(Line(name), self.job.font, ink, self.dark.pill, y - 110, y + 110, biggest) if name else []

    def _cover(self) -> np.ndarray:
        """What hides the first shot: the brand's color with the logo (or the name) on it."""
        back, rays = self._back(self.dark)
        img = back.copy()
        turn = cv2.warpAffine(rays, np.float32([[1.4, 0, W / 2 - 1050], [0, 1.4, 1190 - 1050]]), (W, H))[..., None]
        img = img * (1 - turn) + turn * (_bgr(self.dark.pill) * 0.55 + 0.45)
        if self.logo is not None:
            _stick(img, self.logo, W / 2, 1190, 1.3)
        else:
            draw_text(img, self._name((255, 255, 255), 1190, 150), 9)
        return np.clip(img, 0, 1)

    def _prepare_ending(self, s: Shot, ink, pill) -> None:
        d, job, p = s.data, self.job, self.job.plan
        d["top"] = [] if self.logo is not None else self._name(ink, 380 if s.media is not None else 620, 170)
        y = 640 if s.media is not None else 880
        if p.comment_word:
            d["hint"] = set_text(Line(p.comment_hint), job.font, ink, pill, y - 60, y + 60, 78)
            send = pill if contrast(pill, (255, 255, 255)) >= 2 else self.dark.base
            d["bubble"] = [
                _bubble(p.comment_word[:k], k == len(p.comment_word), send, job.font)
                for k in range(len(p.comment_word) + 1)
            ]
            d["bubble_y"] = y + 150
            d["words"] = set_text(s.line, job.font, ink, pill, y + 250, y + 400, 84)
        else:
            line = Line(s.line.text, s.line.strong or s.line.text)
            d["words"] = set_text(line, job.font, ink, pill, y - 40, y + 260, 124)

    # ---- every frame
    def _scene(self, s: Shot, u: float) -> np.ndarray:
        cx, cy, z, ay = s.data["cam"]
        p = u / (s.end - s.start)
        push = {"opening": 0.10, "wide": 0.09, "close": 0.12, "ending": 0.04}[s.kind]
        if s.kind == "wide" and int(s.start / UNIT) % 2:
            z *= 1 + push * (1 - _io(p))  # every other wide shot pulls back
        else:
            z *= 1 + push * _io(p)
        if s.kind == "close" and self.fast:
            z *= 1 + 0.16 * (1 - _out(u / 0.35))
        t = s.start + u
        a = 1.0 if not self.fast else 2.0
        sx, sy = (
            a * (math.sin(t * 5.1) + 0.6 * math.sin(t * 8.7 + 1)),
            a * (math.cos(t * 4.3) + 0.5 * math.sin(t * 9.9)),
        )
        m = np.float32([[z, 0, W / 2 - cx * z + sx], [0, z, ay - cy * z + sy]])
        img = cv2.warpAffine(s.data["plate"], m, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        return img.astype(np.float32) / 255

    def _made(self, s: Shot, u: float) -> np.ndarray:
        """A cutout (or only words) on a background made from the brand's colors."""
        d, t = s.data, s.start + u
        back, rays = d["back"]
        cy = d["at"][1] if "at" in d and s.kind != "close" else 1100
        m = cv2.getRotationMatrix2D((750, 750), t * 7, 1.45)
        m[0, 2] += W / 2 - 750
        m[1, 2] += cy - 750
        turn = cv2.warpAffine(rays, m, (W, H))[..., None]
        ray = _bgr(d["look"].pill) * 0.55 + 0.45 if sum(d["look"].ink) > 380 else _bgr(d["look"].pill)
        img = back * (1 - turn) + turn * ray
        self._dust(img, t, d["look"])
        if "product" not in d:
            return img
        a = d["product"]
        h, w = a.shape[:2]
        p = u / (s.end - s.start)
        enter = _back(u / 0.5) if s.kind == "wide" or s.kind == "ending" else 1.0
        z = (0.72 + 0.28 * enter) * (1 + 0.07 * _io(p))
        if s.kind == "close":
            z = 1 + 0.10 * _io(p) + (0.16 * (1 - _out(u / 0.35)) if self.fast else 0)
        x, y = d["at"][0], d["at"][1] + 9 * math.sin(t * 2.2)
        # A small turn to the sides, like a hand moving the camera around the product.
        yaw, roll = 0.055 * math.sin(t * 1.5 + self.job.seed), 1.6 * math.sin(t * 1.1)
        c, sn = math.cos(math.radians(roll)), math.sin(math.radians(roll))
        corners = []
        for px, py in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
            depth = 1 + yaw * px / (w / 2)
            qx, qy = px * z * (1 - abs(yaw) * 0.5) * depth, py * z * depth
            corners.append((x + qx * c - qy * sn, y + qx * sn + qy * c))
        src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
        warp = cv2.getPerspectiveTransform(src, np.float32(corners))
        dx, dy = d["shadow_at"]
        move = np.float32([[1, 0, dx], [0, 1, dy], [0, 0, 1]])
        half = np.float32([[0.25, 0, 0], [0, 0.25, 0], [0, 0, 1]])
        shadow = cv2.resize(cv2.warpPerspective(d["shadow"], half @ move @ warp, (W // 4, H // 4)), (W, H))
        shade = (shadow * 0.8)[..., None]
        img *= 1 - (shade * d["veil"] if s.kind == "close" else shade)
        g = cv2.warpPerspective(a, warp, (W, H), flags=cv2.INTER_LINEAR if z > 0.75 else cv2.INTER_AREA)
        if s.kind == "close":  # the big product fades out under the words
            g = g * d["veil"]
        return g[..., :3] + img * (1 - g[..., 3:])

    def _dust(self, img: np.ndarray, t: float, look: Look) -> None:
        """Small lights that rise slowly."""
        r = np.random.default_rng(self.job.seed + 7)
        lay = np.zeros((H // 4, W // 4), np.float32)
        for _ in range(26):
            x, speed, phase, size, life = (
                r.uniform(0, W),
                r.uniform(50, 150),
                r.uniform(0, 6.3),
                r.uniform(1.0, 3.4),
                r.uniform(0, H),
            )
            y = H - (life + t * speed) % H
            cv2.circle(
                lay,
                (int((x + 30 * math.sin(t + phase)) * 2), int(y * 2)),
                int(size * 8),
                0.5 + 0.4 * math.sin(t * 3 + phase),
                -1,
                cv2.LINE_AA,
                3,
            )
        glow = cv2.resize(cv2.GaussianBlur(lay, (0, 0), 1.6), (W, H))[..., None] * 0.5
        color = _bgr(_shade(look.pill, 0.45) if sum(look.ink) > 380 else look.pill)
        img += (color - img) * glow

    def _steam(self, img: np.ndarray, t: float, x: float, y: float, w: float, h: float, amount: float) -> np.ndarray:
        gx, gy = _grid()
        up = (y - gy) / h
        sway = 60 * np.sin(up * 4 + t * 2.1) * np.clip(up, 0, 1)

        def look(speed: float, scale: float, off: float) -> np.ndarray:
            mx, my = ((gx + sway) * scale + off) % 512, (gy * scale * 0.55 + t * speed + off) % 1024
            return cv2.remap(
                _smoke(), mx.astype(np.float32), my.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP
            )

        d = np.clip((look(190, 0.42, 0) * look(260, 0.75, 170) - 0.2) * 3.4, 0, 1)
        wide = w * (0.55 + 0.35 * np.clip(up, 0, 1.5))
        mask = (
            np.exp(-(((gx - x + sway * 0.4) / wide) ** 2) * 1.6)
            * np.clip(up * 4 + 0.5, 0, 1)
            * np.clip(1.15 - up, 0, 1)
        )
        s = np.clip(cv2.resize((d * mask * amount).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR), 0, 0.8)[
            ..., None
        ]
        return img * (1 - s) + s * 0.97

    def _light(self, img: np.ndarray, p: float) -> np.ndarray:
        """A soft light that passes once over the bright parts of the picture."""
        if not 0 < p < 1:
            return img
        gx, gy = _grid()
        d = cv2.resize(np.exp(-(((gx + gy * 0.35 + 100 - p * (W + 900)) / 150) ** 2)).astype(np.float32), (W, H))
        hot = np.clip((img.max(2) - 0.45) * 2, 0, 1) * d * 0.35
        return img + hot[..., None] * (1 - img)

    def _open(self, img: np.ndarray, cover: np.ndarray, u: float) -> np.ndarray:
        """The cover leaves and shows the product: two doors, a dropping panel or a growing circle."""
        p = _c01((u - 0.55) / 0.6)
        if p <= 0:
            return cover.copy()
        if p >= 1:
            return img
        e = p * p * (3 - 2 * p)
        if self.opening == "iris":
            r = e * 1350
            yy, xx = _grid()[1], _grid()[0]
            m = cv2.resize(np.clip((r - np.hypot(xx - W / 2, yy - 1190)) / 12 + 0.5, 0, 1), (W, H))[..., None]
            ring = cv2.resize(np.exp(-(((np.hypot(xx - W / 2, yy - 1190) - r) / 16) ** 2)).astype(np.float32), (W, H))[
                ..., None
            ]
            out = img * m + cover * (1 - m)
            return out + ring * 0.8 * (_bgr(self.dark.pill) - out)
        out = img.copy()
        if self.opening == "drop":
            k = int(e * H)
            out[k:] = cover[: H - k]
            _edge(out, k, 0)
        else:
            k = int(e * W / 2)
            out[:, : W // 2 - k] = cover[:, k : W // 2]
            out[:, W // 2 + k :] = cover[:, W // 2 : W - k]
            _edge(out, W // 2 - k, 1)
            _edge(out, W // 2 + k, -1)
        return out

    def draw(self, s: Shot, u: float) -> np.ndarray:
        d, t = s.data, s.start + u
        img = self._scene(s, u) if d["scene"] else self._made(s, u)
        if s.kind in ("close", "wide", "opening"):
            img = self._light(img, (u - (1.2 if s.kind == "opening" else 0.3)) / 1.1)
        if self.job.plan.steam and s.media is not None and s.kind != "ending":
            burst = 0.55 * math.exp(-max(0.0, u - 1.0)) if s.kind == "opening" else 0
            img = self._steam(img, t, W / 2, 1060, 430, 760, 0.3 + burst)
        if d["scene"]:
            img = img * d["shade"]
        if s.kind == "opening":
            img = self._open(img, d["cover"], u)
        if s.kind == "ending":
            self._draw_ending(img, s, u)
        elif d.get("words"):
            # The first words are already there in the first frame: it is also the video's cover picture.
            draw_text(
                img,
                d["words"],
                u + 1 if s.kind in ("opening", "words") and s.start == 0 else u - 0.06,
                s.end - s.start - 0.05 + (1 if s.start == 0 else -0.06),
            )
        return img

    def _draw_ending(self, img: np.ndarray, s: Shot, u: float) -> None:
        d = s.data
        if self.logo is not None:
            _stick(img, self.logo, W / 2, 370 if s.media is not None else 600, _back((u - 0.02) / 0.42), _c01(u / 0.12))
        else:
            draw_text(img, d["top"], u - 0.05)
        if "bubble" not in d:
            beat = 1 + 0.02 * math.sin(max(0.0, u - 0.9) * 2 * math.pi / music.BEAT)
            for w in d["words"]:
                p = (u - 0.4 - w.order * 0.09) / 0.3
                if p > 0:
                    _stick(img, w.sticker, w.x, w.y, (0.72 + 0.28 * _back(p)) * beat, _c01(p * 2.2))
            return
        draw_text(img, d["hint"], u - 0.3)
        q = (u - 0.5) / 0.32
        if q > 0:
            typed = int(_c01((u - TYPE_FROM) / TYPE_FOR) * (len(d["bubble"]) - 1) + 0.001)
            _stick(img, d["bubble"][typed], W / 2, d["bubble_y"], 0.7 + 0.3 * _back(q), _c01(q * 2.5))
        draw_text(img, d["words"], u - 1.25)

    def frame(self, n: int) -> np.ndarray:
        t = n / FPS
        i = max(j for j, s in enumerate(self.shots) if t >= s.start - 1e-6)
        s = self.shots[i]
        u, left = t - s.start, s.end - t
        img = self.draw(s, u).astype(np.float32)
        img = self._cut(img, i, u, left, t)
        img = img + _grain()[n % 4]
        return (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)

    def _cut(self, img: np.ndarray, i: int, u: float, left: float, t: float) -> np.ndarray:
        last = len(self.shots) - 1
        if not self.fast:  # calm: a soft crossfade
            if i and u < 0.4:
                prev = self.shots[i - 1]
                k = _io(u / 0.4)
                img = img * k + self.draw(prev, prev.end - prev.start - 0.001).astype(np.float32) * (1 - k)
            return img
        near = 0.12
        for k, axis, sign, on in (
            (1 - left / near, i % 2, -1, i < last and left <= near),
            (1 - u / near, (i + 1) % 2, 1, i > 0 and u < near),
        ):
            if on and k > 0:
                img = np.roll(img, int(sign * 420 * k * k), axis)
                size = max(1, int(220 * k))
                img = cv2.blur(img, (size, 1) if axis else (1, size))
                if sign > 0:
                    img = img + (1 - img) * 0.2 * k
        if 0 < i < last:  # a small bump on every beat
            z = 1 + 0.012 * math.exp(-(t % music.BEAT) / 0.12)
            if z > 1.001:
                m = np.float32([[z, 0, W / 2 * (1 - z)], [0, z, 1100 * (1 - z)]])
                img = cv2.warpAffine(img, m, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return img


TYPE_FROM, TYPE_FOR = 0.8, 0.55  # seconds after the ending starts


def _smooth(x: np.ndarray) -> np.ndarray:
    return x * x * (3 - 2 * x)


def _edge(img: np.ndarray, at: int, side: int) -> None:
    """The soft shadow that a door drops on what is behind it. side 0 = above a row, 1/-1 = right/left of a column."""
    k = 1 - 0.5 * np.linspace(1, 0, 46, dtype=np.float32) ** 2
    if side == 0:
        part = img[max(0, at - 46) : at]
        part *= k[::-1][46 - len(part) :, None, None]
    elif side == 1:
        part = img[:, at : at + 46]
        part *= k[None, : part.shape[1], None]
    else:
        lo = max(0, at - 46)
        part = img[:, lo:at]
        part *= k[::-1][None, 46 - part.shape[1] :, None]


def _bubble(typed: str, done: bool, fill, family: str | None) -> np.ndarray:
    """A comment box with what was typed so far, and a send button that lights up when the word is complete."""
    w, h, m = 620, 150, 50
    im = Image.new("RGBA", (w + 2 * m, h + 2 * m), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((m, m + 8, m + w, m + h + 8), h // 2, fill=(0, 0, 0, 150))
    im = im.filter(ImageFilter.GaussianBlur(16))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((m, m, m + w, m + h), h // 2, fill=(255, 255, 255, 255))
    rtl = bool(ARABIC.search(typed)) or not typed
    size = 84
    while typed and font(family, size).getlength(visual(typed)) > w - 230:
        size -= 6
    f, edge = font(family, size), (m + w - 56) if rtl else (m + 56)
    width = f.getlength(visual(typed)) if typed else 0
    if typed:
        d.text((edge - width if rtl else edge, m + h / 2), visual(typed), font=f, fill=(24, 20, 20, 255), anchor="lm")
    x = edge - width - 12 if rtl else edge + width + 8
    d.rounded_rectangle((x, m + 38, x + 5, m + h - 38), 2, fill=(*_deep(fill, 3), 255))
    cx, cy, k = (m + 75 if rtl else m + w - 75), m + h // 2, 1 if rtl else -1
    on = fill if done else (222, 218, 216)
    d.ellipse((cx - 46, cy - 46, cx + 46, cy + 46), fill=(*on, 255))
    arrow = readable_ink(on) if done else (255, 255, 255)
    d.polygon([(cx - 22 * k, cy), (cx + 20 * k, cy - 22), (cx + 8 * k, cy), (cx + 20 * k, cy + 22)], fill=(*arrow, 255))
    return _premultiplied(im)


# ---------------------------------------------------------------- render


def _workers() -> int:
    """Part of the machine only: the site keeps answering while a video is drawn."""
    return max(1, min(6, (os.cpu_count() or 2) // 2))


def _frames(film: Film, total: int) -> Iterator[np.ndarray]:
    n = _workers()
    with ThreadPoolExecutor(n) as pool:
        for start in range(0, total, n * 3):  # a few at a time, so memory stays flat
            yield from pool.map(film.frame, range(start, min(total, start + n * 3)))


def sound(film: Film) -> bytes:
    job, end = film.job, film.shots[-1].start
    typing: tuple[float, ...] = ()
    if job.plan.comment_word:
        n = len(job.plan.comment_word)
        typing = tuple(end + TYPE_FROM + TYPE_FOR * (i + 1) / n for i in range(n))
    cuts = [s.start for s in film.shots[1:]]
    return music.compose(job.seconds, job.plan.mood, cuts, 0.6 if job.media else None, typing, job.seed)


def render(job: MotionJob) -> bytes:
    film = Film(job)
    with tempfile.TemporaryDirectory(prefix="nexa-reel-", ignore_cleanup_errors=True) as tmp:
        return encode.to_mp4(_frames(film, job.seconds * FPS), sound(film), FPS, (W, H), Path(tmp))


_UNDRAWABLE = re.compile(r"[^\w\s\u0600-\u06FF.,!?%&+\-:/'\"()«»…×]", re.UNICODE)


def clean(text: str) -> str:
    """Emoji and symbols the bundled fonts cannot draw are dropped; digits become Western."""
    text = arabic_letters(text).translate(
        {0x0660 + i: str(i) for i in range(10)} | {0x06F0 + i: str(i) for i in range(10)}
    )
    return " ".join(_UNDRAWABLE.sub(" ", text).replace("_", " ").split())
