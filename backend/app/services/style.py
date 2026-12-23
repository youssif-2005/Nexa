"""Learn the owner's style from screenshots of their previous posts.

Flow: upload 3 to 5 screenshots -> the owner marks two rectangles on each (artwork and caption; there is no
automatic detection) -> the backend stores only the two crops -> OCR reads the caption crop -> the owner
corrects the caption and confirms (the original screenshot is deleted then, unless they chose to keep it)
-> analysis: code measures the palette, a color band and the format from the artwork crops only; the
vision model fills layout, photo style, nearest font and writing style -> the Style Profile is saved with
the Brand Kit (a new brand_kit_versions row each time).

Every group of the profile has a confidence, a source (code | ai | owner | not_analyzed) and a lock. A
group the owner edited or confirmed is locked and never overwritten by a later analysis. With the AI down
only the code-measured groups are filled; the rest stay "not_analyzed" (never invented).

Screenshot contents (pixels and caption text) are never logged.
"""

import hashlib
import io
import logging
from pathlib import Path
from typing import Literal

from fastapi import UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.ai.providers import ImageInput
from app.ai.schemas import HEX, LayoutOut, PhotoStyleOut, WritingStyleOut
from app.core.brand_config import ALLOWED_FONTS
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.models import BrandKit, BrandKitVersion, File, StyleScreenshot
from app.services import style_measure as measure
from app.services.files import file_url, save_upload, storage_path

log = logging.getLogger("nexa.style")

MAX_SCREENSHOTS = 5
MIN_SCREENSHOTS = 3
MIN_SIDE = 300
MAX_PIXELS = 40_000_000
MAX_SIDE_RATIO = 4.0  # longer side / shorter side
MIN_RECT_PX = 80
MIN_RECT_SHARE = 0.05
MAX_OVERLAP = 0.2  # of the smaller rectangle
ARTWORK_RATIO = (0.4, 2.5)  # width / height
CAPTION_RATIO = (0.5, 25.0)
PRODUCT_RATIO = (0.2, 5.0)
LOW_CONFIDENCE = 0.5
AI_DOWN = {"ai_unavailable", "ai_refused", "spend_cap"}
GROUPS = ("palette", "layout", "photoStyle", "format", "nearestFont", "writingStyle")
CODE_GROUPS = ("palette", "format")  # measured in code; layout gets the band from code too


# ---------- input shapes ----------


class Rect(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0, le=1)
    h: float = Field(gt=0, le=1)


class PaletteColor(BaseModel):
    hex: str = Field(pattern=HEX)
    ratio: float = Field(ge=0, le=1)


class PaletteValue(BaseModel):
    colors: list[PaletteColor] = Field(min_length=1, max_length=8)
    pairs: list[dict] = Field(default_factory=list)


class Band(BaseModel):
    present: bool
    position: Literal["top", "bottom"] | None = None
    color: str | None = Field(default=None, pattern=HEX)
    height_ratio: float = Field(default=0, ge=0, le=0.5)
    seen_in: int = Field(default=0, ge=0)


class LayoutValue(LayoutOut):
    band: Band


class FontValue(BaseModel):
    font: str

    @field_validator("font")
    @classmethod
    def allowed(cls, v: str) -> str:
        if v not in ALLOWED_FONTS:
            raise ValueError("font not allowed")
        return v


VALUE_MODELS: dict[str, type[BaseModel]] = {
    "palette": PaletteValue,
    "layout": LayoutValue,
    "photoStyle": PhotoStyleOut,
    "writingStyle": WritingStyleOut,
}


def validate_value(group: str, value):
    """An owner edit, checked like model output (allowed values only)."""
    try:
        if group == "format":
            if value not in (*measure.FORMATS, "other"):
                raise ValueError("format")
            return value
        if group == "nearestFont":
            return FontValue(font=value).font
        out = VALUE_MODELS[group].model_validate(value).model_dump()
        if group == "palette":  # readable pairs are always computed, never taken from the client
            out["colors"] = [{**c, "hex": c["hex"].upper()} for c in out["colors"]]
            out["pairs"] = measure.readable_pairs(out["colors"])
        return out
    except (ValidationError, ValueError, TypeError):
        raise AppError("validation", 422, {"fields": {group: "invalid"}}) from None


# ---------- screenshots ----------


def _scoped_shot(db: Session, wid: str, sid: str) -> StyleScreenshot:
    row = db.get(StyleScreenshot, sid)
    if row is None or row.workspace_id != wid or row.deleted_at is not None:
        raise AppError("not_found", 404)
    return row


def _file(db: Session, wid: str, fid: str | None) -> File | None:
    if not fid:
        return None
    f = db.get(File, fid)
    return f if f is not None and f.workspace_id == wid and f.deleted_at is None else None


def _remove_file(db: Session, wid: str, fid: str | None) -> None:
    f = _file(db, wid, fid)
    if f is None:
        return
    try:
        storage_path(f.storage_key).unlink(missing_ok=True)
    except OSError:
        log.warning("style file %s: blob not removed", f.id)
    f.deleted_at = utcnow()


