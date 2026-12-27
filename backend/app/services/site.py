"""Site-wide switches and workspace suspension, set by site admins and checked by the rest of the app."""

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import SiteSetting, Workspace

# key -> value when no admin has changed it
DEFAULTS = {"ai_enabled": True, "signups_open": True, "publishing_enabled": True}


def enabled(db: Session, key: str) -> bool:
    row = db.get(SiteSetting, key)
    return DEFAULTS[key] if row is None else bool(row.value)


def all_settings(db: Session) -> dict[str, bool]:
    return {k: enabled(db, k) for k in DEFAULTS}


def set_enabled(db: Session, key: str, value: bool) -> None:
    """Not committed."""
    row = db.get(SiteSetting, key)
    if row is None:
        db.add(SiteSetting(key=key, value=value))
    else:
        row.value = value


def require_active(ws: Workspace) -> None:
    if ws.suspended_at is not None:
        raise AppError("workspace_suspended", 403)


def check_ai(db: Session, workspace_id: str) -> None:
    """Before any AI spending: the site switch is on and the workspace is not suspended."""
    if not enabled(db, "ai_enabled"):
        raise AppError("ai_unavailable", 503, {"reason": "disabled"})
    ws = db.get(Workspace, workspace_id)
    if ws is not None:
        require_active(ws)
