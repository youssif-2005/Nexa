"""Brand Kit and Business Profile storage. Every tool reads the Brand Kit through get_brand_kit()."""

import re

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.db.scoped import get_scoped, one_scoped
from app.models import BrandKit, BrandKitVersion, BusinessProfile, File
from app.schemas import BrandKitIn, BusinessProfileIn


def get_brand_kit(db: Session, workspace_id: str) -> dict | None:
    row = one_scoped(db, BrandKit, workspace_id)
    return row.data if row else None


def _logo_file_id(db: Session, workspace_id: str, logo_url: str) -> str | None:
    m = re.fullmatch(r"/api/v1/files/([\w-]+)/content", logo_url)
    if not m:
        return None
    f = get_scoped(db, File, workspace_id, m.group(1))  # must be this workspace's file
    if f.purpose not in ("logo", "brand_material", "image_upload"):
        raise AppError("validation", 422, {"fields": {"logo_url": "not_an_image"}})
    return f.id


def save_brand_kit(db: Session, workspace_id: str, kit: BrandKitIn, user_id: str, source: str | None = None) -> dict:
    data = kit.model_dump()
    logo_id = _logo_file_id(db, workspace_id, kit.logo_url)
    row = one_scoped(db, BrandKit, workspace_id)
    if row is None:
        row = BrandKit(
            id=new_id("bk"),
            workspace_id=workspace_id,
            data=data,
            version=1,
            source=source or "manual",
            logo_file_id=logo_id,
        )
        db.add(row)
    else:
        if row.data == data:
            return data
        row.data, row.version, row.logo_file_id = data, row.version + 1, logo_id
        if source:
            row.source = source
    db.add(
        BrandKitVersion(
            id=new_id("bkv"),
            workspace_id=workspace_id,
            version=row.version,
            data=data,
            style_profile=row.style_profile,
            changed_by=user_id,
            created_at=utcnow(),
        )
    )
    return data


def get_business(db: Session, workspace_id: str) -> dict | None:
    row = one_scoped(db, BusinessProfile, workspace_id)
    return row.data if row else None


def save_business(db: Session, workspace_id: str, profile: BusinessProfileIn) -> dict:
    data = profile.model_dump(by_alias=True, exclude_none=True)
    row = one_scoped(db, BusinessProfile, workspace_id)
    if row is None:
        db.add(BusinessProfile(id=new_id("bp"), workspace_id=workspace_id, data=data))
    else:
        row.data = data
    return data