def _active(db: Session, wid: str) -> list[StyleScreenshot]:
    return list(db.scalars(
        select(StyleScreenshot).where(StyleScreenshot.workspace_id == wid, StyleScreenshot.deleted_at.is_(None))
        .order_by(StyleScreenshot.created_at)
    ).all())  # fmt: skip


def shot_out(db: Session, row: StyleScreenshot) -> dict:
    original = _file(db, row.workspace_id, row.original_file_id)
    return {
        "id": row.id, "status": row.status, "width": row.width, "height": row.height, "rects": row.rects,
        "originalUrl": file_url(original.id) if original else None,
        "artworkUrl": file_url(row.artwork_file_id) if row.artwork_file_id else None,
        "captionImageUrl": file_url(row.caption_file_id) if row.caption_file_id else None,
        "ocrText": row.ocr_text, "caption": row.caption, "keepOriginal": row.keep_original,
        "createdAt": row.created_at.isoformat(),
    }  # fmt: skip


async def upload(db: Session, ctx, upload_file: UploadFile, keep_original: bool = False) -> dict:
    if len(_active(db, ctx.wid)) >= MAX_SCREENSHOTS:
        raise AppError("style_too_many", 409, {"max": MAX_SCREENSHOTS})
    f = await save_upload(db, upload_file, workspace_id=ctx.wid, user_id=ctx.user.id, purpose="style_screenshot")
    path = storage_path(f.storage_key)
    try:
        with Image.open(path) as im:
            w, h = im.size  # read from the header: no full decode of a huge image
    except (UnidentifiedImageError, OSError):
        path.unlink(missing_ok=True)
        db.expunge(f)
        raise AppError("file_type", 415, {"reason": "unreadable"}) from None
    problem = None
    if min(w, h) < MIN_SIDE:
        problem = "too_small"
    elif w * h > MAX_PIXELS:
        problem = "too_big"
    elif max(w, h) / min(w, h) > MAX_SIDE_RATIO:
        problem = "odd_ratio"
    if problem:
        path.unlink(missing_ok=True)
        db.expunge(f)
        raise AppError("style_image_invalid", 422, {"reason": problem, "minSide": MIN_SIDE})
    row = StyleScreenshot(id=new_id("sty"), workspace_id=ctx.wid, original_file_id=f.id, width=w, height=h,
                          keep_original=keep_original, created_by=ctx.user.id, created_at=utcnow())  # fmt: skip
    db.add(row)
    db.commit()
    return shot_out(db, row)


def list_shots(db: Session, wid: str) -> list[dict]:
    return [shot_out(db, r) for r in _active(db, wid)]


def delete_shot(db: Session, wid: str, sid: str) -> None:
    row = _scoped_shot(db, wid, sid)
    for fid in (row.original_file_id, row.artwork_file_id, row.caption_file_id):
        _remove_file(db, wid, fid)
    row.deleted_at = utcnow()
    db.commit()


def check_rects(width: int, height: int, artwork: Rect, caption: Rect, product: Rect | None = None) -> None:
    def bad(field: str, reason: str):
        return AppError("style_rect_invalid", 422, {"field": field, "reason": reason})

    for name, r, (lo, hi) in (("artwork", artwork, ARTWORK_RATIO), ("caption", caption, CAPTION_RATIO)):
        if r.x + r.w > 1.0001 or r.y + r.h > 1.0001:
            raise bad(name, "outside")
        pw, ph = r.w * width, r.h * height
        if pw < MIN_RECT_PX or ph < MIN_RECT_PX * (0.3 if name == "caption" else 1):
            raise bad(name, "too_small")
        if r.w * r.h < MIN_RECT_SHARE * (0.3 if name == "caption" else 1):
            raise bad(name, "too_small")
        if not lo <= pw / ph <= hi:
            raise bad(name, "ratio")
    ix = max(0.0, min(artwork.x + artwork.w, caption.x + caption.w) - max(artwork.x, caption.x)) * width
    iy = max(0.0, min(artwork.y + artwork.h, caption.y + caption.h) - max(artwork.y, caption.y)) * height
    smaller = min(artwork.w * artwork.h, caption.w * caption.h) * width * height
    if ix * iy > MAX_OVERLAP * smaller:
        raise bad("caption", "overlap")
    if product is not None:
        # The product area sits inside the artwork (a little slack for a hand-drawn box).
        tol = 0.01
        inside = (product.x >= artwork.x - tol and product.y >= artwork.y - tol
                  and product.x + product.w <= artwork.x + artwork.w + tol
                  and product.y + product.h <= artwork.y + artwork.h + tol)  # fmt: skip
        if not inside:
            raise bad("product", "outside")
        pw, ph = product.w * width, product.h * height
        if min(pw, ph) < MIN_RECT_PX * 0.5 or (product.w * product.h) < 0.04 * artwork.w * artwork.h:
            raise bad("product", "too_small")
        if not PRODUCT_RATIO[0] <= pw / ph <= PRODUCT_RATIO[1]:
            raise bad("product", "ratio")
        if (product.w * product.h) > 0.98 * artwork.w * artwork.h:
            raise bad("product", "whole_artwork")


