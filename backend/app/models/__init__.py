"""SQLAlchemy models. Phase 1 tables; later phases add theirs (see docs/DATA-MODEL.md)."""

from datetime import datetime

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UTCDateTime, WorkspaceScoped


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)  # stored lowercased
    password_hash: Mapped[str | None] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    locale: Mapped[str] = mapped_column(String(5), default="ar")
    email_verified_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Workspace(TimestampMixin, Base):
    __tablename__ = "workspaces"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    plan_id: Mapped[str] = mapped_column(String(16), default="free")
    timezone: Mapped[str] = mapped_column(String(64), default="Africa/Cairo")
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    automation_paused: Mapped[bool] = mapped_column(Boolean, default=False)  # kill switch (Phase 4)
    created_by: Mapped[str | None] = mapped_column(String(32), ForeignKey("users.id", ondelete="SET NULL"))


class Membership(WorkspaceScoped, TimestampMixin, Base):
    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("workspace_id", "user_id"),
        UniqueConstraint("workspace_id", "invited_email"),
    )
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    invited_email: Mapped[str | None] = mapped_column(String(254))
    role: Mapped[str] = mapped_column(String(10))  # owner | editor | viewer
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | invited


class AuthToken(Base):
    __tablename__ = "auth_tokens"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(32), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # refresh | password_reset | email_verify | telegram_link
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    workspace_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("workspaces.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)


class BrandKit(WorkspaceScoped, TimestampMixin, Base):
    __tablename__ = "brand_kits"
    __table_args__ = (UniqueConstraint("workspace_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)  # the CLAUDE.md Brand Kit shape, validated by schemas.BrandKitIn
    source: Mapped[str] = mapped_column(String(20), default="manual")  # uploaded_logo | ai_built | manual
    logo_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    version: Mapped[int] = mapped_column(Integer, default=1)


class BrandKitVersion(WorkspaceScoped, Base):
    __tablename__ = "brand_kit_versions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    data: Mapped[dict] = mapped_column(JSON)
    changed_by: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)


class BusinessProfile(WorkspaceScoped, TimestampMixin, Base):
    __tablename__ = "business_profiles"
    __table_args__ = (UniqueConstraint("workspace_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)


class OnboardingDraft(WorkspaceScoped, TimestampMixin, Base):
    __tablename__ = "onboarding_drafts"
    __table_args__ = (UniqueConstraint("workspace_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)


class File(WorkspaceScoped, TimestampMixin, Base):
    __tablename__ = "files"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    purpose: Mapped[str] = mapped_column(String(20))  # logo | brand_material | data | image_upload | generated_image
    original_name: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(10))  # xlsx | csv | docx | png | jpg | webp | svg
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(12))  # uploading | analyzing | ready | failed
    fail_reason: Mapped[str | None] = mapped_column(String(20))
    uploaded_by: Mapped[str | None] = mapped_column(String(32), ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class CreditAccount(WorkspaceScoped, TimestampMixin, Base):
    """Created at signup so Phase 2 can start charging without a migration of existing accounts."""

    __tablename__ = "credit_accounts"
    __table_args__ = (UniqueConstraint("workspace_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    monthly_allowance: Mapped[int] = mapped_column(Integer)
    balance: Mapped[int] = mapped_column(Integer)
    cycle_start: Mapped[datetime] = mapped_column(UTCDateTime)
    cycle_end: Mapped[datetime] = mapped_column(UTCDateTime)
    notes: Mapped[str | None] = mapped_column(Text)


__all__ = [
    "Base",
    "User",
    "Workspace",
    "Membership",
    "AuthToken",
    "BrandKit",
    "BrandKitVersion",
    "BusinessProfile",
    "OnboardingDraft",
    "File",
    "CreditAccount",
]
