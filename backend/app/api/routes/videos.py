"""Reel videos API: turn a saved reel idea into a short clip."""

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import videos

router = APIRouter(prefix="/videos", tags=["videos"], dependencies=[Depends(csrf_guard)])


class VideoIn(CamelModel):
    content_id: str = Field(max_length=32)
    seconds: int
    product_id: str | None = Field(default=None, max_length=32)


@router.get("")
def list_videos(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return videos.list_videos(db, ctx.wid)


@router.get("/options")
def options(_: Ctx = Depends(current_ctx)):
    return videos.options()


@router.post("", status_code=202)
def start(body: VideoIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return videos.start(db, ctx, body.content_id, body.seconds, body.product_id)
