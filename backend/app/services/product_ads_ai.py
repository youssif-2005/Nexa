"""Ads with the real product, AI path: the image model makes the picture with the product in it, then the code
puts the real product back where the model drew it (smart blend) and draws the text.

- ai_same: the same old design (one Ad Template's artwork as reference 1), with the new product in place of the
  old one; the old text, prices and logos are left out by the model and redrawn by the code from the product
  record only.
- ai_scene: a new design in the brand's style (one or two old designs as references), at the closeness the
  owner chose (close, balanced, bold), checked after the picture is made.

The owner chooses how many pictures (1 to 4, default 1); each costs 1 credit, refunded when it fails. Works for
any product: the product kind (food, package, garment...) sets what the model must keep and whether colors may be
matched. redrawProduct=True keeps the product as the model drew it, with a check that it did not change.
"""

from __future__ import annotations

import io
import logging
import random
import time

import numpy as np
from PIL import Image, ImageOps

from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.images import blend, designs, kinds
from app.images import product_ad as pa
from app.images.overlay import to_jpeg
from app.images.providers import NO_TEXT_SUFFIX, ImageJob, get_image_provider
from app.models import AiCall, BrandKit, GeneratedImageRow
from app.services import credits, cutout, images
from app.services import product_ads as base
from app.services import products as prod
from app.services.files import storage_path

log = logging.getLogger("nexa.product_ads_ai")

TASK = "product_ad_ai"
CHANGED_LIMIT = 0.45  # above this the drawn product is too different from the real one
# At or below this (found by its own features) the model's product is kept as drawn: its light, shadows and angle
# already belong to the scene, and a pasted photo looks cut out next to it. Above it the real product goes back in.
FAITHFUL_LIMIT = 0.4
# The look every AI picture aims for: a real ad shoot, not a flat graphic.
PHOTO_DIRECTION = (
    "High-end advertising photograph shot by a professional studio: soft key light with a gentle rim light, "
    "realistic shadows and reflections, rich true textures, shallow depth of field, crisp focus on the product, "
    "refined color grading, premium and appetizing feel"
)

CLOSENESS_WORDS = {
    "close": "Follow the style of the reference design closely: the same kind of background, surfaces, decorations, "
    "palette and lighting, in a new arrangement.",
    "balanced": "Use the same brand style as the reference design (palette, mood, lighting, kind of decorations) but "
    "a fresh composition and a new background idea. Do not copy the reference.",
    "bold": "Keep only the brand palette and mood of the reference design and invent a new, creative scene and "
    "layout around the product.",
}
# The real-life look (any business): a real place and real light, like a phone photo by a good photographer.
LIFE_DIRECTION = (
    "Authentic real-life photograph, not a studio shot: natural daylight, a real place that fits the business, "
    "real hands or people only where the reference has them, true colors and textures, a slight natural depth of "
    "field, sharp on the product, like a candid photo taken by a skilled photographer with a good phone camera"
)
# Different directions for each picture of one run, so the pictures are not alike.
TWISTS = (
    "a warm, inviting scene",
    "a clean, minimal scene with one strong decorative shape",
    "a dramatic scene with a spotlight and darker edges",
    "a lively scene with playful graphic shapes in the brand colors",
)


