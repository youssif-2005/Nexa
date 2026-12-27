"""SQLAlchemy models. Phase 1 to 3 tables; later phases add theirs (see docs/DATA-MODEL.md)."""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UTCDateTime, WorkspaceScoped, _now

USD = Numeric(12, 6, asdecimal=False)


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
    # Set by a site admin: the workspace cannot be opened and nothing runs for it (app/services/site.py).
    suspended_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    suspend_reason: Mapped[str | None] = mapped_column(String(300))  # internal note, never sent to the owner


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
    # The Style Profile learned from previous posts (app/services/style.py): saved with the Brand Kit.
    style_profile: Mapped[dict | None] = mapped_column(JSON)


class BrandKitVersion(WorkspaceScoped, Base):
    __tablename__ = "brand_kit_versions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    data: Mapped[dict] = mapped_column(JSON)
    style_profile: Mapped[dict | None] = mapped_column(JSON)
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
    # Phase 2: monthly USD guard on real model spend (reset with the credit cycle).
    usd_cap_month: Mapped[float] = mapped_column(USD, default=0)
    usd_spent_month: Mapped[float] = mapped_column(USD, default=0)


class CreditLedger(WorkspaceScoped, Base):
    """Every credit movement. A generation first writes a `reserve` row; it becomes `generation`
    on success, or a `refund` row is added on failure."""

    __tablename__ = "credit_ledger"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    delta: Mapped[int] = mapped_column(Integer)  # negative = spend
    reason: Mapped[str] = mapped_column(String(20))  # reserve|generation|refund|monthly_reset|plan_change|admin
    task: Mapped[str | None] = mapped_column(String(40))
    ai_call_id: Mapped[str | None] = mapped_column(String(32))
    reserve_id: Mapped[str | None] = mapped_column(String(32))  # a refund points at its reserve row
    balance_after: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class AiCall(WorkspaceScoped, Base):
    """One row per model attempt, failed ones included. No prompts or outputs are stored here."""

    __tablename__ = "ai_calls"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(32))
    task: Mapped[str] = mapped_column(String(40))
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(80))
    prompt_version: Mapped[str] = mapped_column(String(60))
    attempt: Mapped[int] = mapped_column(Integer)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[float] = mapped_column(USD, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    ok: Mapped[bool] = mapped_column(Boolean)
    error_code: Mapped[str | None] = mapped_column(String(30))
    request_id: Mapped[str | None] = mapped_column(String(80))
    neurons: Mapped[float | None] = mapped_column(Float)  # Cloudflare Workers AI usage, when reported
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class AiCache(WorkspaceScoped, Base):
    """Short-lived AI results that are free to make but worth reusing (e.g. today's topic ideas)."""

    __tablename__ = "ai_cache"
    __table_args__ = (UniqueConstraint("workspace_id", "key"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    key: Mapped[str] = mapped_column(String(80))
    data: Mapped[dict | list] = mapped_column(JSON)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)


class ContentGeneration(WorkspaceScoped, Base):
    """One Content Studio run (3 variants). Regenerating a single card is free up to a limit."""

    __tablename__ = "content_generations"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    created_by: Mapped[str | None] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(12))  # post | ad | reel | hashtags
    brief: Mapped[dict] = mapped_column(JSON)
    variants: Mapped[list] = mapped_column(JSON)  # the variants currently on screen
    regenerations: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class ContentItem(WorkspaceScoped, TimestampMixin, Base):
    """A saved result in the content library (matches the frontend's SavedContent)."""

    __tablename__ = "content_items"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    kind: Mapped[str] = mapped_column(String(12))
    text: Mapped[str] = mapped_column(Text, default="")
    headline: Mapped[str | None] = mapped_column(String(300))
    cta: Mapped[str | None] = mapped_column(String(80))
    hook: Mapped[str | None] = mapped_column(Text)
    scenes: Mapped[list | None] = mapped_column(JSON)
    duration_sec: Mapped[int | None] = mapped_column(Integer)
    hashtags: Mapped[list] = mapped_column(JSON, default=list)
    brief: Mapped[dict] = mapped_column(JSON)
    generation_id: Mapped[str | None] = mapped_column(String(32))
    created_by: Mapped[str | None] = mapped_column(String(32))
    saved_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class GeneratedImageRow(WorkspaceScoped, Base):
    """An Image Studio image: the provider's base picture (no text) and the final one with the overlay."""

    __tablename__ = "images"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    source: Mapped[str] = mapped_column(String(12), default="generated")  # generated | upload | occasion
    request: Mapped[dict | None] = mapped_column(JSON)  # prompt, ratio, style, useBrand
    colors: Mapped[dict] = mapped_column(JSON)
    seed: Mapped[int] = mapped_column(Integer)
    provider: Mapped[str] = mapped_column(String(20))
    base_file_id: Mapped[str] = mapped_column(String(32), ForeignKey("files.id"))
    final_file_id: Mapped[str] = mapped_column(String(32), ForeignKey("files.id"))
    overlay: Mapped[dict] = mapped_column(JSON)  # text, position, font
    generation_id: Mapped[str | None] = mapped_column(String(32), index=True)
    regenerations: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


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
    "CreditLedger",
    "AiCall",
    "AiCache",
    "ContentGeneration",
    "ContentItem",
    "GeneratedImageRow",
]


