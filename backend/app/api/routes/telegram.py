"""Telegram connection API (Phase 4b). The bot token goes in once and only its mask ever comes back."""

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.db.session import get_db
from app.schemas import CamelModel
from app.telegram import service

router = APIRouter(tags=["telegram"])
guarded = APIRouter(prefix="/integrations/telegram", tags=["telegram"], dependencies=[Depends(csrf_guard)])


class ConnectIn(CamelModel):
    token: str = Field(min_length=1, max_length=120)
    consent: bool = False


class ChannelIn(CamelModel):
    channel: str = Field(min_length=1, max_length=128)


@guarded.get("")
def get_status(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return service.out(service.get_conn(db, ctx.wid))


@guarded.post("")
def connect(body: ConnectIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.connect(db, ctx.wid, ctx.user.id, body.token, body.consent)


@guarded.delete("")
def disconnect(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    service.disconnect(db, ctx.wid)
    return {"ok": True}


@guarded.post("/channel")
def set_channel(body: ChannelIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.set_channel(db, ctx.wid, body.channel)


@guarded.post("/link-code")
def link_code(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.link_code(db, ctx.wid)


@guarded.post("/test")
def test(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.test(db, ctx.wid)


@router.post("/telegram/webhook/{conn_id}", include_in_schema=False)
async def webhook(conn_id: str, request: Request, db: Session = Depends(get_db)):
    """Production updates. Telegram sends the secret we gave setWebhook; anything else is a 404."""
    update = await request.json()
    if not isinstance(update, dict):
        return {"ok": True}
    service.webhook(db, conn_id, request.headers.get("x-telegram-bot-api-secret-token"), update)
    return {"ok": True}


router.include_router(guarded)