def _crop_file(db: Session, ctx, im: Image.Image, r: Rect, name: str, max_side: int) -> File:
    w, h = im.size
    box = (round(r.x * w), round(r.y * h), round(min(1, r.x + r.w) * w), round(min(1, r.y + r.h) * h))
    part = im.crop(box).convert("RGB")
    part.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    part.save(buf, "PNG")  # re-encoded: no EXIF or other metadata from the screenshot
    data = buf.getvalue()
    fid = new_id("fil")
    now = utcnow()
    key = f"{ctx.wid}/{now:%Y/%m}/{fid}.png"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    row = File(id=fid, workspace_id=ctx.wid, purpose="style_crop", original_name=f"{name}.png", storage_key=key,
               mime="image/png", kind="png", size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
               status="ready", uploaded_by=ctx.user.id)  # fmt: skip
    db.add(row)
    return row


def set_crops(db: Session, ctx, sid: str, artwork: Rect, caption: Rect, product: Rect | None = None) -> dict:
    row = _scoped_shot(db, ctx.wid, sid)
    original = _file(db, ctx.wid, row.original_file_id)
    if original is None:
        raise AppError("style_original_gone", 409)
    check_rects(row.width, row.height, artwork, caption, product)
    with Image.open(storage_path(original.storage_key)) as im:
        im.load()
        art = _crop_file(db, ctx, im, artwork, "artwork", 1600)
        cap = _crop_file(db, ctx, im, caption, "caption", 2000)
    for fid in (row.artwork_file_id, row.caption_file_id):
        _remove_file(db, ctx.wid, fid)
    db.flush()
    row.artwork_file_id, row.caption_file_id = art.id, cap.id
    row.rects = {"artwork": artwork.model_dump(), "caption": caption.model_dump()}
    if product is not None:
        row.rects["product"] = product.model_dump()
    row.status, row.ocr_text = "cropped", None
    db.commit()
    return shot_out(db, row)


def _image_input(db: Session, wid: str, fid: str | None, side: int) -> ImageInput | None:
    f = _file(db, wid, fid)
    if f is None:
        return None
    with Image.open(storage_path(f.storage_key)) as im:
        im = im.convert("RGB")
        im.thumbnail((side, side))
        buf = io.BytesIO()
        im.save(buf, "PNG")
    return ImageInput(data=buf.getvalue(), media_type="image/png")


def ocr(db: Session, ctx, sid: str) -> dict:
    """Reads the caption crop. The text comes back for the owner to correct; it is never trusted as is."""
    from app.ai.service import run_text

    row = _scoped_shot(db, ctx.wid, sid)
    img = _image_input(db, ctx.wid, row.caption_file_id, 1600)
    if img is None:
        raise AppError("style_crop_first", 409)
    try:
        r = run_text(db, task="caption_ocr", workspace_id=ctx.wid, user_id=ctx.user.id, inputs={}, images=[img])
    except AppError as e:
        if e.code not in AI_DOWN:
            raise
        db.commit()
        return {"text": "", "readable": False, "aiUnavailable": True}
    text = r.data.text.strip() if r.data.readable else ""
    row.ocr_text = text
    db.commit()
    return {"text": text, "readable": bool(r.data.readable), "confidence": r.data.confidence, "aiUnavailable": False}


def confirm(db: Session, ctx, sid: str, caption: str, keep_original: bool | None = None) -> dict:
    """The owner confirmed both rectangles and the caption. The original screenshot is deleted now."""
    row = _scoped_shot(db, ctx.wid, sid)
    if not row.artwork_file_id or not row.caption_file_id:
        raise AppError("style_crop_first", 409)
    if keep_original is not None:
        row.keep_original = keep_original
    row.caption = caption.strip()
    row.status = "confirmed"
    row.confirmed_at = utcnow()
    if not row.keep_original:
        _remove_file(db, ctx.wid, row.original_file_id)
        row.original_file_id = None
    db.commit()
    return shot_out(db, row)


# ---------- the Style Profile ----------


def _kit(db: Session, wid: str) -> BrandKit:
    kit = db.scalar(select(BrandKit).where(BrandKit.workspace_id == wid))
    if kit is None:
        raise AppError("style_needs_brand_kit", 409)
    return kit


def _empty_group() -> dict:
    return {"value": None, "confidence": None, "source": "not_analyzed", "locked": False}


