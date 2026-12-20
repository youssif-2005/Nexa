"""Plans and their limits. Values match the frontend's pricing page (placeholder prices in EGP).

Enforcement is switched by PLAN_LIMITS_ENFORCED (decision C10).
"""

from app.core.config import get_settings
from app.core.errors import AppError

PLANS = [
    {
        "id": "free",
        "monthlyPrice": 0,
        "yearlyMonthlyPrice": 0,
        "credits": 30,
        "highlights": ["brandKit", "content", "analyst", "telegram", "occasionsBasic"],
    },
    {
        "id": "pro",
        "monthlyPrice": 299,
        "yearlyMonthlyPrice": 249,
        "credits": 400,
        "recommended": True,
        "highlights": ["everythingFree", "images", "autopilot", "occasions", "chatbot", "competitors"],
    },
    {
        "id": "business",
        "monthlyPrice": 799,
        "yearlyMonthlyPrice": 666,
        "credits": 1500,
        "highlights": ["everythingPro", "brands", "team", "reports", "priority"],
    },
]

PLAN_FEATURE_ROWS = [
    {"id": "credits", "values": {"free": 30, "pro": 400, "business": 1500}},
    {"id": "brands", "values": {"free": 1, "pro": 1, "business": 3}},
    {"id": "team", "values": {"free": 1, "pro": 2, "business": 5}},
    {"id": "analyst", "values": {"free": True, "pro": True, "business": True}},
    {"id": "content", "values": {"free": True, "pro": True, "business": True}},
    {"id": "images", "values": {"free": False, "pro": True, "business": True}},
    {"id": "scheduler", "values": {"free": True, "pro": True, "business": True}},
    {"id": "autopilot", "values": {"free": False, "pro": True, "business": True}},
    {"id": "occasions", "values": {"free": True, "pro": True, "business": True}},
    {"id": "competitors", "values": {"free": False, "pro": True, "business": True}},
    {"id": "chatbot", "values": {"free": False, "pro": True, "business": True}},
    {"id": "assistant", "values": {"free": True, "pro": True, "business": True}},
    {"id": "reports", "values": {"free": False, "pro": False, "business": True}},
    {"id": "support", "values": {"free": False, "pro": False, "business": True}},
]

PLAN_IDS = {p["id"] for p in PLANS}
_rows = {r["id"]: r["values"] for r in PLAN_FEATURE_ROWS}


def plan_value(plan_id: str, feature: str):
    return _rows[feature][plan_id]


# Monthly USD guard on real model spend per workspace (placeholders, change freely).
# The whole app also has AI_GLOBAL_USD_CAP_MONTH.
PLAN_USD_CAPS = {"free": 0.50, "pro": 5.00, "business": 15.00}


def plan_usd_cap(plan_id: str) -> float:
    return PLAN_USD_CAPS.get(plan_id, PLAN_USD_CAPS["free"])


def plan_credits(plan_id: str) -> int:
    return int(plan_value(plan_id, "credits"))


def require_feature(plan_id: str, feature: str) -> None:
    """Raise plan_required when the plan lacks a feature (no-op when enforcement is off)."""
    if get_settings().plan_limits_enforced and not plan_value(plan_id, feature):
        raise AppError("plan_required", 402, {"feature": feature, "plan": plan_id})


def require_within(plan_id: str, feature: str, current_count: int) -> None:
    """Raise limit when adding one more would pass the plan's number (e.g. team seats, brands)."""
    if get_settings().plan_limits_enforced and current_count + 1 > int(plan_value(plan_id, feature)):
        raise AppError("limit", 409, {"feature": feature, "max": plan_value(plan_id, feature)})
