"""Image Studio API (Phase 3b)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import images

router = APIRouter(prefix="/images", tags=["images"], dependencies=[Depends(csrf_guard)])


class ImageRequestIn(CamelModel):
    prompt: str = Field(min_length=1, max_length=300)
    ratio: Literal["post", "story", "cover"]
    style: Literal["minimal", "bold", "photo", "illustration", "festive"]
    use_brand: bool = True
    logo: bool = False  # the logo only when the owner turns it on (same rule as the product ads)
    overlay_text: str | None = Field(default=None, max_length=80)


class OverlayIn(CamelModel):
    text: str = Field(default="", max_length=80)
    position: Literal["top", "center", "bottom"] = "top"


@router.post("/generate")
def generate(body: ImageRequestIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    req = {
        "prompt": body.prompt.strip(),
        "ratio": body.ratio,
        "style": body.style,
        "useBrand": body.use_brand,
        "logo": body.logo,
    }
    return images.generate(db, ctx, req, body.overlay_text)


@router.get("")
def list_images(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return images.list_images(db, ctx.wid)


@router.get("/ideas")
def ideas(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return images.ideas(db, ctx.wid)


@router.post("/{image_id}/regenerate")
def regenerate(image_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return images.regenerate(db, ctx, image_id)


@router.patch("/{image_id}/overlay")
def edit_overlay(image_id: str, body: OverlayIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return images.edit_overlay(db, ctx, image_id, body.text, body.position)


@router.delete("/{image_id}")
def remove(image_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    images.remove(db, ctx.wid, image_id)
    return {"ok": True}


@router.post("/{image_id}/restore")
def restore(image_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return images.restore(db, ctx.wid, image_id)