def _save(db: Session, kit: BrandKit, profile: dict, user_id: str | None, change: str) -> dict:
    kit.version += 1
    profile = {**profile, "version": kit.version, "updatedAt": utcnow().isoformat(), "change": change}
    kit.style_profile = profile
    db.add(BrandKitVersion(id=new_id("bkv"), workspace_id=kit.workspace_id, version=kit.version, data=kit.data,
                           style_profile=profile, changed_by=user_id, created_at=utcnow()))  # fmt: skip
    db.commit()
    return profile


def warnings_for(profile: dict | None, confirmed: int) -> list[str]:
    out = []
    if confirmed < MIN_SCREENSHOTS:
        out.append("few_screenshots")
    if profile:
        groups = profile.get("fields", {})
        if any(g.get("source") == "not_analyzed" for g in groups.values()):
            out.append("not_analyzed")
        if any((g.get("confidence") or 1) < LOW_CONFIDENCE and not g.get("locked") for g in groups.values()):
            out.append("low_confidence")
    return out


def get(db: Session, wid: str) -> dict:
    kit = db.scalar(select(BrandKit).where(BrandKit.workspace_id == wid))
    shots = _active(db, wid)
    confirmed = sum(1 for s in shots if s.status == "confirmed")
    profile = kit.style_profile if kit else None
    return {
        "profile": profile,
        "screenshots": [shot_out(db, s) for s in shots],
        "confirmedCount": confirmed,
        "minScreenshots": MIN_SCREENSHOTS,
        "maxScreenshots": MAX_SCREENSHOTS,
        "warnings": warnings_for(profile, confirmed),
    }


def product_box_in_artwork(rects: dict | None) -> dict | None:
    """The owner's product rectangle, moved from screenshot coordinates to artwork coordinates."""
    rects = rects or {}
    a, p = rects.get("artwork"), rects.get("product")
    if not a or not p:
        return None
    x = min(1.0, max(0.0, (p["x"] - a["x"]) / a["w"]))
    y = min(1.0, max(0.0, (p["y"] - a["y"]) / a["h"]))
    return {"x": round(x, 4), "y": round(y, 4), "w": round(min(1 - x, p["w"] / a["w"]), 4),
            "h": round(min(1 - y, p["h"] / a["h"]), 4)}  # fmt: skip


def _measured(db: Session, wid: str, shots: list[StyleScreenshot]) -> tuple[dict, list[Path], list[str]]:
    paths, sizes, crop_ids, per_shot = [], [], [], []
    for s in shots:
        f = _file(db, wid, s.artwork_file_id)
        if f is None:
            continue
        p = storage_path(f.storage_key)
        paths.append(p)
        crop_ids.append(f.id)
        r = (s.rects or {}).get("artwork") or {}
        # The format comes from the rectangle on the full screenshot (the stored crop may be downscaled).
        size = (max(1, round(r.get("w", 1) * s.width)), max(1, round(r.get("h", 1) * s.height)))
        sizes.append(size)
        box = product_box_in_artwork(s.rects)
        b = measure.band(p)
        per_shot.append({"screenshotId": s.id, "artworkFileId": f.id, "format": measure.format_of(*size),
                         "aspect": round(size[0] / size[1], 4), "band": b, "productBox": box,
                         "background": measure.background(p, box, b), "scene": measure.scene(p, box)})  # fmt: skip
    colors = measure.palette(paths)
    return (
        {
            "palette": {"colors": colors, "pairs": measure.readable_pairs(colors)},
            "band": measure.bands(paths),
            "format": measure.usual_format(sizes),
            "shots": per_shot,
        },
        paths,
        crop_ids,
    )


# ---------- ad templates (one per old ad) ----------

TEMPLATE_LOW_CONFIDENCE = 0.5


class SlotBox(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0, le=1)
    h: float = Field(gt=0, le=1)


class ProductSlot(SlotBox):
    rotation: int = Field(default=0, ge=-45, le=45)
    shadow: Literal["none", "soft", "contact", "hard"] = "soft"


class TemplateBackground(BaseModel):
    type: Literal["solid", "gradient", "pattern", "photographic", "not_analyzed"]
    colors: list[str] = Field(default_factory=list, max_length=4)
    angle: int | None = Field(default=None, ge=0, lt=360)
    approximate: bool = False
    platePrompt: str | None = Field(default=None, max_length=600)

    @field_validator("colors")
    @classmethod
    def hexes(cls, v: list[str]) -> list[str]:
        import re

        if any(not re.fullmatch(HEX, c) for c in v):
            raise ValueError("color")
        return [c.upper() for c in v]


class TextSlot(SlotBox):
    role: Literal["headline", "price", "tagline"]
    align: Literal["start", "center", "end"] = "center"
    sizeRatio: float = Field(default=0.08, ge=0.02, le=0.3)
    weight: Literal["regular", "bold", "heavy"] = "bold"
    color: str | None = Field(default=None, pattern=HEX)


class TemplateBand(BaseModel):
    position: Literal["top", "bottom"]
    shape: Literal["straight", "rounded", "diagonal", "wave"] = "straight"
    color: str = Field(pattern=HEX)
    heightRatio: float = Field(ge=0.02, le=0.5)


