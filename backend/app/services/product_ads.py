"""Ads with the real product (Mode A, source "real_photo"): 4 variants per run, composited in code from the owner's
Ad Templates and the product's cutout. No model redraws the product.

Credits: 0, or 1 when a background plate was generated for a photographic template (the plate is the only model
call; it is logged and counted toward the USD caps). Mode B ("ai_scene", an AI scene around the product) is
experimental and off: it needs a provider that can edit images and an SSIM check that the product is intact.
"""

from __future__ import annotations

import io
import logging
import random
import time
from typing import Literal

import numpy as np
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.core.brand_config import STYLE_PALETTES
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.images import designs, kinds
from app.images import product_ad as pa
from app.images.overlay import to_jpeg
from app.images.providers import NO_TEXT_SUFFIX, ImageJob, get_image_provider
from app.models import AiCall, BrandKit, GeneratedImageRow, ProductPhoto
from app.services import credits, images
from app.services import products as prod
from app.services.files import storage_path

log = logging.getLogger("nexa.product_ads")

VARIANTS = 4  # the owner's choice (2026-12-23): 4 different ads per run
MAX_RETRIES = 2
PLATE_TASK = "product_ad_plate"
VARIANT_SCALE = (1.0, 0.86, 0.95, 0.8)
VARIANT_SHIFT = ((0.0, 0.0), (-1.0, 0.2), (1.0, 0.5), (0.0, -0.6))
ANGLE_FOR_STYLE = {"top_down": "top", "eye_level": "front", "close_up": "detail", "angled": "side"}


class AdTextIn(BaseModel):
    """Every text is off by default. Values come only from the product record or what the owner typed."""

    headline: bool = False
    headlineText: str | None = Field(default=None, max_length=60)  # noqa: N815 (API field name)
    price: bool = False
    tagline: bool = False
    taglineText: str | None = Field(default=None, max_length=80)  # noqa: N815
    cta: bool = False  # a button; the screen pre-fills an editable suggestion from the owner's own posts
    ctaText: str | None = Field(default=None, max_length=40)  # noqa: N815


class ProductAdIn(BaseModel):
    photoId: str | None = None  # noqa: N815  None: the best photo for the templates
    format: Literal["1:1", "4:5", "9:16"] | None = None
    templateIds: list[str] = Field(default_factory=list, max_length=4)  # noqa: N815  None: pinned, then best
    text: AdTextIn = Field(default_factory=AdTextIn)
    # real_photo: made in code, free, always 4 (style "template" = the owner's Ad Templates, "quick" = the
    # design engine's ideas in the brand's colors). ai_same: the same old design with the new product.
    # ai_scene: a new design in the brand's style. The AI modes make `count` pictures (1 credit each).
    mode: Literal["real_photo", "ai_same", "ai_scene"] = "real_photo"
    style: Literal["template", "quick"] = "template"
    logo: bool = False  # off by default: the owner turns the logo on
    count: int = Field(default=1, ge=1, le=4)
    closeness: Literal["close", "balanced", "bold"] = "balanced"
    redrawProduct: bool = False  # noqa: N815  True: keep the product as the model drew it (checked)
    # AI paths: "studio" = an ad shoot; "natural" = a real-life photo (real place, daylight, hands if the old design
    # has them), like the owner's own photos.
    look: Literal["studio", "natural"] = "studio"


def _price_credits() -> int:
    return int((aicfg._raw()[1].get("image_tasks") or {}).get(PLATE_TASK, {}).get("credits", 1))


def price_text(price: float | None, lang: str = "ar") -> str | None:
    """Western digits always; None when the product has no price (never invented)."""
    if price is None:
        return None
    num = f"{price:,.2f}".rstrip("0").rstrip(".")
    return f"{num} ج.م" if lang != "en" else f"EGP {num}"


def _templates(profile: dict | None, ids: list[str], fmt: str | None) -> list[dict]:
    all_t = list((profile or {}).get("templates") or [])
    if ids:
        chosen = [t for i in ids for t in all_t if t["id"] == i]
        if len(chosen) != len(set(ids)):
            raise AppError("style_template_not_found", 404)
        return chosen
    ranked = sorted(all_t, key=lambda t: (not t.get("pinned"), -(t.get("overallConfidence") or 0)))
    if fmt:
        same = [t for t in ranked if t["value"].get("format") == fmt]
        ranked = same + [t for t in ranked if t not in same]
    return ranked


