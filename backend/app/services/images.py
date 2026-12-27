"""Image Studio: a run of 4 images (base picture from the provider + overlay in code), regenerate one,
edit the overlay text for free, library with soft delete. Both files are kept: base (no text) and final."""

import hashlib
import io
import json
import random
import re
import time
from datetime import UTC, datetime

from PIL import Image
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.ai.service import run_text
from app.core.brand_config import IMAGE_PROMPT_IDEAS, STYLE_PALETTES
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.db.scoped import get_scoped, scoped
from app.images import RATIO_SIZE
from app.images.overlay import Overlay, fit_to_ratio, to_jpeg
from app.images.providers import NO_TEXT_SUFFIX, ImageJob, get_image_provider
from app.models import AiCall, File, GeneratedImageRow
from app.services import credits
from app.services.brand import _logo_file_id, get_brand_kit, get_business
from app.services.files import file_url, storage_path

IMAGES_PER_RUN = 4
FREE_REGENERATIONS = 3  # per image; included in the run's cost
DEFAULT_POSITION = "top"  # the same design as the product ads: headline in calm space at the top (editable)
# Every picture MINTA makes follows the product ads' look: the scene leaves calm space at the top for the headline.
HEADLINE_SPACE = "Leave calm, empty space at the top for a headline added later"
TASK = "image_ad"


def _price() -> int:
    return int((aicfg._raw()[1].get("image_tasks") or {}).get(TASK, {}).get("credits", 2))


def _store(db: Session, workspace_id: str, user_id: str | None, data: bytes, kind: str, name: str) -> File:
    file_id = new_id("fil")
    now = datetime.now(UTC)
    key = f"{workspace_id}/{now:%Y/%m}/{file_id}.{kind}"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    row = File(
        id=file_id, workspace_id=workspace_id, purpose="generated_image", original_name=name, storage_key=key,
        mime="image/png" if kind == "png" else "image/jpeg", kind=kind, size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(), status="ready", uploaded_by=user_id,
    )  # fmt: skip
    db.add(row)
    return row


def _load(db: Session, workspace_id: str, file_id: str) -> Image.Image:
    f = get_scoped(db, File, workspace_id, file_id)
    return Image.open(io.BytesIO(storage_path(f.storage_key).read_bytes()))


def _logo(db: Session, workspace_id: str, brand: dict | None) -> Image.Image | None:
    """The workspace's own logo as a raster image (SVG logos fall back to the brand name)."""
    fid = _logo_file_id(db, workspace_id, (brand or {}).get("logo_url") or "")
    if not fid:
        return None
    f = db.scalar(scoped(File, workspace_id).where(File.id == fid, File.deleted_at.is_(None)))
    if f is None or f.kind not in ("png", "jpg", "webp"):
        return None
    return Image.open(storage_path(f.storage_key)).convert("RGBA")


def _context(db: Session, workspace_id: str):
    brand = get_brand_kit(db, workspace_id) or {}
    return brand, _logo(db, workspace_id, brand)


def out(row: GeneratedImageRow, brand: dict) -> dict:
    req = row.request or {}
    return {
        "id": row.id,
        "prompt": req.get("prompt", ""),
        "ratio": req.get("ratio", "post"),
        "style": req.get("style", "minimal"),
        "useBrand": bool(req.get("useBrand", True)),
        "seed": row.seed,
        "colors": row.colors,
        "brandName": brand.get("brand_name", ""),
        "logoUrl": brand.get("logo_url", ""),
        "url": file_url(row.final_file_id),
        "baseUrl": file_url(row.base_file_id),
        "overlay": {"text": row.overlay.get("text", ""), "position": row.overlay.get("position", "bottom")},
        "createdAt": row.created_at,
    }


def _log_image_call(db, workspace_id, user_id, model: str, started: float, ok: bool, cost: float, error=None,
                    provider: str | None = None, neurons: float | None = None) -> AiCall:  # fmt: skip
    row = AiCall(
        id=new_id("aic"), workspace_id=workspace_id, user_id=user_id, task=TASK,
        provider=provider or get_settings().image_provider,
        model=model, prompt_version="image_ad/v1", attempt=1, cost_usd=cost,
        latency_ms=int((time.monotonic() - started) * 1000), ok=ok, error_code=error, neurons=neurons,
    )  # fmt: skip
    db.add(row)
    db.commit()
    if cost:
        credits.add_usd(db, workspace_id, cost)
    return row


