"""Facebook Page connection API (decision META-FB). Tokens never come back: only the Page name and id."""

from fastapi import APIRouter, Depends
from fastapi.responses import RedirectResponse
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core.config import get_settings
from app.db.session import get_db
from app.facebook import service
from app.schemas import CamelModel

router = APIRouter(tags=["facebook"])
guarded = APIRouter(prefix="/integrations/facebook", tags=["facebook"], dependencies=[Depends(csrf_guard)])


class ConnectIn(CamelModel):
    consent: bool = False


class PageIn(CamelModel):
    page_id: str = Field(min_length=1, max_length=40)


@guarded.get("")
def get_status(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return service.out(db, ctx.wid)


@guarded.post("/connect")
def connect(body: ConnectIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.login_url(db, ctx.wid, ctx.user.id, body.consent)


@guarded.post("/page")
def choose_page(body: PageIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return service.choose_page(db, ctx.wid, body.page_id)


@guarded.delete("")
def disconnect(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    service.disconnect(db, ctx.wid)
    return {"ok": True}


@router.get("/integrations/facebook/callback", include_in_schema=False)
def callback(code: str | None = None, state: str | None = None, error: str | None = None,
             ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):  # fmt: skip
    """Meta sends the browser here after login. The signed state stops forged callbacks (no CSRF header here)."""
    outcome = service.finish_login(db, ctx.wid, ctx.user.id, code, state, error)
    return RedirectResponse(f"{get_settings().frontend_url.rstrip('/')}/app/integrations?facebook={outcome}", 303)


router.include_router(guarded)
