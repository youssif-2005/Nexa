"""Customer chatbot settings, the test chat, the inbox and "notify me" (Phase 4e)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import chatbot

router = APIRouter(tags=["chatbot"], dependencies=[Depends(csrf_guard)])
TESTS_PER_MINUTE = 10  # the test chat is free for the owner but costs USD
REPLIES_PER_MINUTE = 20

Tone = Literal["friendly", "formal", "youthful", "premium"]


class FaqIn(CamelModel):
    id: str = Field(min_length=1, max_length=40)
    q: str = Field(max_length=300)
    a: str = Field(max_length=1000)


class ChatbotIn(CamelModel):
    enabled: bool
    hours: str = Field(default="", max_length=500)
    location: str = Field(default="", max_length=500)
    menu: str = Field(default="", max_length=4000)
    faqs: list[FaqIn] = Field(default_factory=list, max_length=20)
    tone: Tone = "friendly"
    fallback: Literal["handover", "collect"] = "handover"
    handover_message: str = Field(default="", max_length=300)


class TestIn(CamelModel):
    question: str = Field(min_length=1, max_length=1000)
    settings: ChatbotIn


class ReplyIn(CamelModel):
    text: str = Field(min_length=1, max_length=2000)


class StatusIn(CamelModel):
    status: Literal["bot", "needsYou", "done"]


class NotifyIn(CamelModel):
    channel: str = Field(min_length=1, max_length=24)


@router.get("/chatbot")
def get_settings(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return chatbot.settings_out(db, ctx.wid)


@router.put("/chatbot")
def save(body: ChatbotIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return chatbot.save(db, ctx.wid, body.model_dump())


@router.post("/chatbot/import")
def import_info(lang: Literal["ar", "en"] = "ar", ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return chatbot.import_info(db, ctx.wid, lang)


@router.post("/chatbot/test")
def test(body: TestIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"chatbot-test:{ctx.wid}", TESTS_PER_MINUTE, 60)
    return chatbot.test(db, ctx.wid, ctx.user.id, body.question, body.settings.model_dump())


@router.get("/inbox")
def inbox(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return chatbot.inbox(db, ctx.wid)


@router.get("/inbox/{cid}")
def open_conv(cid: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return chatbot.open_conv(db, ctx.wid, cid)


@router.post("/inbox/{cid}/reply")
def reply(cid: str, body: ReplyIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"inbox-reply:{ctx.wid}", REPLIES_PER_MINUTE, 60)
    return chatbot.owner_reply(db, ctx.wid, cid, body.text.strip())


@router.post("/inbox/{cid}/status")
def status(cid: str, body: StatusIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return chatbot.set_status(db, ctx.wid, cid, body.status)


@router.get("/integrations/notify-me")
def notify_list(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return chatbot.notify_list(db, ctx.wid)


@router.post("/integrations/notify-me")
def notify_me(body: NotifyIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    chatbot.notify_me(db, ctx.wid, ctx.user.id, body.channel)
    return {"ok": True}
