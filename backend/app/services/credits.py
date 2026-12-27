"""Credits and the monthly USD guard (docs/AI-LAYER.md section 3).

Flow for one generation: check caps -> reserve credits -> call models -> commit (success) or refund.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import case, func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.plans import plan_credits, plan_usd_cap
from app.core.security import utcnow
from app.db.scoped import one_scoped
from app.models import AiCall, CreditAccount, CreditLedger, Workspace
from app.services import site

CAP_WARNING_RATIO = 0.8


def get_account(db: Session, workspace_id: str) -> CreditAccount:
    """The workspace's credit account, rolled over to a new cycle if the old one ended."""
    acct = one_scoped(db, CreditAccount, workspace_id)
    if acct is None:  # accounts made before credit accounts existed
        ws = db.get(Workspace, workspace_id)
        plan = ws.plan_id if ws else "free"
        now = utcnow()
        acct = CreditAccount(
            id=new_id("cred"),
            workspace_id=workspace_id,
            monthly_allowance=plan_credits(plan),
            balance=plan_credits(plan),
            cycle_start=now,
            cycle_end=now + timedelta(days=30),
            usd_cap_month=plan_usd_cap(plan),
            usd_spent_month=0,
        )
        db.add(acct)
        db.commit()
    now = utcnow()
    if now >= acct.cycle_end:
        while now >= acct.cycle_end:
            acct.cycle_start, acct.cycle_end = acct.cycle_end, acct.cycle_end + timedelta(days=30)
        delta = acct.monthly_allowance - acct.balance
        acct.balance = acct.monthly_allowance
        acct.usd_spent_month = 0
        db.add(_ledger(workspace_id, delta, "monthly_reset", acct.balance))
        db.commit()
    return acct


def _ledger(workspace_id: str, delta: int, reason: str, balance_after: int, **kw) -> CreditLedger:
    return CreditLedger(
        id=new_id("led"), workspace_id=workspace_id, delta=delta, reason=reason, balance_after=balance_after, **kw
    )


def month_start(now: datetime | None = None) -> datetime:
    now = now or utcnow()
    return datetime(now.year, now.month, 1, tzinfo=UTC)


def global_spent_this_month(db: Session) -> float:
    total = db.scalar(select(func.coalesce(func.sum(AiCall.cost_usd), 0)).where(AiCall.created_at >= month_start()))
    return float(total or 0)


def check_caps(db: Session, workspace_id: str) -> None:
    """Refuse before calling any model if this workspace or the whole app reached its monthly USD cap,
    or a site admin stopped AI or this workspace (every paid path calls this first)."""
    site.check_ai(db, workspace_id)
    acct = get_account(db, workspace_id)
    if acct.usd_cap_month > 0 and acct.usd_spent_month >= acct.usd_cap_month:
        raise AppError("spend_cap", 402, {"scope": "workspace"})
    cap = get_settings().ai_global_usd_cap_month
    if cap > 0 and global_spent_this_month(db) >= cap:
        raise AppError("spend_cap", 402, {"scope": "global"})


def reserve(db: Session, workspace_id: str, amount: int, task: str) -> str | None:
    """Take `amount` credits now (atomic). Returns the reserve row id, or None for free tasks."""
    if amount <= 0:
        return None
    acct = get_account(db, workspace_id)
    # Conditional UPDATE so two parallel requests can never spend the same credits.
    res = db.execute(
        update(CreditAccount)
        .where(CreditAccount.id == acct.id, CreditAccount.balance >= amount)
        .values(balance=CreditAccount.balance - amount)
    )
    if res.rowcount != 1:
        db.rollback()
        db.refresh(acct)
        raise AppError("no_credits", 402, {"needed": amount, "balance": acct.balance})
    db.refresh(acct)
    row = _ledger(workspace_id, -amount, "reserve", acct.balance, task=task)
    db.add(row)
    db.commit()
    return row.id