def _model_name() -> str:
    s = get_settings()
    models = {"gemini_image": s.gemini_image_model, "cloudflare": s.cloudflare_image_model, "fake": "fake-image"}
    return models.get(s.image_provider) or "unknown"


def _render(db, ctx, *, req: dict, colors: dict, seed: int, overlay: Overlay, brand: dict, logo) -> tuple[File, File]:
    """One base picture from the provider, then the overlay. Returns (base file, final file)."""
    w, h = RATIO_SIZE[req["ratio"]]
    from app.services.product_ads_ai import PHOTO_DIRECTION

    look = f"{PHOTO_DIRECTION}. " if req["style"] == "photo" else ""
    palette = ", ".join(c for c in (colors.get("primary"), colors.get("secondary"), colors.get("accent")) if c)
    job = ImageJob(
        prompt=f"{req['prompt']}. Style: {req['style']}. {look}{HEADLINE_SPACE}. Brand color palette for the scene: "
        f"{palette}. {NO_TEXT_SUFFIX}",
        style=req["style"], width=w, height=h, seed=seed, colors=colors,
    )  # fmt: skip
    started = time.monotonic()
    try:
        provider = get_image_provider()
        result = provider.generate(job)
    except AppError as e:
        # Logged with the model that was asked and why it failed (never a key), then the run is refunded.
        reason = f"{e.code}:{(e.details or {}).get('lastError', '')}"[:30]
        _log_image_call(db, ctx.wid, ctx.user.id, _model_name(), started, False, 0, reason)
        raise
    _log_image_call(db, ctx.wid, ctx.user.id, result.model, started, True, result.cost_usd, provider=provider.name,
                    neurons=result.neurons)  # fmt: skip
    base_img = fit_to_ratio(Image.open(io.BytesIO(result.png)), (w, h))
    buf = io.BytesIO()
    base_img.save(buf, "PNG", optimize=True)
    base = _store(db, ctx.wid, ctx.user.id, buf.getvalue(), "png", f"minta-{req['ratio']}-base.png")
    final = _final(db, ctx, base_img, req=req, colors=colors, overlay=overlay, brand=brand, logo=logo)
    return base, final


def _final(db, ctx, base_img, *, req, colors, overlay: Overlay, brand: dict, logo) -> File:
    """The same design as the product ads (designs.overlay_text): the headline drawn in code in calm space, a soft
    scrim only when the picture is busy, and the logo only when the owner turned it on (off by default)."""
    from app.images import designs

    roles = designs.roles_from([c for c in (colors.get("primary"), colors.get("secondary"), colors.get("accent")) if c])
    w, h = base_img.size
    avoid = (0, 0, w, int(0.3 * h)) if overlay.position == "bottom" else None  # "bottom": keep the top clear
    image, _ = designs.overlay_text(
        base_img, roles, designs.DesignText(headline=overlay.text or None), overlay.font,
        logo if req.get("logo") else None, "top_end", avoid=avoid,
    )  # fmt: skip
    return _store(db, ctx.wid, ctx.user.id, to_jpeg(image), "jpg", f"minta-{req['ratio']}.jpg")


_AR_WORD = re.compile(r"[\u0621-\u064A]+")
_PREFIXES = ("", "و", "ب", "ف", "ك", "ل", "ال", "وال", "بال", "فال", "كال", "لل", "ولل")


def match_spelling(headline: str, *sources) -> str:
    """Words the headline ends with ه, where the description or business info writes them with ة, take the ة
    spelling (بسبوسه -> بسبوسة). Only words found in the sources change, so a pronoun ending (طعمه) stays.
    """
    text = " ".join(json.dumps(s, ensure_ascii=False) if not isinstance(s, str) else s for s in sources if s)
    stems = {w[:-1] for w in _AR_WORD.findall(text) if w.endswith("ة") and len(w) >= 3}
    stems |= {w[len(p) :] for w in stems for p in ("ال",) if w.startswith(p) and len(w) - len(p) >= 2}

    def fix(m: re.Match) -> str:
        word = m.group(0)
        if not word.endswith("ه"):
            return word
        body = word[:-1]
        if any(body == p + stem for stem in stems for p in _PREFIXES):
            return body + "ة"
        return word

    return _AR_WORD.sub(fix, headline)