def _pick_photo(db: Session, wid: str, pid: str, photo_id: str | None, profile: dict | None) -> ProductPhoto:
    photos = prod._photos(db, wid, pid)
    if not photos:
        raise AppError("product_no_photos", 422)
    if photo_id:
        p = prod.photo_row(db, wid, photo_id)
        if p.product_id != pid:
            raise AppError("product_photo_not_found", 404)
        return p
    want = ANGLE_FOR_STYLE.get(
        (((profile or {}).get("fields") or {}).get("photoStyle", {}).get("value") or {}).get("angle"), "front"
    )

    def rank(p: ProductPhoto):
        usable = p.use_original or p.cutout_status == "ready"
        return (not usable, p.angle != want, len((p.quality or {}).get("flags", [])))

    return sorted(photos, key=rank)[0]


def _product_pixels(db: Session, wid: str, photo: ProductPhoto) -> tuple[np.ndarray, list[str]]:
    """The cutout (RGBA), or the original photo when the owner chose it or the cutout failed."""
    warnings: list[str] = []
    if not photo.use_original:
        if photo.cutout_status == "pending":
            raise AppError("cutout_not_ready", 409)
        f = prod._file(db, wid, photo.cutout_file_id) if photo.cutout_status == "ready" else None
        if f is not None:
            with Image.open(storage_path(f.storage_key)) as im:
                return np.asarray(im.convert("RGBA")).copy(), warnings
        warnings.append("cutout_failed_used_original")
    f = prod._file(db, wid, photo.original_file_id)
    if f is None:
        raise AppError("product_photo_not_found", 404)
    return pa.opaque(prod.load_rgb(storage_path(f.storage_key))), warnings


def _palette(brand: dict, profile: dict | None) -> list[str]:
    colors = [c for c in ((brand.get("colors") or {}).get(k) for k in ("primary", "secondary", "accent")) if c]
    measured = [
        c["hex"]
        for c in ((((profile or {}).get("fields") or {}).get("palette") or {}).get("value") or {}).get("colors", [])
    ]
    out: list[str] = []
    for c in measured[:3] + colors + list(STYLE_PALETTES["minimal"].values()):
        if c and c.upper() not in out:
            out.append(c.upper())
    return out[:6]


def _plate(db: Session, ctx, tpl: dict, fmt: str) -> Image.Image | None:
    """One generated background plate for a photographic template (no text, no product, no logos)."""
    prompt = (tpl["value"]["background"].get("platePrompt") or "A soft, empty product photo background")[:500]
    w, h = pa.FORMAT_SIZE.get(fmt, pa.FORMAT_SIZE["1:1"])
    started = time.monotonic()
    provider = get_image_provider()
    job = ImageJob(
        prompt=f"{prompt}. {NO_TEXT_SUFFIX}",
        style="photo",
        width=w,
        height=h,
        seed=random.randrange(1, 10_000),  # noqa: S311
        colors={"primary": "#888888", "secondary": "#AAAAAA", "accent": "#666666"},
    )  # noqa: S311
    try:
        res = provider.generate(job)
    except AppError as e:
        db.add(
            AiCall(
                id=new_id("aic"),
                workspace_id=ctx.wid,
                user_id=ctx.user.id,
                task=PLATE_TASK,
                provider=provider.name,
                model="unknown",
                prompt_version="product_ad_plate/v1",
                attempt=1,
                cost_usd=0,
                latency_ms=int((time.monotonic() - started) * 1000),
                ok=False,
                error_code=e.code[:30],
            )
        )
        db.commit()
        log.info("product ads: plate failed (%s), using brand colors", e.code)
        return None
    db.add(
        AiCall(
            id=new_id("aic"),
            workspace_id=ctx.wid,
            user_id=ctx.user.id,
            task=PLATE_TASK,
            provider=provider.name,
            model=res.model,
            prompt_version="product_ad_plate/v1",
            attempt=1,
            cost_usd=res.cost_usd,
            latency_ms=int((time.monotonic() - started) * 1000),
            ok=True,
            neurons=res.neurons,
        )
    )
    db.commit()
    if res.cost_usd:
        credits.add_usd(db, ctx.wid, res.cost_usd)
    return Image.open(io.BytesIO(res.png)).convert("RGB")


