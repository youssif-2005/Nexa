"""Content Studio API (Phase 3a)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import content

router = APIRouter(prefix="/content", tags=["content"], dependencies=[Depends(csrf_guard)])

FREE_CALLS_PER_MINUTE = 20  # hashtag suggestions and ideas cost no credits, so they are rate-limited


class BriefIn(CamelModel):
    kind: Literal["post", "ad", "reel", "hashtags"]
    topic: str = Field(min_length=1, max_length=120)
    platform: Literal["instagram", "facebook", "telegram"]
    goal: Literal["sales", "followers", "messages", "awareness"]
    tone: Literal["friendly", "formal", "youthful", "premium"]
    language: Literal["egyptian", "msa", "english"]


class VariantIn(CamelModel):
    id: str | None = Field(default=None, max_length=64)
    kind: Literal["post", "ad", "reel", "hashtags"]
    text: str = Field(default="", max_length=5000)
    headline: str | None = Field(default=None, max_length=300)
    cta: str | None = Field(default=None, max_length=80)
    hook: str | None = Field(default=None, max_length=1000)
    scenes: list[str] | None = Field(default=None, max_length=10)
    duration_sec: int | None = Field(default=None, ge=1, le=600)
    hashtags: list[str] = Field(default_factory=list, max_length=30)


class VariantPatch(CamelModel):
    text: str | None = Field(default=None, max_length=5000)
    headline: str | None = Field(default=None, max_length=300)
    cta: str | None = Field(default=None, max_length=80)
    hook: str | None = Field(default=None, max_length=1000)
    scenes: list[str] | None = Field(default=None, max_length=10)
    duration_sec: int | None = Field(default=None, ge=1, le=600)
    hashtags: list[str] | None = Field(default=None, max_length=30)


class SaveIn(CamelModel):
    variant: VariantIn
    brief: BriefIn


class RegenerateIn(CamelModel):
    variant_id: str = Field(max_length=64)


class SuggestIn(CamelModel):
    text: str = Field(min_length=1, max_length=3000)


def _dump(m: CamelModel) -> dict:
    return m.model_dump(by_alias=True, exclude_none=True)


@router.post("/generate")
def generate(body: BriefIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    brief = _dump(body)
    brief["topic"] = brief["topic"].strip()
    return content.generate(db, ctx, brief)


@router.post("/regenerate")
def regenerate(body: RegenerateIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return content.regenerate(db, ctx, body.variant_id)


@router.get("/saved")
def list_saved(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return content.list_saved(db, ctx.wid)


@router.post("/saved", status_code=201)
def save(body: SaveIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return content.save(db, ctx, _dump(body.variant), _dump(body.brief))


@router.patch("/saved/{item_id}")
def update(item_id: str, body: VariantPatch, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return content.update(db, ctx.wid, item_id, _dump(body))


@router.delete("/saved/{item_id}")
def remove(item_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    content.remove(db, ctx.wid, item_id)
    return {"ok": True}


@router.post("/saved/{item_id}/restore")
def restore(item_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return content.restore(db, ctx.wid, item_id)


@router.post("/hashtags/suggest")
def suggest(body: SuggestIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"free-ai:{ctx.wid}", FREE_CALLS_PER_MINUTE, 60)
    return content.suggest_hashtags(db, ctx, body.text)


@router.get("/ideas")
def ideas(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    ratelimit.check(f"free-ai:{ctx.wid}", FREE_CALLS_PER_MINUTE, 60)
    return content.ideas(db, ctx)