def headline_for(db, ctx, prompt: str, brand: dict) -> str:
    """Short headline for the image (free text call); the prompt itself if the AI is unavailable."""
    business = get_business(db, ctx.wid)
    try:
        data = run_text(
            db, task="image_headline", workspace_id=ctx.wid, user_id=ctx.user.id,
            inputs={"prompt": prompt, "brand": brand or None, "business": business,
                    "language": brand.get("language", "egyptian")},
        ).data  # fmt: skip
        text = match_spelling(data.headline.strip(), prompt, business, brand.get("brand_name") if brand else None)
        if text:
            return text[:80]
    except AppError as e:
        if e.code not in ("ai_unavailable", "ai_refused", "spend_cap"):
            raise
    return " ".join(prompt.split()[:8])


def generate(db: Session, ctx, req: dict, overlay_text: str | None = None) -> list[dict]:
    """A run of IMAGES_PER_RUN images. Costs the image_ad credits (refunded if the run fails)."""
    credits.check_caps(db, ctx.wid)
    reserve_id = credits.reserve(db, ctx.wid, _price(), TASK)
    made_files: list[str] = []
    try:
        brand, logo = _context(db, ctx.wid)
        colors = (
            dict(brand.get("colors") or STYLE_PALETTES[req["style"]])
            if req["useBrand"]
            else STYLE_PALETTES[req["style"]]
        )
        colors = {k: colors.get(k) or STYLE_PALETTES[req["style"]][k] for k in ("primary", "secondary", "accent")}
        text = overlay_text.strip() if overlay_text is not None else headline_for(db, ctx, req["prompt"], brand)
        gen_id = new_id("ign")
        base_seed = random.randrange(1, 10_000) * 3  # noqa: S311
        rows: list[GeneratedImageRow] = []
        for i in range(IMAGES_PER_RUN):
            seed = base_seed + i  # seed % 3 rotates the color roles, so the 4 images differ
            ov = Overlay(text=text, position=DEFAULT_POSITION, font=(brand.get("fonts") or {}).get("heading"))
            base, final = _render(db, ctx, req=req, colors=colors, seed=seed, overlay=ov, brand=brand, logo=logo)
            made_files += [base.id, final.id]
            row = GeneratedImageRow(
                id=new_id("img"), workspace_id=ctx.wid, source="generated", request=req, colors=colors, seed=seed,
                provider=get_image_provider().name, base_file_id=base.id, final_file_id=final.id,
                overlay={"text": ov.text, "position": ov.position, "font": ov.font}, generation_id=gen_id,
                created_by=ctx.user.id, created_at=utcnow(),
            )  # fmt: skip
            rows.append(row)
        db.add_all(rows)  # only when the whole run worked
        db.commit()
        first_call = db.scalar(
            scoped(AiCall, ctx.wid).where(AiCall.task == TASK, AiCall.ok.is_(True)).order_by(AiCall.created_at.desc())
        )
        credits.commit(db, ctx.wid, reserve_id, first_call.id if first_call else None)
        return [out(r, brand) for r in rows]
    except BaseException:
        db.rollback()
        _retire(db, ctx.wid, *made_files)
        db.commit()
        credits.refund(db, ctx.wid, reserve_id)
        raise


def make_one(db: Session, ctx, *, prompt: str, overlay_text: str, source: str, style: str = "photo",
             ratio: str = "post") -> dict:  # fmt: skip
    """One branded image for another tool (occasion campaigns). No credits here: the caller already charged.
    Saved to the image library like a Studio image. Not committed (the caller commits)."""
    brand, logo = _context(db, ctx.wid)
    colors = dict(brand.get("colors") or STYLE_PALETTES[style])
    colors = {k: colors.get(k) or STYLE_PALETTES[style][k] for k in ("primary", "secondary", "accent")}
    req = {"prompt": prompt[:300], "ratio": ratio, "style": style, "useBrand": True}
    seed = random.randrange(1, 10_000) * 3  # noqa: S311
    ov = Overlay(text=overlay_text, position=DEFAULT_POSITION, font=(brand.get("fonts") or {}).get("heading"))
    base, final = _render(db, ctx, req=req, colors=colors, seed=seed, overlay=ov, brand=brand, logo=logo)
    row = GeneratedImageRow(
        id=new_id("img"), workspace_id=ctx.wid, source=source, request=req, colors=colors, seed=seed,
        provider=get_image_provider().name, base_file_id=base.id, final_file_id=final.id,
        overlay={"text": ov.text, "position": ov.position, "font": ov.font}, generation_id=new_id("ign"),
        created_by=ctx.user.id, created_at=utcnow(),
    )  # fmt: skip
    db.add(row)
    db.flush()
    return out(row, brand)