Frame = Literal["none", "border", "rounded_border", "corner_shapes", "circle_behind_product", "brush_stroke"]


class TemplateValue(BaseModel):
    """What the owner can edit in a template (the rest is bookkeeping)."""

    format: Literal["1:1", "4:5", "9:16", "other"]
    productSlot: ProductSlot | None
    background: TemplateBackground
    textSlots: list[TextSlot] = Field(default_factory=list, max_length=3)
    bands: list[TemplateBand] = Field(default_factory=list, max_length=2)
    logoSlot: SlotBox | None = None
    frame: Frame = "none"
    margins: Literal["tight", "normal", "wide"] = "normal"


def plate_prompt(photo: dict | None, colors: list[str]) -> str:
    """Prompt for a generated background plate that resembles a photographic background (never extracted).
    Only the scene's light, surfaces, mood and colors: never the subject, so the plate stays empty."""
    photo = photo or {}
    bits = ["An empty background scene for a product photo, nothing placed in it"]
    surfaces = [x for x in photo.get("surfaces") or [] if x not in ("none", "plain")]
    if surfaces:
        bits.append("surface: " + ", ".join(surfaces))
    if photo.get("lighting"):
        bits.append(f"{photo['lighting']} light from the {photo.get('light_direction') or 'side'}")
    if photo.get("background") in ("outdoor", "lifestyle", "studio", "textured"):
        bits.append(f"{photo['background']} setting, softly out of focus")
    if photo.get("mood"):
        bits.append("mood: " + ", ".join(photo["mood"]))
    if colors:
        bits.append("colors close to " + ", ".join(colors[:3]))
    bits.append("free space in the middle; no food, no product, no objects, no text, no logos, no people")
    return ". ".join(bits)[:600]


