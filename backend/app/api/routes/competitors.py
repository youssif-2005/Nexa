"""Competitors API (Phase 3d-1): pasted text only, no scraping."""

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import competitors

router = APIRouter(prefix="/competitors", tags=["competitors"], dependencies=[Depends(csrf_guard)])
READS_PER_MINUTE = 10  # reading pasted text costs no credits, so it is rate-limited


class CompetitorIn(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    link: str | None = Field(default=None, max_length=300)
    # The real cap is COMPETITOR_PASTE_MAX_CHARS (checked in the service, with a clear error).
    pasted_text: str | None = Field(default=None, max_length=50_000)


class PasteIn(CamelModel):
    pasted_text: str = Field(default="", max_length=50_000)


@router.get("")
def list_all(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return competitors.list_competitors(db, ctx.wid)


@router.post("", status_code=201)
def add(body: CompetitorIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    if body.pasted_text:
        ratelimit.check(f"free-ai:{ctx.wid}", READS_PER_MINUTE, 60)
    return competitors.add(db, ctx.wid, ctx.user.id, body.name, body.link, body.pasted_text)


@router.patch("/{cid}")
def update(cid: str, body: PasteIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"free-ai:{ctx.wid}", READS_PER_MINUTE, 60)
    return competitors.update_text(db, ctx.wid, ctx.user.id, cid, body.pasted_text)


@router.delete("/{cid}")
def remove(cid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    competitors.remove(db, ctx.wid, cid)
    return {"ok": True}


@router.post("/{cid}/restore")
def restore(cid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return competitors.restore(db, ctx.wid, cid)


@router.get("/analysis")
def analysis(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return competitors.get_analysis(db, ctx.wid)


@router.post("/analysis")
def analyze(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return competitors.analyze(db, ctx.wid, ctx.user.id)
