from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core.errors import AppError
from app.db.scoped import scoped
from app.db.session import get_db
from app.models import BrandKitVersion
from app.schemas import BrandKitIn, BusinessProfileIn
from app.services.brand import get_brand_kit, get_business, save_brand_kit, save_business

router = APIRouter(tags=["brand"], dependencies=[Depends(csrf_guard)])


@router.get("/brand-kit")
def read_brand_kit(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    kit = get_brand_kit(db, ctx.wid)
    if kit is None:
        raise AppError("not_found", 404)
    return kit


@router.put("/brand-kit")
def write_brand_kit(body: BrandKitIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    data = save_brand_kit(db, ctx.wid, body, ctx.user.id)
    db.commit()
    return data


@router.get("/brand-kit/versions")
def brand_kit_versions(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    rows = db.scalars(scoped(BrandKitVersion, ctx.wid).order_by(BrandKitVersion.version.desc()).limit(50))
    return [{"version": r.version, "createdAt": r.created_at, "changedBy": r.changed_by} for r in rows]


@router.get("/business-profile")
def read_business(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    data = get_business(db, ctx.wid)
    if data is None:
        raise AppError("not_found", 404)
    return data


@router.put("/business-profile")
def write_business(body: BusinessProfileIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    data = save_business(db, ctx.wid, body)
    db.commit()
    return data
