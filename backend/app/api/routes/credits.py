"""Credits: balance, usage this cycle, and the credit price of each task (from routing.yaml)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.ai.config import credit_prices
from app.api.deps import Ctx, current_ctx
from app.db.session import get_db
from app.services import credits

router = APIRouter(tags=["credits"])

# Task -> the tool name the frontend's usage chart uses (UsageTool).
TASK_TOOL = {
    "content_post": "content",
    "content_ad": "content",
    "content_reel": "content",
    "content_hashtags": "content",
    "reel_video": "content",
    "image_ad": "images",
    "occasion_campaign": "occasions",
    "autopilot_post": "autopilot",
    "competitor_analysis": "competitors",
}
TOOLS = ["content", "images", "occasions", "autopilot", "competitors"]


@router.get("/credits")
def read_credits(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return credits.summary(db, ctx.wid)


@router.get("/credits/usage")
def read_usage(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    by_tool = dict.fromkeys(TOOLS, 0)
    for task, n in credits.usage_by_task(db, ctx.wid).items():
        tool = TASK_TOOL.get(task)
        if tool:
            by_tool[tool] += n
    return sorted(({"tool": t, "credits": n} for t, n in by_tool.items()), key=lambda r: -r["credits"])


@router.get("/credits/prices")
def read_prices():
    return credit_prices()
