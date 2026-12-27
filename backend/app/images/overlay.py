"""Composes the final image in code: Arabic/English headline in the brand font, logo, contrast-safe colors.

Pillow on Windows has no text shaper, so Arabic is shaped here: words are wrapped in logical order, then each
line goes through arabic-reshaper (joined letter forms, lam-alef) and python-bidi (visual order). The bundled
fonts map those presentation forms (scripts/build_fonts.py).

Contrast follows the frontend's readableOn() (light or dark text, whichever contrasts more), but it is
measured against the darkest and the lightest parts behind the text (5th and 95th luminance percentiles),
not just the average. If the worse of the two is under 4.5:1, a scrim band goes behind the text.
"""

import io
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import arabic_reshaper
from bidi import get_display
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageStat

FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
FONT_FILES = {"Readex Pro": "ReadexPro-Bold.ttf", "IBM Plex Sans Arabic": "IBMPlexSansArabic-Bold.ttf"}
DEFAULT_FONT = "Readex Pro"
LIGHT, DARK = "#FFFFFF", "#111111"
MIN_CONTRAST = 4.5
ARABIC = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]")

# AI models sometimes write an Arabic word with Persian or Urdu letters. They look the same but the brand fonts
# do not have them, so they would show as empty boxes.
_FOREIGN = str.maketrans("کگیېےہھۃٹڈڑپچژۀە", "كجييي\u0647\u0647ةتدربجزهه")

_reshaper = arabic_reshaper.ArabicReshaper({"delete_harakat": False, "support_ligatures": True})


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def rgb_hex(c) -> str:
    return "#{:02X}{:02X}{:02X}".format(*(int(round(x)) for x in c[:3]))


def luminance(c) -> float:
    def ch(v: float) -> float:
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b = c[:3]
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b) -> float:
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def readable_on(bg) -> tuple[str, float]:
    """Same rule as web/src/lib/color.ts readableOn(): the candidate with more contrast."""
    light, dark = contrast(bg, hex_rgb(LIGHT)), contrast(bg, hex_rgb(DARK))
    return (LIGHT, light) if light >= dark else (DARK, dark)


@lru_cache(maxsize=64)
def font(family: str | None, size: int) -> ImageFont.FreeTypeFont:
    name = FONT_FILES.get(family or "", FONT_FILES[DEFAULT_FONT])
    return ImageFont.truetype(str(FONT_DIR / name), size, layout_engine=ImageFont.Layout.BASIC)


def arabic_letters(text: str) -> str:
    return text.translate(_FOREIGN)


def visual(line: str) -> str:
    """One logical line -> the glyph order Pillow should draw (shaped, right-to-left where needed)."""
    if not ARABIC.search(line):
        return line
    return get_display(_reshaper.reshape(arabic_letters(line)))


def text_width(line: str, f: ImageFont.FreeTypeFont) -> float:
    return f.getlength(visual(line))


# ---------------------------------------------------------------- fitting


@dataclass
class TextLayout:
    lines: list[str]  # logical order, one entry per line
    size: int
    truncated: bool
    width: int
    height: int


def _wrap(words: list[str], f, max_w: float) -> list[str]:
    lines: list[str] = []
    line = ""
    for w in words:
        trial = f"{line} {w}".strip()
        if line and text_width(trial, f) > max_w:
            lines.append(line)
            line = w
        else:
            line = trial
    if line:
        lines.append(line)
    return lines


