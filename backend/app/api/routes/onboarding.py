"""Onboarding: both identity paths and the final save.

Phase 1: logo colors come from the pixels (code); style and tone from the business type, and the
Path B proposal from config. Phase 2 adds the vision/text models behind the same endpoints.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core.brand_config import FONT_PAIRINGS, TYPE_DEFAULTS, TYPE_PALETTES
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
from app.services.colors import dominant_colors, tint
from app.services.files import storage_path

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
    found = dominant_colors(storage_path(f.storage_key), 3) if f.kind != "svg" else []
    fallback = TYPE_PALETTES[body.business_type][0]
    primary = found[0] if found else fallback["primary"]
    defaults = TYPE_DEFAULTS[body.business_type]
    return LogoAnalysisOut(
        colors=BrandColors(
            primary=primary, secondary=tint(primary), accent=found[1] if len(found) > 1 else fallback["accent"]
        ),
        style_tags=defaults["styleTags"],
        tone=defaults["tone"],
        low_confidence=not found,
    )


@router.post("/build-brand", response_model=BrandProposalOut)
def build_brand(body: BuildBrandIn, ctx: Ctx = Depends(editor)):
    defaults = TYPE_DEFAULTS[body.business_type]
    return BrandProposalOut(
        logos=["monogram", "wordmark", "badge"],
        palettes=[BrandColors(**p) for p in TYPE_PALETTES[body.business_type]],
        fonts=FONT_PAIRINGS,
        tone=body.tone or defaults["tone"],
        style_tags=defaults["styleTags"],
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
