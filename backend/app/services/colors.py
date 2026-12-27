"""Dominant colors of a logo, computed in code (works with no AI key).

Same idea as the frontend's old in-browser version: skip transparent and near-white pixels,
bucket similar colors, prefer colorful ones, keep distinct picks.
"""

import math
from pathlib import Path

from PIL import Image


def _lightness(r: int, g: int, b: int) -> float:
    return (max(r, g, b) + min(r, g, b)) / 510


def _saturation(r: float, g: float, b: float) -> float:
    mx, mn = max(r, g, b) / 255, min(r, g, b) / 255
    if mx == mn:
        return 0.0
    lum = (mx + mn) / 2
    return (mx - mn) / (2 - mx - mn) if lum > 0.5 else (mx - mn) / (mx + mn)


def _hex(rgb) -> str:
    return "#" + "".join(f"{int(v):02X}" for v in rgb)


def _background(pixels: list, side: int) -> tuple[int, int, int] | None:
    """The one light, solid color around the edge of the picture. None for transparent, mixed or dark edges
    (a dark or strong backdrop, like a colored badge, is usually the brand's own color)."""
    edge = [pixels[i] for i in range(side * side) if i < side or i >= side * (side - 1) or i % side in (0, side - 1)]
    solid = [p[:3] for p in edge if p[3] >= 128]
    if len(solid) < len(edge) * 0.9:
        return None
    mid = tuple(sorted(c[k] for c in solid)[len(solid) // 2] for k in range(3))
    same = sum(math.dist(c, mid) < 30 for c in solid)
    return mid if same >= len(solid) * 0.9 and _lightness(*mid) > 0.75 else None


def dominant_colors(path: Path, count: int = 3) -> list[str]:
    """Up to `count` hex colors, most important first. [] if the image cannot be read (e.g. SVG)."""
    try:
        with Image.open(path) as im:
            im = im.convert("RGBA").resize((64, 64))
            pixels = list(im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata())
    except Exception:  # noqa: BLE001 - any unreadable image means "no colors"
        return []
    background = _background(pixels, 64)
    if background:
        rest = [p for p in pixels if p[3] >= 128 and math.dist(p[:3], background) > 40]
        # The page color behind the mark is not a brand color, unless the logo is nothing else.
        if len(rest) >= len(pixels) * 0.01:
            pixels = rest
    buckets: dict[tuple[int, int, int], list[int]] = {}
    for r, g, b, a in pixels:
        if a < 128 or _lightness(r, g, b) > 0.94:
            continue
        key = (r >> 4, g >> 4, b >> 4)
        acc = buckets.setdefault(key, [0, 0, 0, 0])
        acc[0] += 1
        acc[1] += r
        acc[2] += g
        acc[3] += b
    ranked = []
    for n, r, g, b in buckets.values():
        rgb = (round(r / n), round(g / n), round(b / n))
        ranked.append((n * (0.6 + _saturation(*rgb)), rgb))
    ranked.sort(key=lambda x: x[0], reverse=True)
    picked: list[tuple[int, int, int]] = []
    for _, rgb in ranked:
        if all(math.dist(p, rgb) > 70 for p in picked):
            picked.append(rgb)
        if len(picked) == count:
            break
    return [_hex(p) for p in picked]


def tint(hex_color: str, amount: float = 0.88) -> str:
    """A very light tint (the secondary/background brand color)."""
    n = int(hex_color[1:], 16)
    parts = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    return _hex(round(v + (255 - v) * amount) for v in parts)


def _luminance(hex_color: str) -> float:
    def ch(c: int) -> float:
        v = c / 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b = (int(hex_color[i : i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a: str, b: str) -> float:
    """WCAG contrast ratio between two #RRGGBB colors."""
    la, lb = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def palette_ok(primary: str, secondary: str) -> bool:
    """Path B palettes: white text on primary, and primary text on the light secondary, both AA."""
    return contrast(primary, "#FFFFFF") >= 4.5 and contrast(primary, secondary) >= 4.5
