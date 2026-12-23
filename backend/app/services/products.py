"""Product library: real products and their real photos (the hero of every ad).

Each photo keeps its original file untouched. On upload the photo gets a code-only quality check (never
blocking, with tips) and a first light analysis; the cutout runs as a background job (the local model can
take a few seconds), then the light analysis is redone on the product pixels only.

Everything is workspace-scoped. Products and photos are soft-deleted so the UI can offer Undo.
"""

import io
import logging
from typing import Literal

import numpy as np
from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.automation import jobs
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.models import File, Product, ProductPhoto
from app.services import cutout as cut
from app.services import product_vision as vision
from app.services.files import file_url, save_png, save_upload, storage_path

log = logging.getLogger("nexa.products")

MAX_PHOTOS = 6
MIN_SIDE = 300
MAX_PIXELS = 40_000_000
MAX_SIDE_RATIO = 4.0
ANGLES = ("top", "front", "side", "detail", "packaged", "other")
Angle = Literal["top", "front", "side", "detail", "packaged", "other"]


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    price: float | None = Field(default=None, ge=0, le=10_000_000)
    category: str = Field(default="", max_length=60)
    notes: str = Field(default="", max_length=500)


class Stroke(BaseModel):
    mode: Literal["erase", "restore"]
    radius: float = Field(default=0.02, gt=0, le=0.2)
    points: list[tuple[float, float]] = Field(min_length=1, max_length=500)


class BoxIn(BaseModel):
    """A box around the product, 0..1 on the photo (drawn by the owner)."""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0.03, le=1)
    h: float = Field(gt=0.03, le=1)


class RecutIn(BaseModel):
    box: BoxIn | None = None


class RefineIn(BaseModel):
    feather: float = Field(default=1.2, ge=0, le=4)
    shrink: int = Field(default=0, ge=-4, le=4)
    strokes: list[Stroke] = Field(default_factory=list, max_length=50)


# ---------- helpers ----------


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
        log.warning("product file %s: blob not removed", f.id)
    f.deleted_at = utcnow()


def product_row(db: Session, wid: str, pid: str, *, deleted: bool = False) -> Product:
    row = db.get(Product, pid)
    if row is None or row.workspace_id != wid or (row.deleted_at is not None) != deleted:
        raise AppError("product_not_found", 404)
    return row


def photo_row(db: Session, wid: str, photo_id: str, *, deleted: bool = False) -> ProductPhoto:
    row = db.get(ProductPhoto, photo_id)
    if row is None or row.workspace_id != wid or (row.deleted_at is not None) != deleted:
        raise AppError("product_photo_not_found", 404)
    return row


def _photos(db: Session, wid: str, pid: str) -> list[ProductPhoto]:
    return list(db.scalars(
        select(ProductPhoto).where(ProductPhoto.workspace_id == wid, ProductPhoto.product_id == pid,
                                   ProductPhoto.deleted_at.is_(None))
        .order_by(ProductPhoto.position, ProductPhoto.created_at)
    ).all())  # fmt: skip


