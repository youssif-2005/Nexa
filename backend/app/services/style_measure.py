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
