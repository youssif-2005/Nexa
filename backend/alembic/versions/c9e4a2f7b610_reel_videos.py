"""reel videos

Revision ID: c9e4a2f7b610
Revises: b3c8e5d9a1f4
Create Date: 2026-12-27 11:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import app.models.base

revision: str = "c9e4a2f7b610"
down_revision: str | Sequence[str] | None = "b3c8e5d9a1f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC = app.models.base.UTCDateTime


def upgrade() -> None:
    op.create_table(
        "reel_videos",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content_id", sa.String(32), sa.ForeignKey("content_items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("product_id", sa.String(32), nullable=True),
        sa.Column("seconds", sa.Integer(), nullable=False),
        sa.Column("script", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("error_code", sa.String(30), nullable=True),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("model", sa.String(80), nullable=True),
        sa.Column("reserve_id", sa.String(32), nullable=True),
        sa.Column("file_id", sa.String(32), sa.ForeignKey("files.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by", sa.String(32), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.Column("finished_at", UTC(timezone=True), nullable=True),
    )
    op.create_index("ix_reel_videos_workspace_id", "reel_videos", ["workspace_id"])
    op.create_index("ix_reel_videos_content_id", "reel_videos", ["content_id"])


def downgrade() -> None:
    op.drop_table("reel_videos")