def commit(db: Session, workspace_id: str, reserve_id: str | None, ai_call_id: str | None) -> None:
    """The generation succeeded: the reserve becomes a real spend."""
    if reserve_id is None:
        return
    row = db.get(CreditLedger, reserve_id)
    if row is not None and row.workspace_id == workspace_id and row.reason == "reserve":
        row.reason, row.ai_call_id = "generation", ai_call_id
        db.commit()


def refund(db: Session, workspace_id: str, reserve_id: str | None) -> None:
    """The generation failed: give the credits back (once)."""
    if reserve_id is None:
        return
    row = db.get(CreditLedger, reserve_id)
    if row is None or row.workspace_id != workspace_id or row.reason != "reserve":
        return
    amount = -row.delta
    acct = get_account(db, workspace_id)
    db.execute(update(CreditAccount).where(CreditAccount.id == acct.id).values(balance=CreditAccount.balance + amount))
    db.refresh(acct)
    row.reason = "reserve_refunded"
    db.add(_ledger(workspace_id, amount, "refund", acct.balance, task=row.task, reserve_id=row.id))
    db.commit()


def add_usd(db: Session, workspace_id: str, usd: float) -> None:
    if usd <= 0:
        return
    acct = get_account(db, workspace_id)
    db.execute(
        update(CreditAccount)
        .where(CreditAccount.id == acct.id)
        .values(usd_spent_month=CreditAccount.usd_spent_month + usd)
    )
    db.commit()


def summary(db: Session, workspace_id: str) -> dict:
    """Matches the frontend's `Credits` type, plus the USD guard state."""
    acct = get_account(db, workspace_id)
    used = max(acct.monthly_allowance - acct.balance, 0)
    cap = float(acct.usd_cap_month or 0)
    spent = float(acct.usd_spent_month or 0)
    return {
        "used": used,
        "total": acct.monthly_allowance,
        "balance": acct.balance,
        "renewsAt": acct.cycle_end,
        "spendCapWarning": cap > 0 and spent >= cap * CAP_WARNING_RATIO,
        "spendCapReached": cap > 0 and spent >= cap,
    }


def usage_by_task(db: Session, workspace_id: str) -> dict[str, int]:
    acct = get_account(db, workspace_id)
    rows = db.execute(
        select(CreditLedger.task, func.sum(-CreditLedger.delta))
        .where(
            CreditLedger.workspace_id == workspace_id,
            CreditLedger.reason == "generation",
            CreditLedger.created_at >= acct.cycle_start,
        )
        .group_by(CreditLedger.task)
    ).all()
    return {task: int(n) for task, n in rows if task}


def change_plan(db: Session, workspace_id: str, plan: str) -> CreditAccount:
    """Demo checkout (no payment): the new plan starts a fresh 30-day cycle with its full allowance."""
    ws = db.get(Workspace, workspace_id)
    acct = get_account(db, workspace_id)
    now = utcnow()
    ws.plan_id = plan
    allowance = plan_credits(plan)
    delta = allowance - acct.balance
    acct.monthly_allowance, acct.balance = allowance, allowance
    acct.cycle_start, acct.cycle_end = now, now + timedelta(days=30)
    acct.usd_cap_month, acct.usd_spent_month = plan_usd_cap(plan), 0
    db.add(_ledger(workspace_id, delta, "plan_change", acct.balance))
    db.commit()
    return acct


def admin_adjust(db: Session, workspace_id: str, amount: int) -> int:
    """A site admin adds (or takes back) credits. The balance never goes below 0. Not committed."""
    acct = get_account(db, workspace_id)
    db.execute(
        update(CreditAccount)
        .where(CreditAccount.id == acct.id)
        .values(balance=case((CreditAccount.balance + amount < 0, 0), else_=CreditAccount.balance + amount))
        .execution_options(synchronize_session=False)
    )
    before = acct.balance
    db.refresh(acct)
    db.add(_ledger(workspace_id, acct.balance - before, "admin", acct.balance))
    return acct.balance
