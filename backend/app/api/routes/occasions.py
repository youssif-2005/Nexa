"""Smart Occasions and in-app notifications (Phase 4d)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import notify, occasions

router = APIRouter(tags=["occasions"], dependencies=[Depends(csrf_guard)])


class OccasionSettingsIn(CamelModel):
    lead_days: Literal[7, 10, 14]


class PrefIn(CamelModel):
    off: bool | None = None
    hidden: bool | None = None
    ignored: bool | None = None


class PieceIn(CamelModel):
    piece: Literal["offer", "greeting", "image"]


class ReadIn(CamelModel):
    ids: list[str] | None = Field(default=None, max_length=100)


@router.get("/occasions")
def list_occasions(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return occasions.views(db, ctx.wid)


@router.get("/occasions/settings")
def get_settings(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return occasions.settings_out(db, ctx.wid)


@router.put("/occasions/settings")
def save_settings(body: OccasionSettingsIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return occasions.save_settings(db, ctx.wid, {"leadDays": body.lead_days})


@router.put("/occasions/{key}/pref")
def set_pref(key: str, body: PrefIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return occasions.set_pref(db, ctx.wid, key, body.model_dump(exclude_unset=True))


@router.get("/occasions/{key}/campaign")
def campaign(key: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return occasions.get_campaign(db, ctx.wid, key)


@router.post("/occasions/{key}/prepare")
def prepare(key: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return occasions.prepare(db, ctx, key)


@router.post("/occasions/{key}/regenerate")
def regenerate(key: str, body: PieceIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return occasions.regenerate(db, ctx, key, body.piece)


@router.post("/occasions/{key}/approve", status_code=201)
def approve(key: str, body: dict, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return occasions.approve(db, ctx, key, body)


@router.get("/notifications")
def list_notifications(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return notify.list_for(db, ctx.wid)


@router.post("/notifications/read")
def mark_read(body: ReadIn, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    notify.mark_read(db, ctx.wid, body.ids)
    return {"ok": True}