def _box(t) -> dict | None:
    if t is None:
        return None
    x, y, w, h = (min(1.0, max(0.0, float(getattr(t, k)))) for k in ("x", "y", "w", "h"))
    w, h = min(w, 1 - x), min(h, 1 - y)
    return {"x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4)} if w > 0.01 and h > 0.01 else None


def _add_recipes(db: Session, ctx, templates: list[dict], palette: list[str], layout: dict, shots, images) -> None:
    """Every template gets its design written out as a prompt: by the code always, by a vision model when one with a
    paid key is set up (task design_breakdown; never a free tier that may use the owner's photos)."""
    from app.ai.service import run_text
    from app.services import design_recipe

    for t in templates:
        if not (t.get("recipe") and t.get("locked")):
            t["recipe"] = design_recipe.from_code(t, palette, layout)
    if not aicfg.has_real_model("design_breakdown") or not images:
        return
    order = {s.artwork_file_id: i for i, s in enumerate(shots)}
    todo = [t for t in templates if t.get("artworkFileId") in order and not t.get("locked")]
    if not todo or len(todo) != len(images):
        return
    try:
        out = run_text(db, task="design_breakdown", workspace_id=ctx.wid, user_id=ctx.user.id,
                       inputs={"count": len(todo), "recipes": [t["recipe"]["prompt"] for t in todo]},
                       images=images).data.designs  # fmt: skip
    except AppError as e:
        if e.code not in AI_DOWN:
            raise
        log.info("design breakdown: AI unavailable (%s), keeping the code recipes", e.code)
        return
    for t, d in zip(todo, out, strict=False):
        t["recipe"] = {"prompt": d.prompt, "elements": d.elements[:12], "layoutIdea": d.layout_idea,
                       "mood": d.mood, "confidence": max(0.0, min(1.0, d.confidence)), "source": "ai",
                       "codePrompt": t["recipe"]["prompt"]}  # fmt: skip


def build_template(shot: dict, ai, photo: dict | None, palette: list[dict], band_shape: str | None = None) -> dict:
    """One Ad Template from code measurements (format, band, product box, background colors) plus the vision
    model for the rest. Without the model, the parts it would give are "not analyzed" (never guessed)."""
    conf: dict[str, float | None] = {"format": 1.0, "bands": 0.9, "productSlot": None, "background": None,
                                     "textSlots": None, "logoSlot": None, "frame": None}  # fmt: skip
    source: dict[str, str] = {"format": "code", "bands": "code"}
    bg = shot["background"]
    b = shot["band"]
    bands = []
    if b.get("present"):
        shape = band_shape if band_shape in ("straight", "rounded", "diagonal", "wave") else "straight"
        bands.append({"position": b["position"], "shape": shape, "color": b["color"], "heightRatio": b["height_ratio"]})

    product = None
    if shot.get("productBox"):
        product = {**shot["productBox"], "rotation": 0, "shadow": "soft"}
        conf["productSlot"], source["productSlot"] = 1.0, "owner"
    elif ai is not None and _box(ai.product_box):
        product = {**_box(ai.product_box), "rotation": 0, "shadow": ai.shadow}
        conf["productSlot"], source["productSlot"] = max(0.0, min(1.0, ai.confidence)), "ai"
    else:
        # With the model: it found no product in this ad (not an AI failure). Without it: not analyzed.
        source["productSlot"] = "ai" if ai is not None else "not_analyzed"
    if product is not None and ai is not None:
        product["rotation"], product["shadow"] = int(max(-45, min(45, round(ai.product_rotation)))), ai.shadow

    background = {"type": "not_analyzed", "colors": bg.get("colors", []), "angle": bg.get("angle"),
                  "approximate": False, "platePrompt": None}  # fmt: skip
    if bg["type"] in ("solid", "gradient"):
        background["type"] = bg["type"]
        conf["background"], source["background"] = 0.9, "code"
    elif bg["type"] == "textured" and ai is not None:
        kind = ai.background_type if ai.background_type in ("pattern", "photographic") else "photographic"
        background["type"] = kind
        # Photographic backgrounds are never cut out of the old ad: a similar plate is generated later.
        background["approximate"] = True
        if kind == "photographic":
            background["platePrompt"] = plate_prompt(photo, [c["hex"] for c in palette] or bg.get("colors", []))
        conf["background"], source["background"] = max(0.0, min(1.0, ai.confidence)), "ai"
    else:
        source["background"] = "not_analyzed"

    text_slots, logo, frame, margins = [], None, "none", "normal"
    if ai is not None:
        for t in ai.text_slots:
            box = _box(t.box)
            if box:
                text_slots.append({**box, "role": t.role, "align": t.align,
                                   "sizeRatio": round(max(0.02, min(0.3, t.size_ratio)), 3),
                                   "weight": t.weight, "color": None})  # fmt: skip
        logo = _box(ai.logo_box)
        frame, margins = ai.frame, ai.margins
        for k in ("textSlots", "logoSlot", "frame"):
            conf[k], source[k] = max(0.0, min(1.0, ai.confidence)), "ai"
    else:
        for k in ("textSlots", "logoSlot", "frame"):
            source[k] = "not_analyzed"

    known = [c for c in conf.values() if c is not None]
    overall = round(min(known), 2) if known else None
    warnings = []
    if background["approximate"]:
        warnings.append("approximate_background")
    if any(v == "not_analyzed" for v in source.values()):
        warnings.append("not_analyzed")
    if overall is not None and overall < TEMPLATE_LOW_CONFIDENCE:
        warnings.append("low_confidence")
    if product is None:
        warnings.append("no_product_slot")
    return {
        "id": f"tpl_{shot['screenshotId']}",
        "screenshotId": shot["screenshotId"],
        "artworkFileId": shot["artworkFileId"],
        "scene": shot.get("scene"),
        "aspect": shot["aspect"],
        "value": {"format": shot["format"], "productSlot": product, "background": background,
                  "textSlots": text_slots, "bands": bands, "logoSlot": logo, "frame": frame, "margins": margins},
        "confidence": conf,
        "overallConfidence": overall,
        "source": source,
        "warnings": warnings,
        "locked": False,
        "pinned": False,
    }  # fmt: skip


def update_template(db: Session, ctx, tid: str, edits: dict | None, confirm: bool, unlock: bool,
                    pinned: bool | None) -> dict:  # fmt: skip
    """An owner edit replaces the template's value (validated) and locks it; confirm locks it as is."""
    kit = _kit(db, ctx.wid)
    profile = kit.style_profile
    if not profile:
        raise AppError("style_not_analyzed", 409)
    templates = [dict(t) for t in profile.get("templates", [])]
    idx = next((i for i, t in enumerate(templates) if t["id"] == tid), None)
    if idx is None:
        raise AppError("style_template_not_found", 404)
    t = templates[idx]
    if edits:
        try:
            value = TemplateValue.model_validate({**t["value"], **edits}).model_dump()
        except (ValidationError, ValueError, TypeError):
            raise AppError("validation", 422, {"fields": {"template": "invalid"}}) from None
        changed = [k for k in edits if k in value]
        t = {**t, "value": value, "locked": True,
             "source": {**t["source"], **{k: "owner" for k in changed}},
             "confidence": {**t["confidence"], **{k: 1.0 for k in changed}}}  # fmt: skip
        t["warnings"] = [w for w in t["warnings"] if w not in ("not_analyzed", "low_confidence")
                         or any(t["source"].get(k) == "not_analyzed" for k in t["source"])]  # fmt: skip
    if confirm:
        t = {**t, "locked": True}
    if unlock:
        t = {**t, "locked": False}
    if pinned is not None:
        t = {**t, "pinned": pinned}
    templates[idx] = t
    saved = _save(db, kit, {**profile, "templates": templates}, ctx.user.id, "edit")
    return {**get(db, ctx.wid), "profile": saved}


def analyze(db: Session, ctx) -> dict:
    from app.ai.service import run_text

    kit = _kit(db, ctx.wid)
    shots = [s for s in _active(db, ctx.wid) if s.status == "confirmed"]
    if not shots:
        raise AppError("style_no_screenshots", 422, {"min": MIN_SCREENSHOTS})
    m, paths, crop_ids = _measured(db, ctx.wid, shots)
    if not paths:
        raise AppError("style_no_screenshots", 422, {"min": MIN_SCREENSHOTS})
    old = (kit.style_profile or {}).get("fields", {})
    fields = {g: dict(old.get(g) or _empty_group()) for g in GROUPS}

    def put(group: str, value, confidence, source: str):
        if fields[group].get("locked"):
            return  # the owner's choice wins over any new analysis
        fields[group] = {"value": value, "confidence": confidence, "source": source, "locked": False}

    share = sum(c["ratio"] for c in m["palette"]["colors"][:3])
    put("palette", m["palette"] if m["palette"]["colors"] else None, round(min(1.0, share), 2) if share else None,
        "code" if m["palette"]["colors"] else "not_analyzed")  # fmt: skip
    put("format", m["format"], 1.0 if len(shots) > 1 else 0.7, "code")

    ai, ai_error = None, None
    images = [i for i in (_image_input(db, ctx.wid, s.artwork_file_id, 768) for s in shots) if i]
    inputs = {
        "count": len(images),
        "palette": [f"{c['hex']} ({round(c['ratio'] * 100)}%)" for c in m["palette"]["colors"]] or ["none"],
        "band": (f"{m['band']['position']} band, color {m['band']['color']}" if m["band"]["present"] else "none"),
        "band_present": m["band"]["present"],
        "format": m["format"],
        "captions": [s.caption for s in shots if s.caption],
        "measured_templates": [
            {"format": t["format"],
             "band": f"{t['band']['position']} {t['band']['color']}" if t["band"]["present"] else "none",
             "background": t["background"]["type"] + (f" {', '.join(t['background']['colors'])}"
                                                       if t["background"]["colors"] else ""),
             "product_box": ([t["productBox"][k] for k in ("x", "y", "w", "h")] if t["productBox"] else "not given")}
            for t in m["shots"]
        ],
    }  # fmt: skip
    try:
        ai = run_text(db, task="style_analysis", workspace_id=ctx.wid, user_id=ctx.user.id, inputs=inputs,
                      images=images).data  # fmt: skip
    except AppError as e:
        if e.code not in AI_DOWN:
            raise
        ai_error = e.code
        log.info("style analysis: AI unavailable (%s), keeping the measured parts only", e.code)
    # The templates are their own small call (one big schema is too complex for some providers).
    ai_templates = []
    if ai is not None:
        try:
            ai_templates = run_text(db, task="style_templates", workspace_id=ctx.wid, user_id=ctx.user.id,
                                    inputs=inputs, images=images).data.templates  # fmt: skip
        except AppError as e:
            if e.code not in AI_DOWN:
                raise
            log.info("style templates: AI unavailable (%s), keeping the measured parts only", e.code)

    if ai is not None:
        layout = {**ai.layout.model_dump(), "band": m["band"]}
        if not m["band"]["present"]:
            layout["band_shape"] = "none"
        put("layout", layout, ai.layout_confidence, "ai")
        put("photoStyle", ai.photo_style.model_dump(), ai.photo_style_confidence, "ai")
        put("nearestFont", ai.nearest_font, ai.nearest_font_confidence, "ai")
        writing = ai.writing_style.model_dump()
        writing["example_phrasings"] = _short_phrases(writing["example_phrasings"], [s.caption or "" for s in shots])
        conf = ai.writing_style_confidence if inputs["captions"] else min(ai.writing_style_confidence, 0.2)
        put("writingStyle", writing, conf, "ai")
    elif not fields["layout"].get("locked"):
        # Without the model only the measured band is known: keep it, the rest of the layout is not analyzed.
        fields["layout"] = {"value": None, "confidence": None, "source": "not_analyzed", "locked": False,
                            "measured": {"band": m["band"]}}  # fmt: skip

    photo = (fields["photoStyle"].get("value") or {}) if fields["photoStyle"].get("value") else None
    old_templates = {t["id"]: t for t in (kit.style_profile or {}).get("templates", [])}
    templates = []
    for i, shot in enumerate(m["shots"]):
        tid = f"tpl_{shot['screenshotId']}"
        if old_templates.get(tid, {}).get("locked"):
            templates.append(old_templates[tid])  # the owner's template is kept as is
            continue
        band_shape = (fields["layout"].get("value") or {}).get("band_shape")
        templates.append(build_template(shot, ai_templates[i] if i < len(ai_templates) else None, photo,
                                        m["palette"]["colors"], band_shape))  # fmt: skip
    kept = {t["id"] for t in templates}
    templates += [t for tid, t in old_templates.items() if t.get("locked") and tid not in kept]
    _add_recipes(db, ctx, templates, [c["hex"] for c in m["palette"]["colors"]],
                 fields["layout"].get("value") or {}, shots, images)  # fmt: skip

    profile = {
        "templates": templates,
        "fields": fields,
        "screenshotCount": len(shots),
        "referenceCropIds": crop_ids[:MAX_SCREENSHOTS],
        "analyzedAt": utcnow().isoformat(),
        "aiUnavailable": ai_error is not None,
    }
    saved = _save(db, kit, profile, ctx.user.id, "analysis")
    return {**get(db, ctx.wid), "profile": saved}


def _short_phrases(phrases: list[str], captions: list[str]) -> list[str]:
    """At most 6 words each, and never a whole caption (new posts must not reuse the owner's captions)."""
    full = {c.strip() for c in captions if c.strip()}
    out = []
    for p in phrases:
        p = " ".join(p.split()[:6]).strip()
        if p and p not in full and p not in out:
            out.append(p)
    return out[:5]


def update(db: Session, ctx, edits: dict, confirm_groups: list[str], unlock: list[str]) -> dict:
    """Owner edits and confirmations lock a group; unlock lets the next analysis change it again."""
    kit = _kit(db, ctx.wid)
    if not kit.style_profile:
        raise AppError("style_not_analyzed", 409)
    for g in [*edits, *confirm_groups, *unlock]:
        if g not in GROUPS:
            raise AppError("validation", 422, {"fields": {g: "unknown"}})
    profile = {**kit.style_profile, "fields": {g: dict(v) for g, v in kit.style_profile["fields"].items()}}
    fields = profile["fields"]
    for g, value in edits.items():
        fields[g] = {"value": validate_value(g, value), "confidence": 1.0, "source": "owner", "locked": True}
    for g in confirm_groups:
        if fields[g].get("value") is None:
            raise AppError("validation", 422, {"fields": {g: "empty"}})
        fields[g] = {**fields[g], "locked": True}
    for g in unlock:
        fields[g] = {**fields[g], "locked": False}
    saved = _save(db, kit, profile, ctx.user.id, "edit")
    return {**get(db, ctx.wid), "profile": saved}


def versions(db: Session, wid: str) -> list[dict]:
    rows = db.scalars(
        select(BrandKitVersion).where(BrandKitVersion.workspace_id == wid)
        .order_by(BrandKitVersion.version.desc()).limit(60)
    ).all()  # fmt: skip
    rows = [r for r in rows if r.style_profile][:30]  # JSON null is stored as "null", so filter here
    return [{"version": r.version, "createdAt": r.created_at.isoformat(), "change": r.style_profile.get("change"),
             "screenshotCount": r.style_profile.get("screenshotCount")} for r in rows]  # fmt: skip


def restore(db: Session, ctx, version: int) -> dict:
    kit = _kit(db, ctx.wid)
    row = db.scalar(select(BrandKitVersion).where(BrandKitVersion.workspace_id == ctx.wid,
                                                  BrandKitVersion.version == version))  # fmt: skip
    if row is None or not row.style_profile:
        raise AppError("not_found", 404)
    profile = {k: v for k, v in row.style_profile.items() if k not in ("version", "updatedAt", "change")}
    saved = _save(db, kit, {**profile, "restoredFrom": version}, ctx.user.id, "restore")
    return {**get(db, ctx.wid), "profile": saved}


def locked_value(profile: dict | None, group: str):
    """The value a generator should use (any source), or None when the group is not analyzed."""
    g = ((profile or {}).get("fields") or {}).get(group) or {}
    return g.get("value")


def sample(db: Session, ctx) -> dict:
    """A new sample post built from the profile, to compare with the owner's old artworks side by side."""
    from app.ai.service import run_text
    from app.services import images
    from app.services.brand import get_brand_kit, get_business

    kit = _kit(db, ctx.wid)
    profile = kit.style_profile
    writing, photo = locked_value(profile, "writingStyle"), locked_value(profile, "photoStyle")
    if not profile or (writing is None and photo is None):
        raise AppError("style_not_analyzed", 409)
    brand = get_brand_kit(db, ctx.wid) or {}
    inputs = {"brand": brand, "business": get_business(db, ctx.wid), "language": brand.get("language", "egyptian"),
              "writing_style": writing or {}, "photo_style": photo or {}}  # fmt: skip
    r = run_text(db, task="style_sample", workspace_id=ctx.wid, user_id=ctx.user.id, inputs=inputs)
    ratio = "story" if locked_value(profile, "format") == "9:16" else "post"
    image, image_error = None, None
    try:
        image = images.make_one(db, ctx, prompt=r.data.image_prompt, overlay_text=r.data.headline,
                                source="style_sample", ratio=ratio)  # fmt: skip
    except AppError as e:
        image_error = e.code
    db.commit()
    refs = [file_url(fid) for fid in (profile.get("referenceCropIds") or []) if _file(db, ctx.wid, fid)]
    return {"caption": r.data.caption, "headline": r.data.headline, "image": image, "imageError": image_error,
            "references": refs, "credits": r.credits}  # fmt: skip
