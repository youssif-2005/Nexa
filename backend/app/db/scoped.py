"""Tenant-scoped reads. Routes never query a WorkspaceScoped model without these helpers."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.base import WorkspaceScoped


def scoped[T: WorkspaceScoped](model: type[T], workspace_id: str):
    """select(model) already filtered by workspace."""
    return select(model).where(model.workspace_id == workspace_id)


def get_scoped[T: WorkspaceScoped](db: Session, model: type[T], workspace_id: str, obj_id: str) -> T:
    """One row of this workspace, or not_found (also for another workspace's id, so ids cannot be probed)."""
    row = db.scalar(scoped(model, workspace_id).where(model.id == obj_id))  # type: ignore[attr-defined]
    if row is None:
        raise AppError("not_found", 404)
    return row


def one_scoped[T: WorkspaceScoped](db: Session, model: type[T], workspace_id: str) -> T | None:
    """The single row of a one-per-workspace table (Brand Kit, Business Profile, ...)."""
    return db.scalar(scoped(model, workspace_id))