def _price() -> int:
    from app.ai import config as aicfg

    return int((aicfg._raw()[1].get("image_tasks") or {}).get(TASK, {}).get("credits", 1))


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def _product_ref(pixels: np.ndarray, bg=(236, 236, 236)) -> bytes:
    """The real product on a plain light gray, small: the model's reference for what to put in the picture."""
    p = Image.fromarray(pixels)
    bb = p.getbbox()
    if bb:
        p = p.crop(bb)
    p.thumbnail((440, 440), Image.Resampling.LANCZOS)
    c = Image.new("RGBA", (511, 511), (*bg, 255))
    c.alpha_composite(p, ((511 - p.width) // 2, (511 - p.height) // 2))
    return _png(c.convert("RGB"))


def _artwork(db, wid: str, tpl: dict) -> Image.Image | None:
    f = prod._file(db, wid, tpl.get("artworkFileId")) if tpl.get("artworkFileId") else None
    if f is None:
        return None
    with Image.open(storage_path(f.storage_key)) as im:
        return im.convert("RGB")


def _cover(img: Image.Image, w: int, h: int) -> Image.Image:
    return ImageOps.fit(img.convert("RGB"), (w, h), Image.Resampling.LANCZOS)


def _requested(tpl: dict | None, w: int, h: int) -> blend.Box:
    slot = ((tpl or {}).get("value") or {}).get("productSlot") if tpl else None
    if slot:
        return (int(slot["x"] * w), int(slot["y"] * h), int(slot["w"] * w), int(slot["h"] * h))
    return (int(0.2 * w), int(0.36 * h), int(0.6 * w), int(0.5 * h))


def prompt_for(
    mode: str,
    kind: kinds.Kind,
    recipe: str | None,
    closeness: str,
    twist: str,
    refs: int,
    redraw: bool,
    palette: list[str] | None = None,
    look: str = "studio",
) -> str:
    """The picture prompt. Reference 1..refs-1 are designs, the last reference is the product."""
    product_ref = f"image {refs}"
    if mode == "ai_same":
        bits = [
            (
                "Recreate image 1 as a new real photo. Keep its place, people, framing, background, colors and "
                "daylight as they are"
                if look == "natural"
                else "Recreate image 1 as a new, clean ad design. Keep its layout, background, surfaces, "
                "decorations, colors and lighting as they are"
            ),
            f"Replace the main product of image 1 with {kind.words} shown in {product_ref}, at the same place, size "
            "and angle (held the same way if it is held), lit by the same light as the scene, with matching shadows "
            "and reflections so it truly sits in it",
            "Remove every text, number, price, phone number, badge, sticker and logo from the design and leave "
            "those areas as clean background",
            "One single picture filling the whole frame, never a grid, collage or split panels",
            "Keep the product inside the lower two thirds and leave calm, empty space at the top for a headline "
            "added later",
        ]
        if recipe and look != "natural":
            bits.append(f"The design: {recipe}")
        bits.append(
            "Keep the photographic look of image 1: its real place, people, light and camera feel"
            if look == "natural"
            else PHOTO_DIRECTION
        )
    else:
        bits = [CLOSENESS_WORDS.get(closeness, CLOSENESS_WORDS["balanced"])]
        if recipe:
            bits.append(f"The reference design: {recipe}")
        bits += [
            f"This picture: {twist}",
            f"The hero is {kind.words} shown in {product_ref}: in the lower middle, about 55% of the picture's width, "
            "lit by the scene's light, with a natural contact shadow and reflections, its edges clean and believable",
            "Leave calm, empty space at the top for a headline added later",
            "One single picture filling the whole frame, never a grid, collage or split panels",
            LIFE_DIRECTION if look == "natural" else PHOTO_DIRECTION,
        ]
        if palette:
            bits.append("Brand color palette for the scene and props: " + ", ".join(palette[:3]))
    bits.append(kind.prompt_care if not redraw else kind.prompt_care + " Draw it photorealistically")
    return (". ".join(b.rstrip(". ") for b in bits) + f". {NO_TEXT_SUFFIX}")[:1800]


def _call(db, ctx, job: ImageJob) -> tuple[Image.Image | None, AiCall]:
    provider = get_image_provider()
    started = time.monotonic()
    try:
        res = provider.generate(job)
    except AppError as e:
        row = images._log_image_call(
            db, ctx.wid, ctx.user.id, "unknown", started, False, 0.0, e.code[:30], provider=provider.name
        )
        row.task, row.prompt_version = TASK, f"{TASK}/v1"
        db.commit()
        log.info("product ads ai: picture failed (%s)", e.code)
        return None, row
    row = images._log_image_call(
        db, ctx.wid, ctx.user.id, res.model, started, True, res.cost_usd, provider=provider.name, neurons=res.neurons
    )
    row.task, row.prompt_version = TASK, f"{TASK}/v1"
    db.commit()
    return Image.open(io.BytesIO(res.png)).convert("RGB"), row


def generate(db, ctx, product_id: str, body, lang: str = "ar") -> dict:
    product = prod.product_row(db, ctx.wid, product_id)
    kit = db.query(BrandKit).filter(BrandKit.workspace_id == ctx.wid).one_or_none()
    profile = kit.style_profile if kit else None
    photo = base._pick_photo(db, ctx.wid, product.id, body.photoId, profile)
    pixels, warnings = base._product_pixels(db, ctx.wid, photo)
    templates = base._templates(profile, body.templateIds, body.format)
    if body.mode == "ai_same" and not templates:
        raise AppError("style_template_not_found", 404)
    brand, logo = images._context(db, ctx.wid)
    logo = logo if body.logo else None
    palette = base._palette(brand, profile)
    roles = designs.roles_from(palette)
    kind = kinds.infer(brand.get("business_type"), product.category, product.name, photo.angle)
    t = base.text_for(body, product, brand, lang)
    cta = (body.text.ctaText or "").strip() or None if body.text.cta else None
    text = designs.DesignText(headline=t.headline, tagline=t.tagline, cta=cta, price=t.price)
    if body.text.price and product.price is None:
        warnings.append("price_omitted")
    layout = (((profile or {}).get("fields") or {}).get("layout") or {}).get("value") or {}
    logo_pos = layout.get("logo_position") if layout.get("logo_position") not in (None, "none", "center") else "top_end"
    product_ref = _product_ref(pixels)
    credits.check_caps(db, ctx.wid)

    gen_id = new_id("ign")
    seed0 = random.randrange(1, 100_000)  # noqa: S311
    rows, extra, made, spent = [], [], [], 0
    for i in range(body.count):
        tpl = templates[i % len(templates)] if templates else None
        fmt = body.format or ((tpl or {}).get("value") or {}).get("format")
        fmt = fmt if fmt in pa.FORMAT_SIZE else "4:5"
        w, h = pa.FORMAT_SIZE[fmt]
        design = _artwork(db, ctx.wid, tpl) if tpl else None
        if design is not None:  # an old post screenshot: only one design (no grid, bars or header) goes to the model
            design = design.crop(cutout.design_area(np.asarray(design)))
        refs = (
            [
                _png(
                    design.resize(
                        (min(511, design.width), min(511, int(design.height * min(511, design.width) / design.width)))
                    )
                )
            ]  # noqa: E501
            if design
            else []
        )
        refs.append(product_ref)
        recipe = ((tpl or {}).get("recipe") or {}).get("prompt")
        job = ImageJob(
            prompt=prompt_for(
                body.mode,
                kind,
                recipe,
                body.closeness,
                TWISTS[i % len(TWISTS)],
                len(refs),
                body.redrawProduct,
                palette,
                body.look,
            ),
            style="photo",
            width=w,
            height=h,
            seed=seed0 + 97 * i,
            colors={"primary": palette[0], "secondary": palette[1 % len(palette)], "accent": palette[2 % len(palette)]},
            refs=tuple(refs),
        )
        reserve_id = credits.reserve(db, ctx.wid, _price(), TASK)
        try:
            pic, call = _call(db, ctx, job)
            if pic is None:
                credits.refund(db, ctx.wid, reserve_id)
                warnings.append("picture_failed")
                continue
            pic = _cover(pic, w, h)
            requested = _requested(tpl if body.mode == "ai_same" else None, w, h)
            loc = blend.locate(pixels, pic, requested)
            quality: dict = {
                "located": loc.method,
                "locateConfidence": loc.confidence,
                "kind": kind.name,
                "mode": body.mode,
                "closeness": body.closeness if body.mode == "ai_scene" else None,
            }
            flags: list[str] = []
            if loc.method == "requested":
                flags.append("product_position_guessed")
            if body.redrawProduct:
                diff = blend.changed(pixels, pic, loc.box)
                quality["productChange"] = diff
                if diff > CHANGED_LIMIT:
                    flags.append("product_changed")
                out, box = pic, loc.box
            else:
                # Smart blend: when the model drew the real product faithfully (found by its own features and close
                # to the photo) its drawing is kept, since its light and shadows already belong to the scene;
                # otherwise the real cutout goes back in its place.
                # When the model drew it from another angle (found only by color, or not found) a flat paste would
                # look fake in its perspective: its drawing is kept and the owner is asked to check it.
                diff = blend.changed(pixels, pic, loc.box) if loc.method == "features" else None
                quality["productChange"] = diff
                if diff is None or diff <= FAITHFUL_LIMIT:
                    out, box = pic, loc.box
                    quality["productSource"] = "model"
                    if diff is None:
                        flags = [f for f in flags if f != "product_position_guessed"] + ["check_product"]
                else:
                    shadow = tuple(int(v * 0.35) for v in roles.deep)
                    out, box = blend.blend(pic, pixels, loc, shadow=shadow, recolor=kind.recolor)
                    quality["productSource"] = "real"
            if body.mode == "ai_scene" and design is not None:
                c = blend.closeness(out, _cover(design, w, h), ignore=box)
                quality["closenessCheck"] = c
                flag = blend.closeness_flag(c, body.closeness)
                if flag:
                    flags.append(flag)
            final, contrast = designs.overlay_text(out, roles, text, t.font, logo, logo_pos, avoid=box)
            quality["textContrast"] = contrast
            quality["flags"] = flags
            base_file = images._store(db, ctx.wid, ctx.user.id, _png(pic), "png", f"minta-ai-{i + 1}-base.png")
            final_file = images._store(db, ctx.wid, ctx.user.id, to_jpeg(final), "jpg", f"minta-ai-{i + 1}.jpg")
            made += [base_file.id, final_file.id]
            row = GeneratedImageRow(
                id=new_id("img"),
                workspace_id=ctx.wid,
                source="ai_product",
                request={
                    "prompt": product.name[:300],
                    "ratio": {"9:16": "story"}.get(fmt, "post"),
                    "format": fmt,
                    "style": body.mode,
                    "useBrand": True,
                    "productId": product.id,
                    "photoId": photo.id,
                    "templateId": tpl["id"] if tpl else None,
                    "quality": quality,
                    "variant": i + 1,
                    "logo": body.logo,
                    "redrawProduct": body.redrawProduct,
                },
                colors=job.colors,
                seed=job.seed,
                provider=call.provider,
                base_file_id=base_file.id,
                final_file_id=final_file.id,
                overlay={"text": text.headline or "", "position": "ai", "font": t.font},
                generation_id=gen_id,
                created_by=ctx.user.id,
                created_at=utcnow(),
            )
            db.add(row)
            db.commit()
            credits.commit(db, ctx.wid, reserve_id, call.id)
            spent += _price()
            rows.append(row)
            extra.append(
                {
                    "templateId": row.request["templateId"],
                    "quality": quality,
                    "format": fmt,
                    "fallback": False,
                    "approximateBackground": False,
                }
            )
        except BaseException:
            db.rollback()
            images._retire(db, ctx.wid, *made)
            db.commit()
            credits.refund(db, ctx.wid, reserve_id)
            raise
    if not rows:
        raise AppError("image_unavailable", 503, {"lastError": "all_pictures_failed"})
    variants = [{**images.out(r, brand), **e, "source": "ai_product"} for r, e in zip(rows, extra, strict=True)]
    return {
        "variants": variants,
        "credits": spent,
        "photoId": photo.id,
        "kind": kind.name,
        "warnings": sorted(set(warnings)),
    }