class DataAnalysis(WorkspaceScoped, Base):
    """Data Analyst result for one uploaded file (Phase 3c). Numbers are computed in code (`result`);
    `facts` is exactly what the model may see (computed stats, no rows)."""

    __tablename__ = "data_analyses"
    __table_args__ = (UniqueConstraint("file_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    file_id: Mapped[str] = mapped_column(String(32), ForeignKey("files.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(12))  # sales | table | document
    result: Mapped[dict] = mapped_column(JSON)
    facts: Mapped[dict] = mapped_column(JSON)
    summary_text: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class CompetitorRow(WorkspaceScoped, Base):
    """A tracked competitor (Phase 3d-1). Built only from text the owner pasted: we never fetch `link`.
    `profile` fields are null when the pasted text did not say ("not enough info")."""

    __tablename__ = "competitors"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    link: Mapped[str | None] = mapped_column(String(300))
    pasted_text: Mapped[str | None] = mapped_column(Text)
    profile: Mapped[dict] = mapped_column(JSON)
    added_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class CompetitorAnalysisRow(WorkspaceScoped, Base):
    """The latest row is "the" analysis."""

    __tablename__ = "competitor_analyses"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    covered: Mapped[list] = mapped_column(JSON)
    you: Mapped[dict] = mapped_column(JSON)
    swot: Mapped[dict] = mapped_column(JSON)
    recommendations: Mapped[list] = mapped_column(JSON)
    limited_data: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class AssistantConversation(WorkspaceScoped, Base):
    """MINTA Assistant chat (Phase 3d-2)."""

    __tablename__ = "assistant_conversations"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AssistantMessage(WorkspaceScoped, Base):
    __tablename__ = "assistant_messages"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("assistant_conversations.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(10))  # user | assistant
    text: Mapped[str] = mapped_column(Text)
    card: Mapped[dict | None] = mapped_column(JSON)
    follow_ups: Mapped[list | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


# ---------- Phase 4a: posts, publishing, jobs ----------


class Post(WorkspaceScoped, TimestampMixin, Base):
    """A post in the queue. `status` is changed only by app.automation.state (decision P4A-STATE)."""

    __tablename__ = "posts"
    __table_args__ = (Index("ix_posts_ws_status_time", "workspace_id", "status", "scheduled_at"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    caption: Mapped[str] = mapped_column(Text)
    image_ref: Mapped[str | None] = mapped_column(String(300))  # "image:<id>" or an https URL
    platform: Mapped[str] = mapped_column(String(16), default="telegram")
    scheduled_at: Mapped[datetime] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(12), default="manual")  # manual | autopilot | occasion | assistant
    sensitive: Mapped[bool] = mapped_column(Boolean, default=False)
    occasion_id: Mapped[str | None] = mapped_column(String(64))
    version: Mapped[int] = mapped_column(Integer, default=1)
    approved_by: Mapped[str | None] = mapped_column(String(64))
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    external_id: Mapped[str | None] = mapped_column(String(64))
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    fail_reason: Mapped[str | None] = mapped_column(String(40))
    created_by: Mapped[str | None] = mapped_column(String(32))
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class PostEvent(WorkspaceScoped, Base):
    """Append-only audit log: one row per status change (and per edit)."""

    __tablename__ = "post_events"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    post_id: Mapped[str] = mapped_column(String(32), ForeignKey("posts.id", ondelete="CASCADE"), index=True)
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str] = mapped_column(String(20))
    actor_type: Mapped[str] = mapped_column(String(16))  # user | autopilot | system | owner_telegram | worker
    actor_id: Mapped[str | None] = mapped_column(String(64))
    reason: Mapped[str | None] = mapped_column(String(80))
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class PublishAttempt(WorkspaceScoped, Base):
    __tablename__ = "publish_attempts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    post_id: Mapped[str] = mapped_column(String(32), ForeignKey("posts.id", ondelete="CASCADE"), index=True)
    job_id: Mapped[str | None] = mapped_column(String(32))
    attempt: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    ok: Mapped[bool | None] = mapped_column(Boolean)
    error_code: Mapped[str | None] = mapped_column(String(40))
    external_id: Mapped[str | None] = mapped_column(String(64))


class Job(Base):
    """Background job (AUTOMATION.md). workspace_id is null only for global jobs."""

    __tablename__ = "jobs"
    __table_args__ = (Index("ix_jobs_status_run_at", "status", "run_at"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    workspace_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    type: Mapped[str] = mapped_column(String(40))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    run_at: Mapped[datetime] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(String(12), default="queued")  # queued running succeeded failed dead cancelled
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=5)
    last_error: Mapped[str | None] = mapped_column(String(300))
    dedupe_key: Mapped[str | None] = mapped_column(String(120), unique=True)
    locked_by: Mapped[str | None] = mapped_column(String(64))
    locked_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AutomationSettings(Base):
    """One row per workspace. The kill switch itself is workspaces.automation_paused."""

    __tablename__ = "automation_settings"
    workspace_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True
    )
    mode: Mapped[str] = mapped_column(String(10), default="approval")
    auto_confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    configured: Mapped[bool] = mapped_column(Boolean, default=False)
    posts_per_week: Mapped[int] = mapped_column(Integer, default=3)
    days: Mapped[list] = mapped_column(JSON, default=list)
    times: Mapped[list] = mapped_column(JSON, default=list)
    platforms: Mapped[list] = mapped_column(JSON, default=list)
    # Phase 4d: posts are only planned inside these local hours (workspace time zone), "HH:MM".
    active_from: Mapped[str] = mapped_column(String(5), default="09:00", server_default="09:00")
    active_to: Mapped[str] = mapped_column(String(5), default="23:00", server_default="23:00")
    occasion_lead_days: Mapped[int] = mapped_column(Integer, default=14, server_default="14")
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, onupdate=_now)


# ---------- Phase 4b: channel connections (Telegram) ----------


class ChannelConnection(WorkspaceScoped, TimestampMixin, Base):
    """One connected bot per workspace and platform. The token is only stored encrypted (credentials_enc)."""

    __tablename__ = "channel_connections"
    __table_args__ = (UniqueConstraint("workspace_id", "platform"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    platform: Mapped[str] = mapped_column(String(16), default="telegram")
    status: Mapped[str] = mapped_column(String(16), default="connected")  # connected | disconnected
    credentials_enc: Mapped[str | None] = mapped_column(Text)  # Fernet(JSON {token}); never returned by the API
    token_mask: Mapped[str | None] = mapped_column(String(40))
    bot_id: Mapped[int | None] = mapped_column(BigInteger)
    bot_username: Mapped[str | None] = mapped_column(String(64))
    bot_name: Mapped[str | None] = mapped_column(String(128))
    channel_ref: Mapped[str | None] = mapped_column(String(128))  # what the owner typed (@name or -100 id)
    channel_id: Mapped[str | None] = mapped_column(String(32))
    channel_title: Mapped[str | None] = mapped_column(String(255))
    channel_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    detected_channel: Mapped[dict | None] = mapped_column(JSON)  # {id, title, username}: bot made admin there
    owner_chat_id: Mapped[str | None] = mapped_column(String(32))
    owner_name: Mapped[str | None] = mapped_column(String(128))
    link_code_hash: Mapped[str | None] = mapped_column(String(64))
    link_code_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    webhook_secret: Mapped[str | None] = mapped_column(String(64))
    update_offset: Mapped[int] = mapped_column(BigInteger, default=0)
    consent_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    consent_by: Mapped[str | None] = mapped_column(String(32))
    connected_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_error: Mapped[str | None] = mapped_column(String(40))


class TelegramUpdate(Base):
    """update_ids already handled, per connection (a duplicate delivery is ignored)."""

    __tablename__ = "telegram_updates"
    __table_args__ = (UniqueConstraint("connection_id", "update_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    connection_id: Mapped[str] = mapped_column(String(32), ForeignKey("channel_connections.id", ondelete="CASCADE"))
    update_id: Mapped[int] = mapped_column(BigInteger)
    kind: Mapped[str] = mapped_column(String(24))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


# ---------- Phase 4d: Autopilot runs, Smart Occasions, in-app notifications ----------


class AutopilotRun(WorkspaceScoped, Base):
    """One planning run per workspace and ISO week (never plans twice). status: done | stopped."""

    __tablename__ = "autopilot_runs"
    __table_args__ = (UniqueConstraint("workspace_id", "iso_week", name="uq_autopilot_week"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    iso_week: Mapped[str] = mapped_column(String(10))  # e.g. 2026-W53
    status: Mapped[str] = mapped_column(String(12))
    reason: Mapped[str | None] = mapped_column(String(40))
    posts: Mapped[int] = mapped_column(Integer, default=0)
    trigger: Mapped[str] = mapped_column(String(10), default="weekly")  # weekly | owner
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class OccasionOverride(Base):
    """Confirmed dates (moon sighting, official announcements) that replace the computed date for a year."""

    __tablename__ = "occasion_overrides"
    __table_args__ = (UniqueConstraint("occasion_key", "year", name="uq_occasion_override"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    occasion_key: Mapped[str] = mapped_column(String(32))
    year: Mapped[int] = mapped_column(Integer)
    on_date: Mapped[date] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(String(120))


class OccasionPref(WorkspaceScoped, Base):
    """The owner's choices: hidden for good, off for a year, or this year's campaign ignored."""

    __tablename__ = "occasion_prefs"
    __table_args__ = (UniqueConstraint("workspace_id", "occasion_key", name="uq_occasion_pref"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    occasion_key: Mapped[str] = mapped_column(String(32))
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    off_years: Mapped[list] = mapped_column(JSON, default=list)
    ignored_years: Mapped[list] = mapped_column(JSON, default=list)


class OccasionCampaignRow(WorkspaceScoped, Base):
    """One campaign per (workspace, occasion, year). status: ready | scheduled | ignored."""

    __tablename__ = "occasion_campaigns"
    __table_args__ = (UniqueConstraint("workspace_id", "occasion_key", "year", name="uq_occasion_campaign"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    occasion_key: Mapped[str] = mapped_column(String(32))
    year: Mapped[int] = mapped_column(Integer)
    occasion_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(12), default="ready")
    prepared_by: Mapped[str] = mapped_column(String(8))  # auto | owner
    data: Mapped[dict] = mapped_column(JSON)  # includeOffer, offer, greeting, announcement (+ image id)
    regenerations: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class Notification(WorkspaceScoped, Base):
    """In-app notifications (the bell). Telegram copies go to the linked owner chat when there is one."""

    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_ws_time", "workspace_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    kind: Mapped[str] = mapped_column(String(24))
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    href: Mapped[str] = mapped_column(String(200))
    dedupe_key: Mapped[str | None] = mapped_column(String(120), unique=True)
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


# ---------- Phase 4e: customer chatbot and inbox ----------


class ChatbotSettingsRow(WorkspaceScoped, TimestampMixin, Base):
    """What the customer bot may answer from (one row per workspace). Limits are hard caps (USD cost per reply)."""

    __tablename__ = "chatbot_settings"
    __table_args__ = (UniqueConstraint("workspace_id"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    hours: Mapped[str] = mapped_column(Text, default="")
    location: Mapped[str] = mapped_column(Text, default="")
    menu: Mapped[str] = mapped_column(Text, default="")
    faqs: Mapped[list] = mapped_column(JSON, default=list)
    tone: Mapped[str] = mapped_column(String(16), default="friendly")
    fallback: Mapped[str] = mapped_column(String(16), default="handover")
    handover_message: Mapped[str] = mapped_column(Text, default="")
    limits: Mapped[dict] = mapped_column(JSON, default=dict)


class CustomerConversation(WorkspaceScoped, Base):
    """One real customer chat (Telegram private chat with the business bot)."""

    __tablename__ = "customer_conversations"
    __table_args__ = (
        UniqueConstraint("workspace_id", "channel", "external_chat_id"),
        Index("ix_customer_conversations_ws_time", "workspace_id", "last_message_at"),
    )
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    channel: Mapped[str] = mapped_column(String(16), default="telegram")
    external_chat_id: Mapped[str] = mapped_column(String(32))
    customer_name: Mapped[str] = mapped_column(String(120), default="")
    status: Mapped[str] = mapped_column(String(12), default="bot")  # bot | needsYou | done
    tags: Mapped[list] = mapped_column(JSON, default=list)
    owner_read_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    first_seen_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    last_message_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class CustomerMessage(WorkspaceScoped, Base):
    __tablename__ = "customer_messages"
    __table_args__ = (
        UniqueConstraint("conversation_id", "external_message_id"),
        Index("ix_customer_messages_conv_time", "conversation_id", "created_at"),
    )
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(String(32), ForeignKey("customer_conversations.id"))
    role: Mapped[str] = mapped_column(String(10))  # customer | bot | owner
    text: Mapped[str] = mapped_column(Text)
    # ai: a model wrote it (counts toward the AI reply limits). note: limit | handover | disabled | unsupported
    ai: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(String(16))
    external_message_id: Mapped[str | None] = mapped_column(String(32))
    ai_call_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class NotifyRequest(WorkspaceScoped, Base):
    """ "Tell me when this channel is ready" (coming-soon channels)."""

    __tablename__ = "notify_requests"
    __table_args__ = (UniqueConstraint("workspace_id", "channel"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    channel: Mapped[str] = mapped_column(String(24))
    user_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


# ---------- Style learning from the owner's previous posts ----------


class StyleScreenshot(WorkspaceScoped, Base):
    """One screenshot of a previous post. Only the two crops are kept; the original is deleted on confirm
    (unless the owner explicitly chose to keep it)."""

    __tablename__ = "style_screenshots"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    original_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12), default="uploaded")  # uploaded | cropped | confirmed
    # {"artwork": {x,y,w,h}, "caption": {...}, "product": {...} | absent} normalized 0..1 on the screenshot
    rects: Mapped[dict | None] = mapped_column(JSON)
    artwork_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    caption_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    ocr_text: Mapped[str | None] = mapped_column(Text)
    caption: Mapped[str | None] = mapped_column(Text)  # the owner-corrected caption (the one analyzed)
    keep_original: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Product(WorkspaceScoped, Base):
    """A real product of the business (a dish, a drink, a box). Ads show its real photos."""

    __tablename__ = "products"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(500), default="")
    price: Mapped[float | None] = mapped_column(Float)  # optional; never invented
    category: Mapped[str] = mapped_column(String(60), default="")
    notes: Mapped[str] = mapped_column(String(500), default="")
    created_by: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, onupdate=_now)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # soft delete (Undo in the UI)


class ProductPhoto(WorkspaceScoped, Base):
    """One real photo of a product. The original file is never changed; the cutout is a separate file."""

    __tablename__ = "product_photos"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    product_id: Mapped[str] = mapped_column(String(32), ForeignKey("products.id", ondelete="CASCADE"), index=True)
    original_file_id: Mapped[str] = mapped_column(String(32), ForeignKey("files.id", ondelete="CASCADE"))
    angle: Mapped[str] = mapped_column(String(12), default="other")  # top|front|side|detail|packaged|other
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    quality: Mapped[dict | None] = mapped_column(JSON)  # {"flags": [...], "metrics": {...}}
    light: Mapped[dict | None] = mapped_column(JSON)  # light direction, color temperature, contrast, color
    cutout_status: Mapped[str] = mapped_column(String(12), default="pending")  # pending|ready|failed
    cutout_provider: Mapped[str | None] = mapped_column(String(20))
    raw_mask_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    cutout_file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    cutout_meta: Mapped[dict | None] = mapped_column(JSON)  # confidence, flags, refine settings
    use_original: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class ReelVideo(WorkspaceScoped, Base):
    """One try at turning a saved reel idea into a clip. The script is a copy, so later edits do not change it."""

    __tablename__ = "reel_videos"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    content_id: Mapped[str] = mapped_column(String(32), ForeignKey("content_items.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str | None] = mapped_column(String(32))  # its real photos were the reference
    seconds: Mapped[int] = mapped_column(Integer)
    script: Mapped[dict] = mapped_column(JSON)  # title, hook, scenes
    status: Mapped[str] = mapped_column(String(12))  # queued | generating | ready | failed
    error_code: Mapped[str | None] = mapped_column(String(30))
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str | None] = mapped_column(String(80))
    reserve_id: Mapped[str | None] = mapped_column(String(32))  # credits held until it ends
    file_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("files.id", ondelete="SET NULL"))
    created_by: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


# ---------- Admin panel: the people who run MINTA itself (not customers; no workspace) ----------


class Admin(TimestampMixin, Base):
    """A site admin account. Separate from `users`: signing up on the site can never create one."""

    __tablename__ = "admins"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str | None] = mapped_column(String(255))  # null until the invite link is used
    disabled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AdminToken(Base):
    """Admin sessions and one-time "set your password" links. Only hashes are stored."""

    __tablename__ = "admin_tokens"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    admin_id: Mapped[str] = mapped_column(String(32), ForeignKey("admins.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # session | invite
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)


class AdminAction(Base):
    """Append-only log of everything admins change."""

    __tablename__ = "admin_actions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    admin_id: Mapped[str] = mapped_column(String(32))
    admin_name: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(30))
    target_id: Mapped[str | None] = mapped_column(String(32), index=True)
    target_label: Mapped[str | None] = mapped_column(String(254))
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class SiteSetting(Base):
    """Site-wide switches changed from the admin panel (app/services/site.py)."""

    __tablename__ = "site_settings"
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[bool] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, onupdate=_now)


class SupportChat(Base):
    """The one chat between a business and the MINTA team ("contact us"). Separate from `customer_conversations`:
    site admins read this one, and never the business's own customer chats."""

    __tablename__ = "support_chats"
    workspace_id: Mapped[str] = mapped_column(String(32), ForeignKey("workspaces.id"), primary_key=True)
    # bot: the bot answers | waiting: the business waits for a person | answered: an admin wrote last
    status: Mapped[str] = mapped_column(String(10), default="bot", index=True)
    waiting_since: Mapped[datetime | None] = mapped_column(UTCDateTime)
    owner_unread: Mapped[bool] = mapped_column(Boolean, default=False)  # an admin reply not opened yet
    last_message_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now, index=True)


class SupportMessage(Base):
    __tablename__ = "support_messages"
    __table_args__ = (Index("ix_support_messages_ws_time", "workspace_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    workspace_id: Mapped[str] = mapped_column(String(32), ForeignKey("support_chats.workspace_id"))
    role: Mapped[str] = mapped_column(String(10))  # owner | bot | admin
    text: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(String(16))  # bot only: handover
    author_name: Mapped[str | None] = mapped_column(String(120))  # the member or the admin who wrote it
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=_now)