def fit_text(text: str, family: str | None, box_w: int, box_h: int, max_lines: int, max_size: int, min_size: int):
    """Biggest size whose wrapped lines fit the box; at the smallest size, extra words become an ellipsis."""
    words = text.split()
    if not words:
        return TextLayout([], max_size, False, 0, 0)
    size = max_size
    while True:
        f = font(family, size)
        lines = _wrap(words, f, box_w)
        line_h = int(size * 1.35)
        widest = max(text_width(ln, f) for ln in lines)
        if len(lines) <= max_lines and line_h * len(lines) <= box_h and widest <= box_w:
            return TextLayout(lines, size, False, int(widest), line_h * len(lines))
        if size <= min_size:
            break
        size = max(min_size, int(size * 0.92))
    # Still too long at the smallest size: keep what fits and end with an ellipsis.
    f = font(family, min_size)
    lines = _wrap(words, f, box_w)[:max_lines]
    while lines and text_width(lines[-1] + "…", f) > box_w:
        cut = lines[-1].rsplit(" ", 1)
        lines[-1] = cut[0] if len(cut) > 1 else lines[-1][:-1]
    lines[-1] = lines[-1].rstrip() + "…"
    widest = max(text_width(ln, f) for ln in lines)
    line_h = int(min_size * 1.35)
    return TextLayout(lines, min_size, True, int(widest), line_h * len(lines))


# ---------------------------------------------------------------- compose


@dataclass
class Overlay:
    text: str
    position: str = "bottom"  # top | center | bottom
    font: str | None = None


@dataclass
class ComposeResult:
    image: Image.Image
    text_color: str
    contrast: float
    scrim: bool
    layout: TextLayout


RATIO_LIMITS = {  # (max lines, share of the height the text may use): a small band, never the whole picture
    "post": (2, 0.16),
    "story": (3, 0.14),
    "cover": (2, 0.2),
}
MAX_TEXT = {"post": 0.072, "story": 0.075, "cover": 0.062}  # largest font size, as a share of the short side


def _region(img: Image.Image, box) -> tuple[tuple[float, float, float], list[tuple[int, int, int]]]:
    """Mean color of the area, and gray stand-ins for its darkest and lightest parts (5th/95th percentile)."""
    x0, y0, x1, y1 = (int(v) for v in box)
    w, h = img.size
    crop = img.crop((max(0, x0), max(0, y0), min(w, x1), min(h, y1))).convert("RGB")
    mean = tuple(ImageStat.Stat(crop).mean)
    hist = crop.convert("L").histogram()
    total, run, lo, hi = sum(hist), 0, 0, 255
    for v, n in enumerate(hist):
        run += n
        if run <= total * 0.05:
            lo = v
        if run < total * 0.95:
            hi = v + 1
    return mean, [(lo, lo, lo), (min(hi, 255),) * 3]


def worst_contrast(text_hex: str, extremes) -> float:
    return min(contrast(hex_rgb(text_hex), c) for c in extremes)


def pick_text(extremes) -> tuple[str, float]:
    """Light or dark, whichever keeps more contrast against both the darkest and lightest parts."""
    return max(((c, worst_contrast(c, extremes)) for c in (LIGHT, DARK)), key=lambda x: x[1])


def compose(
    base: Image.Image,
    *,
    ratio: str,
    overlay: Overlay,
    colors: dict[str, str],
    brand_name: str,
    logo: Image.Image | None,
    use_brand: bool,
) -> ComposeResult:
    img = base.convert("RGB").copy()
    w, h = img.size
    m = min(w, h)
    pad = int(m * 0.06)
    max_lines, share = RATIO_LIMITS.get(ratio, RATIO_LIMITS["post"])
    box_w = int(w * 0.84)
    layout = fit_text(
        overlay.text.strip(), overlay.font, box_w, int(h * share), max_lines,
        max_size=int(m * MAX_TEXT.get(ratio, MAX_TEXT["post"])), min_size=max(18, int(m * 0.032)),
    )  # fmt: skip

    # bottom (default): the band sits in the bottom third, just above the edge margin
    top = {"top": pad + int(m * 0.02), "center": (h - layout.height) // 2}.get(
        overlay.position, h - pad - layout.height - int(m * 0.04)
    )
    band = (w / 2 - layout.width / 2 - m * 0.03, top - m * 0.018, w / 2 + layout.width / 2 + m * 0.03,
            top + layout.height + m * 0.018)  # fmt: skip

    text_color, ratio_value, scrim = LIGHT, 21.0, False
    if layout.lines:
        bg, extremes = _region(img, band)
        text_color, ratio_value = pick_text(extremes)
        if ratio_value < MIN_CONTRAST:
            scrim = True
            band_rgb = hex_rgb(colors["primary"])  # the Brand Kit color (or the style palette): never a fixed color
            alpha = 0.82
            blended = [tuple(e[i] * (1 - alpha) + band_rgb[i] * alpha for i in range(3)) for e in extremes]
            text_color, ratio_value = pick_text(blended)
            if ratio_value < MIN_CONTRAST:  # the band color itself is mid-gray: solid, darkened until it passes
                alpha = 1.0
                text_color, ratio_value = readable_on(band_rgb)
                while ratio_value < MIN_CONTRAST:
                    band_rgb = tuple(int(v * 0.9) for v in band_rgb)
                    text_color, ratio_value = readable_on(band_rgb)
            layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
            ImageDraw.Draw(layer).rounded_rectangle(band, radius=int(m * 0.022), fill=(*band_rgb, int(255 * alpha)))
            img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")

        d = ImageDraw.Draw(img)
        f = font(overlay.font, layout.size)
        line_h = int(layout.size * 1.35)
        for i, line in enumerate(layout.lines):
            d.text((w / 2, top + i * line_h + line_h / 2), visual(line), font=f, fill=hex_rgb(text_color), anchor="mm")

    if use_brand:
        _brand_mark(img, logo, brand_name, overlay)
    return ComposeResult(img, text_color, round(ratio_value, 2), scrim, layout)


