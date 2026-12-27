"""support chat between businesses and the NEXA team

Revision ID: b3c8e5d9a1f4
Revises: a7d1c0f3b2e9
Create Date: 2026-12-26 08:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import app.models.base

revision: str = "b3c8e5d9a1f4"
down_revision: str | Sequence[str] | None = "a7d1c0f3b2e9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC = app.models.base.UTCDateTime


def upgrade() -> None:
    op.create_table(
        "support_chats",
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id"), primary_key=True),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("waiting_since", UTC(timezone=True), nullable=True),
        sa.Column("owner_unread", sa.Boolean(), nullable=False),
        sa.Column("last_message_at", UTC(timezone=True), nullable=False),
    )
    op.create_index("ix_support_chats_status", "support_chats", ["status"])
    op.create_index("ix_support_chats_last_message_at", "support_chats", ["last_message_at"])
    op.create_table(
        "support_messages",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("support_chats.workspace_id"), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("note", sa.String(16), nullable=True),
        sa.Column("author_name", sa.String(120), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
    )
    op.create_index("ix_support_messages_ws_time", "support_messages", ["workspace_id", "created_at"])


def downgrade() -> None:
    op.drop_table("support_messages")
    op.drop_table("support_chats")