def load_rgb(path, max_side: int | None = cut.MAX_SIDE) -> np.ndarray:
    """The photo as RGB, rotated like the camera meant it (EXIF), optionally downscaled."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        if max_side:
            im.thumbnail((max_side, max_side))
        return np.asarray(im, dtype=np.uint8).copy()


def _png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG", optimize=False)
    return buf.getvalue()


def photo_out(db: Session, row: ProductPhoto, lang: str = "ar") -> dict:
    q = row.quality or {}
    flags = q.get("flags", [])
    meta = row.cutout_meta or {}
    key = "en" if lang == "en" else "ar"
    return {
        "id": row.id, "productId": row.product_id, "angle": row.angle, "width": row.width, "height": row.height,
        "originalUrl": file_url(row.original_file_id),
        "cutoutUrl": file_url(row.cutout_file_id) if row.cutout_file_id else None,
        "cutoutStatus": row.cutout_status, "cutoutProvider": row.cutout_provider,
        "cutoutConfidence": meta.get("confidence"), "cutoutFlags": meta.get("flags", []),
        "refine": meta.get("refine", {"feather": 1.2, "shrink": 0, "strokes": 0}),
        "useOriginal": row.use_original,
        "quality": {"flags": flags, "tips": [vision.TIPS[f][key] for f in flags if f in vision.TIPS],
                    "metrics": q.get("metrics", {})},
        "light": row.light, "createdAt": row.created_at.isoformat(),
    }  # fmt: skip


def product_out(db: Session, row: Product, lang: str = "ar") -> dict:
    return {
        "id": row.id, "name": row.name, "description": row.description, "price": row.price,
        "category": row.category, "notes": row.notes,
        "photos": [photo_out(db, p, lang) for p in _photos(db, row.workspace_id, row.id)],
        "createdAt": row.created_at.isoformat(), "updatedAt": row.updated_at.isoformat(),
    }  # fmt: skip


# ---------- products ----------


def list_products(db: Session, wid: str, lang: str = "ar") -> list[dict]:
    rows = db.scalars(
        select(Product).where(Product.workspace_id == wid, Product.deleted_at.is_(None))
        .order_by(Product.created_at.desc())
    ).all()  # fmt: skip
    return [product_out(db, r, lang) for r in rows]


def create(db: Session, ctx, data: ProductIn) -> dict:
    row = Product(id=new_id("prd"), workspace_id=ctx.wid, created_by=ctx.user.id, **_clean(data))
    db.add(row)
    db.commit()
    return product_out(db, row)


def _clean(data: ProductIn) -> dict:
    d = data.model_dump()
    for k in ("name", "description", "category", "notes"):
        d[k] = d[k].strip()
    if not d["name"]:
        raise AppError("validation", 422, {"fields": {"name": "required"}})
    return d


def update(db: Session, ctx, pid: str, data: ProductIn) -> dict:
    row = product_row(db, ctx.wid, pid)
    for k, v in _clean(data).items():
        setattr(row, k, v)
    db.commit()
    return product_out(db, row)


def delete(db: Session, ctx, pid: str) -> None:
    row = product_row(db, ctx.wid, pid)
    row.deleted_at = utcnow()
    db.commit()


def restore(db: Session, ctx, pid: str) -> dict:
    row = product_row(db, ctx.wid, pid, deleted=True)
    row.deleted_at = None
    db.commit()
    return product_out(db, row)


# ---------- photos ----------


async def add_photo(db: Session, ctx, pid: str, upload_file: UploadFile, angle: str, lang: str = "ar") -> dict:
    product = product_row(db, ctx.wid, pid)
    if angle not in ANGLES:
        raise AppError("validation", 422, {"fields": {"angle": "invalid"}})
    existing = _photos(db, ctx.wid, pid)
    if len(existing) >= MAX_PHOTOS:
        raise AppError("product_too_many_photos", 409, {"max": MAX_PHOTOS})
    f = await save_upload(db, upload_file, workspace_id=ctx.wid, user_id=ctx.user.id, purpose="product_photo")
    path = storage_path(f.storage_key)
    try:
        with Image.open(path) as im:  # size from the header; EXIF orientations 5 to 8 swap the sides
            w, h = im.size
            if im.getexif().get(0x0112) in (5, 6, 7, 8):
                w, h = h, w
    except (UnidentifiedImageError, OSError):
        path.unlink(missing_ok=True)
        db.expunge(f)
        raise AppError("file_type", 415, {"reason": "unreadable"}) from None
    if min(w, h) < MIN_SIDE or w * h > MAX_PIXELS or max(w, h) / min(w, h) > MAX_SIDE_RATIO:
        path.unlink(missing_ok=True)
        db.expunge(f)
        raise AppError("product_photo_invalid", 422, {"minSide": MIN_SIDE})
    rgb = load_rgb(path, max_side=None if max(w, h) <= cut.MAX_SIDE else cut.MAX_SIDE)
    row = ProductPhoto(id=new_id("pph"), workspace_id=ctx.wid, product_id=product.id, original_file_id=f.id,
                       angle=angle, width=w, height=h, position=len(existing),
                       quality=vision.quality(np.asarray(rgb)), light=vision.light(rgb))  # fmt: skip
    row.quality["metrics"]["minSide"] = int(min(w, h))  # the real size, not the working copy
    if min(w, h) >= vision.MIN_SIDE_OK and "low_resolution" in row.quality["flags"]:
        row.quality["flags"].remove("low_resolution")
    db.add(row)
    db.flush()
    jobs.enqueue(db, "product_cutout", ctx.wid, {"photo_id": row.id}, dedupe_key=f"cutout:{row.id}:0")
    db.commit()
    return photo_out(db, row, lang)


def update_photo(db: Session, ctx, photo_id: str, angle: str | None, use_original: bool | None) -> dict:
    row = photo_row(db, ctx.wid, photo_id)
    if angle is not None:
        if angle not in ANGLES:
            raise AppError("validation", 422, {"fields": {"angle": "invalid"}})
        row.angle = angle
    if use_original is not None:
        row.use_original = use_original
    db.commit()
    return photo_out(db, row)


def delete_photo(db: Session, ctx, photo_id: str) -> None:
    row = photo_row(db, ctx.wid, photo_id)
    row.deleted_at = utcnow()
    db.commit()


def restore_photo(db: Session, ctx, photo_id: str) -> dict:
    row = photo_row(db, ctx.wid, photo_id, deleted=True)
    if len(_photos(db, ctx.wid, row.product_id)) >= MAX_PHOTOS:
        raise AppError("product_too_many_photos", 409, {"max": MAX_PHOTOS})
    product_row(db, ctx.wid, row.product_id)
    row.deleted_at = None
    db.commit()
    return photo_out(db, row)


def recut(db: Session, ctx, photo_id: str, box: BoxIn | None = None) -> dict:
    """Cut again; with a box, the model looks only inside it (the product big, nothing else kept)."""
    row = photo_row(db, ctx.wid, photo_id)
    row.cutout_status = "pending"
    n = (row.cutout_meta or {}).get("runs", 0) + 1
    meta = {**(row.cutout_meta or {}), "runs": n}
    if box is not None:
        meta["box"] = {"x": box.x, "y": box.y, "w": min(box.w, 1 - box.x), "h": min(box.h, 1 - box.y)}
    row.cutout_meta = meta
    jobs.enqueue(db, "product_cutout", ctx.wid, {"photo_id": row.id}, dedupe_key=f"cutout:{row.id}:{n}")
    db.commit()
    return photo_out(db, row)


def _store_cutout(db: Session, row: ProductPhoto, result: cut.Cutout, refine: dict, user_id: str | None) -> None:
    wid = row.workspace_id
    new_cut = save_png(db, workspace_id=wid, user_id=user_id, purpose="product_cutout", data=_png(result.rgba),
                       name="cutout.png")  # fmt: skip
    old = [row.cutout_file_id]
    if result.provider != "stored":
        mask = save_png(db, workspace_id=wid, user_id=user_id, purpose="product_mask", data=_png(result.raw_alpha),
                        name="mask.png")  # fmt: skip
        old.append(row.raw_mask_file_id)
        row.raw_mask_file_id = mask.id
        row.cutout_provider = result.provider
    for fid in old:
        _remove_file(db, wid, fid)
    db.flush()
    row.cutout_file_id = new_cut.id
    ok = "empty" not in result.flags and "background_not_found" not in result.flags
    row.cutout_status = "ready" if ok else "failed"
    row.cutout_meta = {**(row.cutout_meta or {}), "confidence": result.confidence, "flags": result.flags,
                       "refine": refine}  # fmt: skip
    if ok:
        rgb = result.rgba[..., :3]
        row.light = vision.light(rgb, result.rgba[..., 3])


def run_cutout(db: Session, photo_id: str, wid: str) -> None:
    """Job: raw mask from the provider, refinement in code, then the light analysis on the product only."""
    row = db.get(ProductPhoto, photo_id)
    if row is None or row.workspace_id != wid or row.deleted_at is not None:
        return
    f = _file(db, wid, row.original_file_id)
    if f is None:
        row.cutout_status = "failed"
        db.commit()
        return
    rgb = load_rgb(storage_path(f.storage_key))
    box = (row.cutout_meta or {}).get("box")
    result = cut.cut_in_box(rgb, box) if box else cut.cut(rgb)
    review = None if box else _review(db, row, rgb, result)
    if review and review.get("box") and set(review.get("issues", [])) & {"extra_object", "background_left"}:
        boxed = cut.cut_in_box(rgb, review["box"])
        if "empty" not in boxed.flags:
            result = boxed
            review["fixed"] = True
    _store_cutout(db, row, result, {"feather": 1.2, "shrink": 0, "strokes": 0}, None)
    if review:
        row.cutout_meta = {**(row.cutout_meta or {}), "review": review}
    db.commit()


def _review(db: Session, row: ProductPhoto, rgb: np.ndarray, result: cut.Cutout) -> dict | None:
    """A vision model checks the cutout (extra objects, missing parts, rough edges) and gives a tight box around
    the product. Only with a paid key (task cutout_review is private: never a free tier that may use the photo)."""
    from app.ai import config as aicfg

    if not aicfg.has_real_model("cutout_review"):
        return None
    from app.ai.providers import ImageInput
    from app.ai.service import run_text
    from app.core.errors import AppError

    product = db.get(Product, row.product_id)
    gray = np.full_like(rgb, 128)
    a = result.rgba[..., 3:4].astype(np.float32) / 255
    shown = (result.rgba[..., :3] * a + gray * (1 - a)).astype(np.uint8)

    def small(arr):
        img = Image.fromarray(arr)
        img.thumbnail((768, 768))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=88)
        return ImageInput(data=buf.getvalue(), media_type="image/jpeg")

    try:
        out = run_text(db, task="cutout_review", workspace_id=row.workspace_id, user_id=None,
                       inputs={"product_name": product.name if product else "",
                               "category": product.category if product else ""},
                       images=[small(rgb), small(shown)]).data  # fmt: skip
    except AppError as e:
        return {"ok": None, "error": e.code}
    box = None
    if out.product_box is not None:
        b = out.product_box
        x, y = min(1.0, max(0.0, b.x)), min(1.0, max(0.0, b.y))
        w, h = min(1 - x, max(0.0, b.w)), min(1 - y, max(0.0, b.h))
        box = {"x": x, "y": y, "w": w, "h": h} if w > 0.05 and h > 0.05 else None
    return {"ok": out.ok, "issues": list(out.issues), "box": box, "note": out.note, "fixed": False}


def refine(db: Session, ctx, photo_id: str, body: RefineIn) -> dict:
    """Manual refine: re-runs the code refinement on the stored raw mask (no model call), with the owner's
    edge settings and erase/restore strokes."""
    row = photo_row(db, ctx.wid, photo_id)
    mask_file = _file(db, ctx.wid, row.raw_mask_file_id)
    original = _file(db, ctx.wid, row.original_file_id)
    if mask_file is None or original is None:
        raise AppError("cutout_not_ready", 409)
    rgb = load_rgb(storage_path(original.storage_key))
    with Image.open(storage_path(mask_file.storage_key)) as m:
        raw = np.asarray(m.convert("L").resize((rgb.shape[1], rgb.shape[0])), dtype=np.uint8)
    strokes = [s.model_dump() for s in body.strokes]
    result = cut.cut(rgb, raw=raw, feather_px=body.feather, shrink_px=body.shrink, strokes=strokes)
    _store_cutout(db, row, result, {"feather": body.feather, "shrink": body.shrink, "strokes": len(strokes)},
                  ctx.user.id)  # fmt: skip
    db.commit()
    return photo_out(db, row)
