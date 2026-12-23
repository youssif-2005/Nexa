"""Synthetic sample ads for `uv run nexa-sample-ads` and the golden-image tests: no keys, no database.

A drawn cup (a cylinder with a handle and a warm top light) on a plain background is cut out by the code-only
cutout, then composited on four synthetic Ad Templates (solid with a band, gradient with text, pattern with a
frame, photographic with a placeholder plate) and the clean fallback design, 4 variants each.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from app.images import product_ad as pa
from app.images.providers import ImageJob, draw_placeholder

PALETTE = ["#6B3E26", "#D9A066", "#2F5D50"]


def product_photo(size: int = 900, bg=(70, 150, 110)) -> np.ndarray:
    """A coffee cup photographed from the front on a plain background (drawn 3x, then reduced: soft edges)."""
    k = 3
    big = np.zeros((size * k, size * k, 3), np.uint8)
    big[:] = bg
    cx, top, bottom, rw = size * k // 2, int(size * k * 0.28), int(size * k * 0.78), int(size * k * 0.2)
    body = (232, 226, 214)
    cv2.rectangle(big, (cx - rw, top), (cx + rw, bottom), body, -1)
    cv2.ellipse(big, (cx, bottom), (rw, rw // 4), 0, 0, 180, body, -1)
    cv2.ellipse(big, (cx + rw, (top + bottom) // 2), (rw // 2, rw // 2), 0, -90, 90, body, rw // 6)
    cv2.ellipse(big, (cx, top), (rw, rw // 4), 0, 0, 360, (120, 72, 40), -1)  # coffee
    # Top light: the upper part is a little brighter.
    ys = np.arange(size * k, dtype=np.float32)[:, None, None] / (size * k)
    lit = np.clip(big.astype(np.float32) * (1.08 - 0.16 * ys), 0, 255).astype(np.uint8)
    mask = np.any(big != np.array(bg, np.uint8), axis=2)
    big = np.where(mask[..., None], lit, big)
    return cv2.resize(big, (size, size), interpolation=cv2.INTER_AREA)


def templates() -> dict[str, dict]:
    slot = {"x": 0.22, "y": 0.18, "w": 0.56, "h": 0.62, "rotation": 0, "shadow": "contact"}
    return {
        "solid_band": {
            "format": "1:1",
            "productSlot": slot,
            "background": {
                "type": "solid",
                "colors": ["#6B3E26"],
                "angle": None,
                "approximate": False,
                "platePrompt": None,
            },
            "textSlots": [],
            "bands": [{"position": "bottom", "shape": "straight", "color": "#F3E6D8", "heightRatio": 0.16}],
            "logoSlot": None,
            "frame": "none",
            "margins": "normal",
        },
        "gradient_text": {
            "format": "4:5",
            "productSlot": {**slot, "y": 0.26, "h": 0.6},
            "background": {
                "type": "gradient",
                "colors": ["#2F5D50", "#D9A066"],
                "angle": 90,
                "approximate": False,
                "platePrompt": None,
            },
            "textSlots": [
                {
                    "x": 0.08,
                    "y": 0.06,
                    "w": 0.84,
                    "h": 0.12,
                    "role": "headline",
                    "align": "center",
                    "sizeRatio": 0.06,
                    "weight": "bold",
                    "color": None,
                },
                {
                    "x": 0.62,
                    "y": 0.2,
                    "w": 0.3,
                    "h": 0.07,
                    "role": "price",
                    "align": "center",
                    "sizeRatio": 0.045,
                    "weight": "bold",
                    "color": None,
                },
            ],
            "bands": [],
            "logoSlot": None,
            "frame": "circle_behind_product",
            "margins": "wide",
        },
        "pattern_frame": {
            "format": "1:1",
            "productSlot": slot,
            "background": {
                "type": "pattern",
                "colors": ["#F3E6D8"],
                "angle": None,
                "approximate": True,
                "platePrompt": None,
            },
            "textSlots": [],
            "bands": [],
            "logoSlot": None,
            "frame": "rounded_border",
            "margins": "normal",
        },
        "photographic": {
            "format": "9:16",
            "productSlot": {"x": 0.18, "y": 0.34, "w": 0.64, "h": 0.42, "rotation": 0, "shadow": "soft"},
            "background": {
                "type": "photographic",
                "colors": ["#806040"],
                "angle": None,
                "approximate": True,
                "platePrompt": "sample",
            },
            "textSlots": [],
            "bands": [],
            "logoSlot": None,
            "frame": "none",
            "margins": "normal",
        },
    }


def cutout_rgba() -> np.ndarray:
    from app.services import cutout

    return cutout.cut(product_photo(), "basic").rgba


def render_set(
    name: str, tpl: dict | None, product: np.ndarray, text: pa.TextOptions | None = None
) -> list[pa.AdResult]:
    fmt = (tpl or {}).get("format", "1:1")
    w, h = pa.FORMAT_SIZE.get(fmt, pa.FORMAT_SIZE["1:1"])
    plate = None
    if tpl and tpl["background"]["type"] == "photographic":
        plate = draw_placeholder(
            ImageJob(
                prompt="sample",
                style="photo",
                width=w,
                height=h,
                seed=7,
                colors={"primary": "#806040", "secondary": "#C9A27A", "accent": "#3E2A1C"},
            )
        )
    out = []
    for i in range(4):
        out.append(
            pa.render(
                pa.AdInput(
                    product=product,
                    template=tpl,
                    palette=PALETTE,
                    fmt=fmt,
                    light={"direction": "top"},
                    angle="front",
                    plate=plate,
                    text=text or pa.TextOptions(),
                    seed=11 + i * 37,
                    scale=(1.0, 0.86, 0.95, 0.8)[i],
                    shift=((0.0, 0.0), (-1.0, 0.2), (1.0, 0.5), (0.0, -0.6))[i],
                )
            )
        )
    return out


def render_all(folder: str | Path) -> list[Path]:
    root = Path(folder)
    root.mkdir(parents=True, exist_ok=True)
    product = cutout_rgba()
    paths: list[Path] = []
    sets = {**templates(), "fallback": None}
    for name, tpl in sets.items():
        text = pa.TextOptions(headline="لاتيه بالكراميل", price="75 ج.م") if name == "gradient_text" else None
        results = render_set(name, tpl, product, text)
        for i, r in enumerate(results, 1):
            p = root / f"{name}_{i}.png"
            r.image.save(p)
            paths.append(p)
        # A contact sheet of the 4 variants with their quality score in the file name.
        thumbs = [r.image.copy() for r in results]
        for t in thumbs:
            t.thumbnail((400, 400))
        sheet = Image.new("RGB", (sum(t.width for t in thumbs) + 30, max(t.height for t in thumbs) + 20), "white")
        x = 10
        for t in thumbs:
            sheet.paste(t, (x, 10))
            x += t.width + 3
        p = root / f"{name}_sheet_{'-'.join(str(r.score) for r in results)}.png"
        sheet.save(p)
        paths.append(p)
    return paths
