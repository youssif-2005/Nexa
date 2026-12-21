"""Posts and automation settings API (Phase 4a)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.automation import clock
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import posts

router = APIRouter(tags=["posts"], dependencies=[Depends(csrf_guard)])
Platform = Literal["telegram", "facebook", "instagram", "whatsapp"]


class PostIn(CamelModel):
    caption: str = Field(min_length=1, max_length=4096)
    image_url: str | None = Field(default=None, max_length=300)
    platform: Platform = "telegram"
    scheduled_at: str = Field(max_length=40)
    draft: bool = False
    source: Literal["manual", "occasion", "assistant"] = "manual"
    sensitive: bool = False
    occasion_id: str | None = Field(default=None, max_length=64)


class PostPatch(CamelModel):
    caption: str | None = Field(default=None, max_length=4096)
    image_url: str | None = Field(default=None, max_length=300)
    platform: Platform | None = None
    scheduled_at: str | None = Field(default=None, max_length=40)
    status: Literal["draft", "pending", "scheduled"] | None = None


class IdsIn(CamelModel):
    ids: list[str] = Field(max_length=100)


class MoveIn(CamelModel):
    direction: Literal[-1, 1]


class SettingsIn(CamelModel):
    mode: Literal["manual", "approval", "auto"] | None = None
    paused: bool | None = None
    configured: bool | None = None
    posts_per_week: int | None = Field(default=None, ge=1, le=14)
    days: list[int] | None = Field(default=None, max_length=7)
    times: list[str] | None = Field(default=None, max_length=7)
    platforms: list[str] | None = Field(default=None, max_length=4)
    auto_confirmed: bool | None = None  # the owner ticked the explicit confirmation for fully automatic mode
    active_from: str | None = Field(default=None, max_length=5)
    active_to: str | None = Field(default=None, max_length=5)


def _body(m: CamelModel) -> dict:
    """Only the fields the client sent, with the API's camelCase names."""
    return m.model_dump(by_alias=True, exclude_unset=True)


@router.get("/posts")
def list_all(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return posts.list_posts(db, ctx.wid)


@router.post("/posts", status_code=201)
def create(body: PostIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.create(db, ctx.wid, ctx.user.id, body.model_dump(by_alias=True))


@router.patch("/posts/{pid}")
def update(pid: str, body: PostPatch, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.update(db, ctx.wid, ctx.user.id, pid, _body(body))


@router.post("/posts/approve")
def approve_many(body: IdsIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.approve_many(db, ctx.wid, ctx.user.id, body.ids)


@router.post("/posts/{pid}/approve")
def approve(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.approve(db, ctx.wid, ctx.user.id, pid)


@router.post("/posts/{pid}/reject")
def reject(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.reject(db, ctx.wid, ctx.user.id, pid)


@router.post("/posts/{pid}/restore")
def restore(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.restore(db, ctx.wid, ctx.user.id, pid)


@router.post("/posts/{pid}/reschedule")
def reschedule(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.reschedule(db, ctx.wid, ctx.user.id, pid)


@router.post("/posts/{pid}/retry")
def retry(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.retry(db, ctx.wid, ctx.user.id, pid)


@router.post("/posts/{pid}/move")
def move(pid: str, body: MoveIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.move_in_queue(db, ctx.wid, ctx.user.id, pid, body.direction)


@router.get("/posts/{pid}/events")
def events(pid: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return posts.events(db, ctx.wid, pid)


@router.get("/automation")
def get_settings(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return posts.settings_out(db, ctx.wid)


@router.put("/automation")
def save_settings(body: SettingsIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return posts.save_settings(db, ctx.wid, _body(body))


@router.post("/automation/plan", status_code=201)
def generate_plan(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    """The owner's "Generate plan" button: next week's plan now (same rules and dedupe as the weekly job)."""
    from app.services import autopilot

    local = clock.now().astimezone(autopilot.tz_of(ctx.workspace)).date()
    made = autopilot.plan_week(db, ctx.wid, autopilot.next_week(local), trigger="owner", user_id=ctx.user.id)
    return [posts.out(p) for p in made]
