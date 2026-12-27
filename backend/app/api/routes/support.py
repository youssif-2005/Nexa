"""The business side of "contact us": the chat with MINTA's bot and team."""

from fastapi import APIRouter, Depends, Request
from pydantic import Field, field_validator
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import support

router = APIRouter(prefix="/support", tags=["support"], dependencies=[Depends(csrf_guard)])
MESSAGES_PER_MINUTE = 10


class SupportTextIn(CamelModel):
    text: str = Field(max_length=support.MAX_CHARS)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("empty")
        return v.strip()


@router.get("")
def read_chat(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return support.read(db, ctx.wid)


@router.post("/messages")
def send_message(body: SupportTextIn, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    ratelimit.check(f"support:{ctx.wid}", MESSAGES_PER_MINUTE, 60)
    return support.send(db, ctx.workspace, ctx.user, body.text)


@router.post("/person")
def ask_person(request: Request, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    english = request.headers.get("accept-language", "").lower().startswith("en")
    return support.ask_person(db, ctx.wid, "en" if english else "ar")


@router.post("/bot")
def back_to_bot(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return support.resume(db, ctx.wid)
