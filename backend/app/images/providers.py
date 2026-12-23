"""Image providers. Each returns a base picture with NO text; the overlay adds the words in code.

IMAGE_PROVIDER=fake (decision C18) draws a placeholder composition from the brand colors.
IMAGE_PROVIDER=gemini_image (experimental) asks the Google Gemini API (app/images/gemini.py).
IMAGE_PROVIDER=cloudflare (experimental) asks Cloudflare Workers AI (app/images/cloudflare.py).
"""

import io
import math
import random
from dataclasses import dataclass
from typing import Protocol

from PIL import Image, ImageDraw, ImageFont

from app.core.config import get_settings
from app.core.errors import AppError
from app.images.overlay import FONT_DIR, hex_rgb

NO_TEXT_SUFFIX = "no text, no letters, no words, no logos, no watermark"


@dataclass(frozen=True)
class ImageJob:
    prompt: str
    style: str
    width: int
    height: int
    seed: int
    colors: dict[str, str]  # primary, secondary, accent
    refs: tuple[bytes, ...] = ()  # reference pictures (PNG), for models that take them: index 0 is "image 1"


@dataclass(frozen=True)
class ImageOut:
    png: bytes
    model: str
    cost_usd: float = 0.0
    neurons: float | None = None  # Cloudflare Workers AI usage, when the response reports it


class ImageProvider(Protocol):
    name: str

    def generate(self, job: ImageJob) -> ImageOut: ...


class FakeImageProvider:
    """A clearly marked placeholder picture, different for every seed and style. No network, no cost."""

    name = "fake"
    supports_refs = True
    script: list[str] = []  # tests: "fail" makes the next call raise

    def generate(self, job: ImageJob) -> ImageOut:
        if FakeImageProvider.script:
            step = FakeImageProvider.script.pop(0)
            if step == "fail":
                raise AppError("ai_unavailable", 503, {"lastError": "provider_error"})
        img = draw_placeholder(job)
        if job.refs:
            # Stand-in for a model that uses references: the last reference (the product) is pasted in the
            # middle, a little smaller and recolored, like a model that redraws it.
            ref = Image.open(io.BytesIO(job.refs[-1])).convert("RGBA")
            ref.thumbnail((int(job.width * 0.55), int(job.height * 0.55)))
            img = img.convert("RGBA")
            img.alpha_composite(ref, ((job.width - ref.width) // 2, int(job.height * 0.62 - ref.height / 2)))
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "PNG", optimize=True)
        return ImageOut(png=buf.getvalue(), model="fake-image")


def _roles(colors: dict[str, str], seed: int) -> tuple:
    p, s, a = (hex_rgb(colors[k]) for k in ("primary", "secondary", "accent"))
    return [(p, s, a), (s, p, a), (a, s, p)][seed % 3]


def draw_placeholder(job: ImageJob) -> Image.Image:
    w, h = job.width, job.height
    m = min(w, h)
    r = random.Random(job.seed)  # noqa: S311  (decoration only)
    primary, secondary, accent = _roles(job.colors, job.seed)
    img = Image.new("RGB", (w, h), secondary)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    def circle(cx, cy, rad, color, alpha=255):
        d.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(*color, alpha))

    if job.style == "bold":
        img.paste(primary, (0, 0, w, h))
        tilt = math.radians(-12 + r.random() * 24)
        cy, band = h * (0.6 + r.random() * 0.15), m * 0.22
        pts = [(-w * 0.2, cy), (w * 1.2, cy), (w * 1.2, cy + band), (-w * 0.2, cy + band)]
        rot = [
            (w / 2 + (x - w / 2) * math.cos(tilt) - (y - h / 2) * math.sin(tilt),
             h / 2 + (x - w / 2) * math.sin(tilt) + (y - h / 2) * math.cos(tilt))
            for x, y in pts
        ]  # fmt: skip
        d.polygon(rot, fill=(*accent, 255))
        circle(w * (0.15 + r.random() * 0.7), h * 0.2, m * 0.09, secondary, 230)
    elif job.style == "photo":
        # Soft radial light from secondary to accent, a "product" in the middle.
        grad = Image.radial_gradient("L").resize((w, h))
        img = Image.composite(Image.new("RGB", (w, h), accent), Image.new("RGB", (w, h), secondary), grad)
        for _ in range(6):
            circle(w * r.random(), h * r.random() * 0.6, m * (0.05 + r.random() * 0.12), secondary, 70)
        cx, base = w / 2, h * 0.62
        d.ellipse((cx - m * 0.3, base - m * 0.05, cx + m * 0.3, base + m * 0.06), fill=(*primary, 70))
        d.rounded_rectangle(
            (cx - m * 0.16, base - m * 0.42, cx + m * 0.16, base), radius=int(m * 0.05), fill=(*primary, 255)
        )
        d.rectangle((cx - m * 0.16, base - m * 0.3, cx + m * 0.16, base - m * 0.22), fill=(*accent, 255))
    elif job.style == "illustration":
        circle(w / 2, h * 0.55, m * 0.3, accent, 64)
        cx, top = w / 2, h * 0.48
        d.polygon(
            [
                (cx - m * 0.18, top),
                (cx + m * 0.18, top),
                (cx + m * 0.14, top + m * 0.3),
                (cx - m * 0.14, top + m * 0.3),
            ],
            fill=(*primary, 255),
        )
        d.arc((cx + m * 0.1, top + m * 0.03, cx + m * 0.26, top + m * 0.19), -90, 90, fill=(*primary, 255),
              width=int(m * 0.025))  # fmt: skip
        for k in (-1, 0, 1):
            x = cx + k * m * 0.07
            d.line([(x, top - m * 0.02), (x + m * 0.03, top - m * 0.07), (x, top - m * 0.12)], fill=(*accent, 255),
                   width=int(m * 0.015), joint="curve")  # fmt: skip
        for _ in range(8):
            circle(w * (0.1 + r.random() * 0.8), h * (0.3 + r.random() * 0.6), m * 0.012, primary, 128)
    elif job.style == "festive":
        img.paste(primary, (0, 0, w, h))
        for i in range(36):
            x, y, s = w * r.random(), h * r.random(), m * (0.008 + r.random() * 0.018)
            if i % 3 == 0:
                d.polygon(
                    [(x, y - 2 * s), (x + 0.6 * s, y - 0.6 * s), (x + 2 * s, y), (x + 0.6 * s, y + 0.6 * s),
                     (x, y + 2 * s), (x - 0.6 * s, y + 0.6 * s), (x - 2 * s, y), (x - 0.6 * s, y - 0.6 * s)],
                    fill=(*accent, 255),
                )  # fmt: skip
            else:
                circle(x, y, s, secondary if i % 2 else accent, 220)
    else:  # minimal
        circle(w * (0.2 + r.random() * 0.6), h * (0.25 + r.random() * 0.4), m * 0.34, accent, 46)
        circle(w * (0.2 + r.random() * 0.6), h * (0.5 + r.random() * 0.4), m * 0.18, primary, 30)

    img = Image.alpha_composite(img.convert("RGBA"), layer)
    _mark_placeholder(img)
    return img.convert("RGB")