def _active(db: Session, workspace_id: str, image_id: str) -> GeneratedImageRow:
    row = get_scoped(db, GeneratedImageRow, workspace_id, image_id)
    if row.deleted_at is not None:
        raise AppError("not_found", 404)
    return row


def regenerate(db: Session, ctx, image_id: str) -> dict:
    """A new picture with the same settings and the same overlay. Free, up to FREE_REGENERATIONS per image."""
    row = _active(db, ctx.wid, image_id)
    if row.source in ("real_photo", "ai_product"):
        raise AppError("product_ad_regenerate", 409)
    if row.regenerations >= FREE_REGENERATIONS:
        raise AppError("limit", 429, {"freeRegenerations": FREE_REGENERATIONS})
    credits.check_caps(db, ctx.wid)
    brand, logo = _context(db, ctx.wid)
    seed = row.seed + 3 * random.randrange(1, 300)  # noqa: S311  (same color roles, new composition)
    ov = Overlay(**{k: row.overlay.get(k) for k in ("text", "position", "font")})
    base, final = _render(db, ctx, req=row.request, colors=row.colors, seed=seed, overlay=ov, brand=brand, logo=logo)
    _retire(db, ctx.wid, row.base_file_id, row.final_file_id)
    row.seed, row.base_file_id, row.final_file_id = seed, base.id, final.id
    row.regenerations += 1
    row.created_at = utcnow()
    db.commit()
    return out(row, brand)


def edit_overlay(db: Session, ctx, image_id: str, text: str, position: str) -> dict:
    """Re-draw only the text on the saved base picture. No model call, no credits."""
    row = _active(db, ctx.wid, image_id)
    brand, logo = _context(db, ctx.wid)
    ov = Overlay(text=text.strip(), position=position, font=(brand.get("fonts") or {}).get("heading"))
    base_img = _load(db, ctx.wid, row.base_file_id)
    final = _final(db, ctx, base_img, req=row.request, colors=row.colors, overlay=ov, brand=brand, logo=logo)
    _retire(db, ctx.wid, row.final_file_id)
    row.final_file_id = final.id
    row.overlay = {"text": ov.text, "position": ov.position, "font": ov.font}
    db.commit()
    return out(row, brand)


def _retire(db: Session, workspace_id: str, *file_ids: str) -> None:
    """Old versions are soft-deleted; the blobs go with the Phase 4 cleanup job."""
    for fid in file_ids:
        f = db.scalar(scoped(File, workspace_id).where(File.id == fid))
        if f is not None and f.deleted_at is None:
            f.deleted_at = utcnow()


def list_images(db: Session, workspace_id: str) -> list[dict]:
    brand = get_brand_kit(db, workspace_id) or {}
    rows = db.scalars(
        scoped(GeneratedImageRow, workspace_id)
        .where(GeneratedImageRow.deleted_at.is_(None))
        .order_by(GeneratedImageRow.created_at.desc())
    )
    return [out(r, brand) for r in rows]


def remove(db: Session, workspace_id: str, image_id: str) -> None:
    row = _active(db, workspace_id, image_id)
    row.deleted_at = utcnow()
    db.commit()


def restore(db: Session, workspace_id: str, image_id: str) -> dict:
    row = get_scoped(db, GeneratedImageRow, workspace_id, image_id)
    row.deleted_at = None
    db.commit()
    return out(row, get_brand_kit(db, workspace_id) or {})


def ideas(db: Session, workspace_id: str) -> list[str]:
    brand = get_brand_kit(db, workspace_id) or {}
    btype = brand.get("business_type") or (get_business(db, workspace_id) or {}).get("type") or "other"
    return IMAGE_PROMPT_IDEAS.get(btype, IMAGE_PROMPT_IDEAS["other"])
