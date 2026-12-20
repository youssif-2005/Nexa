"""Developer views (never mounted when ENV=production). No prompts, outputs or secrets are stored or shown."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import Ctx, current_ctx
from app.db.scoped import scoped
from app.db.session import get_db
from app.models import AiCall

router = APIRouter(prefix="/dev", tags=["dev"])


@router.get("/ai-calls")
def ai_calls(
    limit: int = Query(default=50, ge=1, le=500),
    ctx: Ctx = Depends(current_ctx),
    db: Session = Depends(get_db),
):
    """Every model attempt of this workspace, newest first: which model answered, failures, tokens, cost."""
    rows = db.scalars(scoped(AiCall, ctx.wid).order_by(AiCall.created_at.desc(), AiCall.attempt.desc()).limit(limit))
    return [
        {
            "at": r.created_at,
            "task": r.task,
            "provider": r.provider,
            "model": r.model,
            "attempt": r.attempt,
            "ok": r.ok,
            "error": r.error_code,
            "inputTokens": r.input_tokens,
            "outputTokens": r.output_tokens,
            "costUsd": r.cost_usd,
            "latencyMs": r.latency_ms,
            "promptVersion": r.prompt_version,
        }
        for r in rows
    ]