def _render_variant(base: pa.AdInput, accepted: list[int]) -> tuple[pa.AdResult, dict]:
    """Retries a failing variant up to MAX_RETRIES times (tighter edge, smaller product), then the clean
    fallback design. Also re-renders once or twice when it is too close to a variant already accepted."""
    tries = [
        dict(tighten=0, scale=base.scale),
        dict(tighten=1, scale=base.scale * 0.92),
        dict(tighten=2, scale=base.scale * 0.82),
    ]
    result, info = None, {"retries": 0, "fallback": False, "similar": False}
    for i, t in enumerate(tries[: MAX_RETRIES + 1]):
        inp = pa.AdInput(**{**base.__dict__, **t})
        result = pa.render(inp)
        info["retries"] = i
        if result.ok:
            break
    if result is None or not result.ok:
        result = pa.render(pa.AdInput(**{**base.__dict__, "template": None, "tighten": 1, "scale": 0.9}))
        info["fallback"] = True
    for bump in (1, 2):
        h = pa.dhash(result.base)
        if all(pa.hamming(h, a) >= pa.MIN_DISTANCE for a in accepted):
            break
        alt = pa.AdInput(
            **{
                **base.__dict__,
                "seed": base.seed + 101 * bump,
                "shift": ((-1) ** bump * 0.8, 0.4 * bump),
                "scale": base.scale * (1 - 0.08 * bump),
                "template": None if info["fallback"] else base.template,
            }
        )
        r2 = pa.render(alt)
        if r2.ok:
            result = r2
    else:
        info["similar"] = True
    if not all(pa.hamming(pa.dhash(result.base), a) >= pa.MIN_DISTANCE for a in accepted):
        info["similar"] = True
    return result, info


def text_for(body: ProductAdIn, product, brand: dict, lang: str) -> pa.TextOptions:
    return pa.TextOptions(
        headline=((body.text.headlineText or product.name).strip() or None) if body.text.headline else None,
        price=price_text(product.price, lang) if body.text.price else None,
        tagline=(body.text.taglineText or "").strip() or None if body.text.tagline else None,
        font=(brand.get("fonts") or {}).get("heading"),
    )


def generate(db: Session, ctx, product_id: str, body: ProductAdIn, lang: str = "ar") -> dict:
    if body.mode in ("ai_same", "ai_scene"):
        provider = get_image_provider()
        if not (get_settings().product_ads_mode_b and getattr(provider, "supports_refs", False)):
            raise AppError("product_ads_mode_b_unavailable", 409)
        from app.services import product_ads_ai

        return product_ads_ai.generate(db, ctx, product_id, body, lang)
    if body.style == "quick":
        return quick(db, ctx, product_id, body, lang)
    product = prod.product_row(db, ctx.wid, product_id)
    kit = db.query(BrandKit).filter(BrandKit.workspace_id == ctx.wid).one_or_none()
    profile = kit.style_profile if kit else None
    photo = _pick_photo(db, ctx.wid, product.id, body.photoId, profile)
    pixels, warnings = _product_pixels(db, ctx.wid, photo)
    templates = _templates(profile, body.templateIds, body.format)
    if not templates:
        warnings.append("no_templates")
    brand, logo = images._context(db, ctx.wid)
    logo = logo if body.logo else None
    palette = _palette(brand, profile)
    text = text_for(body, product, brand, lang)
    if body.text.price and product.price is None:
        warnings.append("price_omitted")

    plan = [templates[i % len(templates)] if templates else None for i in range(VARIANTS)]
    credits.check_caps(db, ctx.wid)
    needs_plate = next((t for t in plan if t and t["value"]["background"]["type"] == "photographic"), None)
    reserve_id = credits.reserve(db, ctx.wid, _price_credits(), PLATE_TASK) if needs_plate else None
    made: list[str] = []
    try:
        plate = _plate(db, ctx, needs_plate, body.format or needs_plate["value"]["format"]) if needs_plate else None
        if needs_plate and plate is None:
            credits.refund(db, ctx.wid, reserve_id)
            reserve_id = None
            warnings.append("plate_failed")
        gen_id = new_id("ign")
        seed0 = random.randrange(1, 10_000)  # noqa: S311
        rows, extra, accepted = [], [], []
        for i, tpl in enumerate(plan):
            fmt = (
                body.format
                or (tpl["value"]["format"] if tpl and tpl["value"]["format"] in pa.FORMAT_SIZE else None)
                or "1:1"
            )
            base = pa.AdInput(
                product=pixels,
                template=tpl["value"] if tpl else None,
                palette=palette,
                fmt=fmt,
                light=photo.light,
                angle=photo.angle,
                plate=plate,
                text=text,
                logo=logo,
                seed=seed0 + i * 37,
                scale=VARIANT_SCALE[i % 4],
                shift=VARIANT_SHIFT[i % 4],
            )
            result, info = _render_variant(base, accepted)
            accepted.append(pa.dhash(result.base))
            base_file = images._store(
                db, ctx.wid, ctx.user.id, _png(result.base), "png", f"minta-product-{i + 1}-base.png"
            )
            final_file = images._store(
                db, ctx.wid, ctx.user.id, to_jpeg(result.image), "jpg", f"minta-product-{i + 1}.jpg"
            )
            made += [base_file.id, final_file.id]
            quality = {"score": result.score, "gates": result.gates, "metrics": result.metrics, **info}
            row = GeneratedImageRow(
                id=new_id("img"),
                workspace_id=ctx.wid,
                source="real_photo",
                request={
                    "prompt": product.name[:300],
                    "ratio": {"9:16": "story"}.get(fmt, "post"),
                    "format": fmt,
                    "style": "real_photo",
                    "useBrand": True,
                    "productId": product.id,
                    "photoId": photo.id,
                    "templateId": tpl["id"] if tpl and not info["fallback"] else None,
                    "quality": quality,
                    "approximateBackground": result.approximate_background,
                    "variant": i + 1,
                },
                colors={
                    "primary": palette[0],
                    "secondary": palette[1 % len(palette)],
                    "accent": palette[2 % len(palette)],
                },
                seed=base.seed,
                provider="compositor",
                base_file_id=base_file.id,
                final_file_id=final_file.id,
                overlay={"text": text.headline or "", "position": "template", "font": text.font},
                generation_id=gen_id,
                created_by=ctx.user.id,
                created_at=utcnow(),
            )
            rows.append(row)
            extra.append(
                {
                    "templateId": row.request["templateId"],
                    "quality": quality,
                    "format": fmt,
                    "approximateBackground": result.approximate_background,
                    "fallback": info["fallback"],
                }
            )
        db.add_all(rows)
        db.commit()
        plate_call = None
        if reserve_id:
            plate_call = (
                db.query(AiCall)
                .filter(AiCall.workspace_id == ctx.wid, AiCall.task == PLATE_TASK, AiCall.ok.is_(True))
                .order_by(AiCall.created_at.desc())
                .first()
            )
            credits.commit(db, ctx.wid, reserve_id, plate_call.id if plate_call else None)
        variants = [{**images.out(r, brand), **e, "source": "real_photo"} for r, e in zip(rows, extra, strict=True)]
        return {
            "variants": variants,
            "credits": _price_credits() if reserve_id else 0,
            "photoId": photo.id,
            "warnings": sorted(set(warnings)),
        }
    except BaseException:
        db.rollback()
        images._retire(db, ctx.wid, *made)
        db.commit()
        credits.refund(db, ctx.wid, reserve_id)
        raise


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def scenes(db: Session, wid: str, templates: list[dict]) -> list[dict]:
    """The measured scene of each old design (measured now for templates made before scenes were)."""
    from app.services import design_recipe

    out = []
    for t in templates:
        f = prod._file(db, wid, t.get("artworkFileId")) if t.get("artworkFileId") else None
        out.append(design_recipe.scene_of(t, storage_path(f.storage_key)) if f else (t.get("scene") or {}))
    return out


