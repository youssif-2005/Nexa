"""admin panel: site admins, their sessions, audit log, site settings, workspace suspension

Revision ID: a7d1c0f3b2e9
Revises: e5665f91fd43
Create Date: 2026-12-26 06:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import app.models.base

revision: str = "a7d1c0f3b2e9"
down_revision: str | Sequence[str] | None = "e5665f91fd43"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC = app.models.base.UTCDateTime


def upgrade() -> None:
    op.create_table(
        "admins",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=True),
        sa.Column("disabled_at", UTC(timezone=True), nullable=True),
        sa.Column("last_login_at", UTC(timezone=True), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.Column("updated_at", UTC(timezone=True), nullable=False),
    )
    op.create_index("ix_admins_email", "admins", ["email"], unique=True)
    op.create_table(
        "admin_tokens",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("admin_id", sa.String(32), sa.ForeignKey("admins.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", UTC(timezone=True), nullable=False),
        sa.Column("used_at", UTC(timezone=True), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_tokens_admin_id", "admin_tokens", ["admin_id"])
    op.create_table(
        "admin_actions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("admin_id", sa.String(32), nullable=False),
        sa.Column("admin_name", sa.String(120), nullable=False),
        sa.Column("action", sa.String(30), nullable=False),
        sa.Column("target_id", sa.String(32), nullable=True),
        sa.Column("target_label", sa.String(254), nullable=True),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_actions_created_at", "admin_actions", ["created_at"])
    op.create_index("ix_admin_actions_target_id", "admin_actions", ["target_id"])
    op.create_table(
        "site_settings",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", UTC(timezone=True), nullable=False),
    )
    op.add_column("workspaces", sa.Column("suspended_at", UTC(timezone=True), nullable=True))
    op.add_column("workspaces", sa.Column("suspend_reason", sa.String(300), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("workspaces", schema=None) as batch_op:
        batch_op.drop_column("suspend_reason")
        batch_op.drop_column("suspended_at")
    op.drop_table("site_settings")
    op.drop_table("admin_actions")
    op.drop_table("admin_tokens")
    op.drop_table("admins")
