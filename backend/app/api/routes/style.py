"""Style learning from screenshots of the owner's previous posts (saved with the Brand Kit)."""

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import style
from app.services.style import Rect

router = APIRouter(prefix="/brand/style", tags=["style"], dependencies=[Depends(csrf_guard)])
AI_PER_MINUTE = 10  # OCR and analysis are free for the owner but cost USD


class CropsIn(CamelModel):
    artwork: Rect
    caption: Rect
    product: Rect | None = None  # optional: where the product sits inside the artwork


class ConfirmIn(CamelModel):
    caption: str = Field(default="", max_length=3000)
    keep_original: bool | None = None


class TemplateIn(CamelModel):
    edits: dict[str, object] | None = Field(default=None, max_length=8)  # parts of the template value
    confirm: bool = False
    unlock: bool = False
    pinned: bool | None = None  # a favorite: used first when generating


class UpdateIn(CamelModel):
    # group -> new value (owner edit: locks the group); see app.services.style.GROUPS
    edits: dict[str, object] = Field(default_factory=dict, max_length=6)
    confirm: list[str] = Field(default_factory=list, max_length=6)
    unlock: list[str] = Field(default_factory=list, max_length=6)


@router.get("")
def get(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return style.get(db, ctx.wid)


@router.post("/screenshots", status_code=201)
async def upload(file: UploadFile = File(...), keep_original: bool = Form(False), ctx: Ctx = Depends(editor),
                 db: Session = Depends(get_db)):  # fmt: skip
    return await style.upload(db, ctx, file, keep_original)


@router.get("/screenshots")
def list_shots(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return style.list_shots(db, ctx.wid)


@router.delete("/screenshots/{sid}")
def delete_shot(sid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    style.delete_shot(db, ctx.wid, sid)
    return {"ok": True}


@router.post("/screenshots/{sid}/crops")
def crops(sid: str, body: CropsIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return style.set_crops(db, ctx, sid, body.artwork, body.caption, body.product)


@router.post("/screenshots/{sid}/ocr")
def ocr(sid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"style-ai:{ctx.wid}", AI_PER_MINUTE, 60)
    return style.ocr(db, ctx, sid)


@router.put("/screenshots/{sid}/caption")
def confirm(sid: str, body: ConfirmIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return style.confirm(db, ctx, sid, body.caption, body.keep_original)


@router.post("/analyze")
def analyze(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"style-ai:{ctx.wid}", AI_PER_MINUTE, 60)
    return style.analyze(db, ctx)


@router.patch("")
def update(body: UpdateIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return style.update(db, ctx, body.edits, body.confirm, body.unlock)


@router.get("/versions")
def versions(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return style.versions(db, ctx.wid)


@router.post("/versions/{version}/restore")
def restore(version: int, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return style.restore(db, ctx, version)


@router.get("/defaults")
def defaults(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    """Content Studio and Image Studio settings learned from the owner's posts."""
    from app.services import style_defaults

    return style_defaults.defaults(db, ctx.wid)


@router.post("/sample")
def sample(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"style-ai:{ctx.wid}", AI_PER_MINUTE, 60)
    return style.sample(db, ctx)


@router.patch("/templates/{tid}")
def update_template(tid: str, body: TemplateIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return style.update_template(db, ctx, tid, body.edits, body.confirm, body.unlock, body.pinned)