def _ideas(db: Session, ctx, profile: dict | None, templates: list[dict], kind, seed: int) -> list[dict]:
    """4 different layout ideas: the brand's best matches by the code, or new ones from a text model when a paid
    key is set up (task design_ideas, 0 credits)."""
    layout = (((profile or {}).get("fields") or {}).get("layout") or {}).get("value") or {}
    ranked = designs.rank_ideas(layout, [{"value": t["value"]} for t in templates])
    if aicfg.has_real_model("design_ideas") and templates:
        from app.ai.service import run_text

        try:
            out = run_text(db, task="design_ideas", workspace_id=ctx.wid, user_id=ctx.user.id, inputs={
                "count": VARIANTS, "kind": kind.name, "ideas": designs.IDEA_NOTES,
                "recipes": [(t.get("recipe") or {}).get("prompt", "") for t in templates][:6],
            }).data.layouts  # fmt: skip
            seen, picked = set(), []
            for lay in out:
                if lay.idea not in seen:
                    seen.add(lay.idea)
                    picked.append({"idea": lay.idea, "mood": lay.mood, "surface": lay.surface,
                                   "pattern": lay.pattern, "twist": lay.twist, "source": "ai"})  # fmt: skip
            for name in designs.pick_ideas(ranked, VARIANTS, seed):
                if len(picked) >= VARIANTS:
                    break
                if name not in seen:
                    seen.add(name)
                    picked.append({"idea": name, "source": "code"})
            return picked[:VARIANTS]
        except AppError as e:
            log.info("design ideas: AI unavailable (%s), using the code's ideas", e.code)
    return [{"idea": n, "source": "code"} for n in designs.pick_ideas(ranked, VARIANTS, seed)]


