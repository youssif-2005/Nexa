"""MINTA Assistant API (Phase 3d-2) and the real parts of the dashboard."""

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import assistant, overview

router = APIRouter(tags=["assistant"], dependencies=[Depends(csrf_guard)])


class SendIn(CamelModel):
    conversation_id: str | None = Field(default=None, max_length=32)
    # The real cap is ASSISTANT_MESSAGE_MAX_CHARS (checked in the service, with a clear error).
    text: str = Field(max_length=20_000)


def _limit(ctx: Ctx) -> None:
    # 0 credits, so every workspace gets a per-minute cap (the USD caps still apply in run_text).
    ratelimit.check(f"assistant:{ctx.wid}", get_settings().assistant_per_minute, 60)


@router.get("/assistant/conversations")
def conversations(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return assistant.list_conversations(db, ctx.wid)


@router.get("/assistant/conversations/{cid}")
def conversation(cid: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return assistant.get_conversation(db, ctx.wid, cid)


@router.post("/assistant/messages")
def send(body: SendIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    _limit(ctx)
    return assistant.send(db, ctx.wid, ctx.user.id, body.conversation_id, body.text)


@router.post("/assistant/conversations/{cid}/messages/{mid}/regenerate")
def regenerate(cid: str, mid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    _limit(ctx)
    return assistant.regenerate(db, ctx.wid, ctx.user.id, cid, mid)


@router.delete("/assistant/conversations/{cid}")
def remove(cid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return assistant.remove(db, ctx.wid, cid)


@router.post("/assistant/conversations/{cid}/restore")
def restore(cid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return assistant.restore(db, ctx.wid, cid)


@router.get("/dashboard/data")
def dashboard(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return assistant.dashboard_data(db, ctx.wid)


@router.get("/dashboard/overview")
def dashboard_overview(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return overview.summary(db, ctx.wid)
