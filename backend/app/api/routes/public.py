from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.brand_config import BUSINESS_TYPES, FONT_PAIRINGS, STYLE_TAG_IDS, TYPE_PALETTES
from app.core.errors import AppError
from app.core.plans import PLAN_FEATURE_ROWS, PLANS
from app.db.session import get_db

router = APIRouter(tags=["public"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"ok": True, "db": True}


@router.get("/plans")
def plans():
    return PLANS


@router.get("/plans/features")
def plan_features():
    return PLAN_FEATURE_ROWS


@router.get("/config/brand-options")
def brand_options():
    return {"styleTags": STYLE_TAG_IDS, "fonts": FONT_PAIRINGS}


@router.get("/config/palettes")
def palettes(type: str):  # noqa: A002 - matches the query string the frontend sends
    if type not in BUSINESS_TYPES:
        raise AppError("validation", 422, {"fields": {"type": "invalid"}})
    return TYPE_PALETTES[type]