def quick(db: Session, ctx, product_id: str, body: ProductAdIn, lang: str = "ar") -> dict:
    """The design engine: 4 complete ads drawn in code around the real product, in the brand's colors, on the
    scene the old designs showed. Free, no model call for the pictures."""
    product = prod.product_row(db, ctx.wid, product_id)
    kit = db.query(BrandKit).filter(BrandKit.workspace_id == ctx.wid).one_or_none()
    profile = kit.style_profile if kit else None
    photo = _pick_photo(db, ctx.wid, product.id, body.photoId, profile)
    pixels, warnings = _product_pixels(db, ctx.wid, photo)
    templates = list((profile or {}).get("templates") or [])
    brand, logo = images._context(db, ctx.wid)
    logo = logo if body.logo else None
    palette = _palette(brand, profile)
    kind = kinds.infer(brand.get("business_type"), product.category, product.name, photo.angle)
    spec = designs.scene_from(scenes(db, ctx.wid, templates), brand.get("business_type"), kind)
    roles = designs.roles_from(palette)
    t = text_for(body, product, brand, lang)
    cta = (body.text.ctaText or "").strip() or None if body.text.cta else None
    text = designs.DesignText(headline=t.headline, tagline=t.tagline, cta=cta, price=t.price)
    if body.text.price and product.price is None:
        warnings.append("price_omitted")
    layout = (((profile or {}).get("fields") or {}).get("layout") or {}).get("value") or {}
    logo_pos = layout.get("logo_position") if layout.get("logo_position") not in (None, "none", "center") else "top_end"
    usual = [t["value"].get("format") for t in templates if t["value"].get("format") in pa.FORMAT_SIZE]
    fmt = body.format or (max(set(usual), key=usual.count) if usual else None)
    fmt = fmt if fmt in pa.FORMAT_SIZE else "4:5"
    seed0 = random.randrange(1, 10_000)  # noqa: S311
    ideas = _ideas(db, ctx, profile, templates, kind, seed0)
    gen_id = new_id("ign")
    rows, extra, made = [], [], []
    try:
        for i, idea in enumerate(ideas):
            sp = spec
            if idea.get("source") == "ai":
                sp = designs.SceneSpec(**{**spec.__dict__, "surface": idea["surface"], "pattern": idea["pattern"],
                                          "force_mood": idea["mood"]})  # fmt: skip
            res = designs.render(designs.DesignInput(
                product=pixels, roles=roles, idea=idea["idea"], fmt=fmt, text=text, logo=logo,
                logo_position=logo_pos, scene=sp, font=t.font, seed=seed0 + 53 * i, kind=kind,
            ))  # fmt: skip
            final_file = images._store(db, ctx.wid, ctx.user.id, to_jpeg(res.image), "jpg", f"minta-design-{i + 1}.jpg")
            made.append(final_file.id)
            quality = {"coverage": res.coverage, "textContrast": res.text_contrast, "idea": res.idea,
                       "ideaSource": idea.get("source"), "twist": idea.get("twist"), "kind": kind.name,
                       "scene": spec.source}  # fmt: skip
            row = GeneratedImageRow(
                id=new_id("img"), workspace_id=ctx.wid, source="real_photo",
                request={"prompt": product.name[:300], "ratio": {"9:16": "story"}.get(fmt, "post"), "format": fmt,
                         "style": "quick", "useBrand": True, "productId": product.id, "photoId": photo.id,
                         "templateId": None, "quality": quality, "variant": i + 1, "logo": body.logo},
                colors={"primary": palette[0], "secondary": palette[1 % len(palette)],
                        "accent": palette[2 % len(palette)]},
                seed=seed0 + 53 * i, provider="compositor", base_file_id=final_file.id, final_file_id=final_file.id,
                overlay={"text": text.headline or "", "position": "design", "font": t.font},
                generation_id=gen_id, created_by=ctx.user.id, created_at=utcnow(),
            )  # fmt: skip
            rows.append(row)
            extra.append({"templateId": None, "quality": quality, "format": fmt, "idea": res.idea, "fallback": False,
                          "approximateBackground": False})  # fmt: skip
        db.add_all(rows)
        db.commit()
    except BaseException:
        db.rollback()
        images._retire(db, ctx.wid, *made)
        db.commit()
        raise
    variants = [{**images.out(r, brand), **e, "source": "real_photo"} for r, e in zip(rows, extra, strict=True)]
    return {"variants": variants, "credits": 0, "photoId": photo.id, "kind": kind.name,
            "scene": spec.source, "warnings": sorted(set(warnings))}  # fmt: skip
