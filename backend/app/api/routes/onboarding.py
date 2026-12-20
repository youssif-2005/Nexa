"""Onboarding: both identity paths and the final save.

Logo colors always come from the pixels (code). Since Phase 2 a model adds style and tone (Path A)
and builds the palettes (Path B). If the AI layer is unavailable, the config defaults are used, so
onboarding never blocks on a model. Both tasks cost 0 credits.
"""

import io
import logging

from fastapi import APIRouter, Depends
from PIL import Image
from sqlalchemy.orm import Session

from app.ai.providers import ImageInput
from app.ai.service import run_text
from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core.brand_config import FONT_PAIRINGS, TYPE_DEFAULTS, TYPE_PALETTES
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.db.scoped import get_scoped, one_scoped
from app.db.session import get_db
from app.models import File, OnboardingDraft
from app.schemas import (
    AnalyzeLogoIn,
    BrandColors,
    BrandProposalOut,
    BuildBrandIn,
    LogoAnalysisOut,
    OnboardingCompleteIn,
)
from app.services.brand import save_brand_kit, save_business
from app.services.colors import dominant_colors, palette_ok, tint
from app.services.files import storage_path

log = logging.getLogger("nexa.onboarding")
AI_FALLBACK_CODES = {"ai_unavailable", "ai_refused", "spend_cap"}
LOW_CONFIDENCE = 0.5

router = APIRouter(prefix="/onboarding", tags=["onboarding"], dependencies=[Depends(csrf_guard)])

MAX_DRAFT_KEYS = 40


@router.get("/draft")
def read_draft(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    row = one_scoped(db, OnboardingDraft, ctx.wid)
    return row.data if row else {}


@router.put("/draft")
def write_draft(body: dict, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    body = dict(list(body.items())[:MAX_DRAFT_KEYS])
    row = one_scoped(db, OnboardingDraft, ctx.wid)
    if row is None:
        db.add(OnboardingDraft(id=new_id("obd"), workspace_id=ctx.wid, data=body))
    else:
        row.data = body
    db.commit()
    return body


@router.post("/analyze-logo", response_model=LogoAnalysisOut)
def analyze_logo(body: AnalyzeLogoIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    f = get_scoped(db, File, ctx.wid, body.logo_file_id)
    path = storage_path(f.storage_key)
    found = dominant_colors(path, 3) if f.kind != "svg" else []
    fallback = TYPE_PALETTES[body.business_type][0]
    primary = found[0] if found else fallback["primary"]
    defaults = TYPE_DEFAULTS[body.business_type]
    style_tags, tone, low = defaults["styleTags"], defaults["tone"], not found
    if f.kind != "svg":
        try:
            ai = run_text(
                db,
                task="brand_kit_extract",
                workspace_id=ctx.wid,
                user_id=ctx.user.id,
                inputs={"business_type": body.business_type, "colors": found},
                images=[_thumbnail(path)],
            ).data
            style_tags, tone = list(ai.style_tags), ai.tone
            low = low or ai.confidence < LOW_CONFIDENCE
        except AppError as e:
            if e.code not in AI_FALLBACK_CODES:
                raise
            log.info("analyze-logo: AI unavailable (%s), using defaults", e.code)
    return LogoAnalysisOut(
        colors=BrandColors(
            primary=primary, secondary=tint(primary), accent=found[1] if len(found) > 1 else fallback["accent"]
        ),
        style_tags=style_tags,
        tone=tone,
        low_confidence=low,
    )


def _thumbnail(path) -> ImageInput:
    """A small PNG of the logo for the vision model (fewer tokens, no EXIF/metadata)."""
    with Image.open(path) as im:
        im = im.convert("RGBA")
        im.thumbnail((512, 512))
        buf = io.BytesIO()
        im.save(buf, "PNG")
    return ImageInput(data=buf.getvalue(), media_type="image/png")


@router.post("/build-brand", response_model=BrandProposalOut)
def build_brand(body: BuildBrandIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    defaults = TYPE_DEFAULTS[body.business_type]
    proposal = BrandProposalOut(
        logos=["monogram", "wordmark", "badge"],
        palettes=[BrandColors(**p) for p in TYPE_PALETTES[body.business_type]],
        fonts=FONT_PAIRINGS,
        tone=body.tone or defaults["tone"],
        style_tags=defaults["styleTags"],
    )
    try:
        ai = run_text(
            db,
            task="brand_kit_build",
            workspace_id=ctx.wid,
            user_id=ctx.user.id,
            inputs={
                "business_type": body.business_type,
                "description": body.description,
                "words": body.words or [],
                "likes": body.likes,
                "tone": body.tone,
                "language": body.language or "egyptian",
                "font_pairings": FONT_PAIRINGS,
            },
        ).data
    except AppError as e:
        if e.code not in AI_FALLBACK_CODES:
            raise
        log.info("build-brand: AI unavailable (%s), using config defaults", e.code)
        return proposal
    # The chosen pairing first; the user can still pick any allowed one.
    fonts = sorted(FONT_PAIRINGS, key=lambda f: f["id"] != ai.font_pairing_id)
    # Keep only palettes that pass AA contrast; top up from config so there are always 3.
    palettes = [BrandColors(**p.model_dump()) for p in ai.palettes if palette_ok(p.primary, p.secondary)]
    for p in proposal.palettes:
        if len(palettes) >= 3:
            break
        if p not in palettes:
            palettes.append(p)
    return BrandProposalOut(
        logos=proposal.logos,
        palettes=palettes,
        fonts=fonts,
        tone=body.tone or ai.tone,
        style_tags=list(ai.style_tags),
    )


@router.post("/complete")
def complete(body: OnboardingCompleteIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    source = "uploaded_logo" if body.brand.logo_url.startswith("/api/") else "ai_built"
    save_brand_kit(db, ctx.wid, body.brand, ctx.user.id, source=source)
    save_business(db, ctx.wid, body.business)
    ctx.workspace.name = body.brand.brand_name
    if ctx.workspace.onboarding_completed_at is None:
        ctx.workspace.onboarding_completed_at = utcnow()
    db.add(ctx.workspace)
    db.commit()
    return {"ok": True}
