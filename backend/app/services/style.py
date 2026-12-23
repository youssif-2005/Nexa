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


def check_rects(width: int, height: int, artwork: Rect, caption: Rect) -> None:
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


def set_crops(db: Session, ctx, sid: str, artwork: Rect, caption: Rect) -> dict:
    row = _scoped_shot(db, ctx.wid, sid)
    original = _file(db, ctx.wid, row.original_file_id)
    if original is None:
        raise AppError("style_original_gone", 409)
    check_rects(row.width, row.height, artwork, caption)
    with Image.open(storage_path(original.storage_key)) as im:
        im.load()
        art = _crop_file(db, ctx, im, artwork, "artwork", 1600)
        cap = _crop_file(db, ctx, im, caption, "caption", 2000)
    for fid in (row.artwork_file_id, row.caption_file_id):
        _remove_file(db, ctx.wid, fid)
    db.flush()
    row.artwork_file_id, row.caption_file_id = art.id, cap.id
    row.rects = {"artwork": artwork.model_dump(), "caption": caption.model_dump()}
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


def _measured(db: Session, wid: str, shots: list[StyleScreenshot]) -> tuple[dict, list[Path], list[str]]:
    paths, sizes, crop_ids = [], [], []
    for s in shots:
        f = _file(db, wid, s.artwork_file_id)
        if f is None:
            continue
        p = storage_path(f.storage_key)
        paths.append(p)
        crop_ids.append(f.id)
        r = (s.rects or {}).get("artwork") or {}
        # The format comes from the rectangle on the full screenshot (the stored crop may be downscaled).
        sizes.append((max(1, round(r.get("w", 1) * s.width)), max(1, round(r.get("h", 1) * s.height))))
    colors = measure.palette(paths)
    return (
        {
            "palette": {"colors": colors, "pairs": measure.readable_pairs(colors)},
            "band": measure.bands(paths),
            "format": measure.usual_format(sizes),
        },
        paths,
        crop_ids,
    )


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
    }
    try:
        ai = run_text(db, task="style_analysis", workspace_id=ctx.wid, user_id=ctx.user.id, inputs=inputs,
                      images=images).data  # fmt: skip
    except AppError as e:
        if e.code not in AI_DOWN:
            raise
        ai_error = e.code
        log.info("style analysis: AI unavailable (%s), keeping the measured parts only", e.code)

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

    profile = {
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