def logo_background(logo: Image.Image) -> tuple[int, int, int] | None:
    """The logo's own background color when it is opaque and near white at the corners, else None.

    The badge uses that sampled color (not a fixed white), so a cream background stays cream.
    """
    rgba = logo.convert("RGBA")
    w, h = rgba.size
    if w < 2 or h < 2:
        return None
    corners = [rgba.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
    if any(c[3] < 250 for c in corners):
        return None  # transparent background: no badge needed
    if all(luminance(c[:3]) > 0.85 for c in corners):
        avg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
        return avg
    return None


def _brand_mark(img: Image.Image, logo: Image.Image | None, brand_name: str, overlay: Overlay) -> None:
    """Logo (or the brand name) in the top or bottom corner on the reading side, away from the headline."""
    w, h = img.size
    m = min(w, h)
    pad = int(m * 0.045)
    at_top = overlay.position != "top"
    if logo is not None:
        size = int(m * 0.13)
        mark = ImageOps.contain(logo.convert("RGBA"), (size, size))
        x = w - pad - mark.width
        y = pad if at_top else h - pad - mark.height
        badge = logo_background(mark)
        if badge is not None:  # a logo on a white (light, opaque) background gets a small rounded badge of that color
            inset = max(6, int(m * 0.012))
            ImageDraw.Draw(img).rounded_rectangle(
                (x - inset, y - inset, x + mark.width + inset, y + mark.height + inset),
                radius=max(8, int(m * 0.02)), fill=badge,
            )  # fmt: skip
        img.paste(mark, (x, y), mark)
        return
    name = brand_name.strip()
    if not name:
        return
    f = font(overlay.font, max(16, int(m * 0.034)))
    txt = visual(name)
    tw = f.getlength(txt)
    x, y = w - pad - tw, (pad if at_top else h - pad - int(m * 0.05))
    _, extremes = _region(img, (x - 10, y - 6, x + tw + 10, y + m * 0.05))
    color, ratio_value = pick_text(extremes)
    d = ImageDraw.Draw(img)
    if ratio_value < MIN_CONTRAST:
        d.rounded_rectangle((x - 12, y - 8, x + tw + 12, y + m * 0.05), radius=8, fill=hex_rgb(DARK))
        color = LIGHT
    d.text((x, y), txt, font=f, fill=hex_rgb(color))


def to_jpeg(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=90, optimize=True)
    return buf.getvalue()


def fit_to_ratio(img: Image.Image, size: tuple[int, int]) -> Image.Image:
    """Real providers may return another size: crop to the ratio from the center, then scale."""
    return img if img.size == size else ImageOps.fit(img.convert("RGB"), size, Image.Resampling.LANCZOS)