def _mark_placeholder(img: Image.Image) -> None:
    """Small corner tag so nobody mistakes the placeholder for a real AI picture."""
    w, h = img.size
    font = ImageFont.truetype(str(FONT_DIR / "ReadexPro-Bold.ttf"), max(14, int(min(w, h) * 0.018)))
    d = ImageDraw.Draw(img)
    pad = int(min(w, h) * 0.02)
    box = d.textbbox((pad, h - pad), "PLACEHOLDER IMAGE", font=font, anchor="lb")
    d.rounded_rectangle((box[0] - 8, box[1] - 6, box[2] + 8, box[3] + 6), radius=6, fill=(0, 0, 0, 110))
    d.text((pad, h - pad), "PLACEHOLDER IMAGE", font=font, fill=(255, 255, 255, 220), anchor="lb")


_PROVIDERS: dict[str, ImageProvider] = {}


def get_image_provider() -> ImageProvider:
    """The configured provider. An unknown or unconfigured one is an error: never a silent fallback to fake."""
    name = get_settings().image_provider
    if name not in _PROVIDERS:
        if name == "fake":
            _PROVIDERS[name] = FakeImageProvider()
        elif name == "gemini_image":
            from app.images.gemini import GeminiImageProvider

            _PROVIDERS[name] = GeminiImageProvider()
        elif name == "cloudflare":
            from app.images.cloudflare import CloudflareImageProvider

            _PROVIDERS[name] = CloudflareImageProvider()
        else:
            raise AppError("image_not_configured", 503, {"lastError": f"unknown image provider {name!r}"})
    return _PROVIDERS[name]


def reset_image_providers() -> None:
    _PROVIDERS.clear()
