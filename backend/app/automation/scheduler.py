"""Time-based jobs (Phase 4d): the daily occasions check and the weekly Autopilot plan, per workspace.

`tick()` runs from the worker loop (at most once a minute). For every workspace it looks at the local time in the
workspace's own time zone and enqueues:
- daily_occasions_check once per local day, from 06:00 (dedupe `occasions:<ws>:<local date>`);
- autopilot_plan from Thursday 06:00 for next ISO week (dedupe `autopilot:<ws>:<iso week>`), unless that week
  already has a run.
Enqueueing is idempotent, so a double tick or two workers cannot double-plan; the handlers check again.
"""

import logging
import time as _time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.automation import clock, jobs
from app.models import Workspace

log = logging.getLogger("nexa.scheduler")
_last = [0.0]
EVERY_S = 60


def tick(db: Session, *, force: bool = False) -> int:
    if not force and _time.monotonic() - _last[0] < EVERY_S:
        return 0
    _last[0] = _time.monotonic()
    from app.services.autopilot import tz_of, weekly_due

    now = clock.now()
    queued = 0
    for ws in db.scalars(select(Workspace)).all():
        local = now.astimezone(tz_of(ws))
        if local.hour >= 6:
            day = local.date().isoformat()
            queued += bool(jobs.enqueue(db, "daily_occasions_check", ws.id, {"date": day},
                                        dedupe_key=f"occasions:{ws.id}:{day}"))  # fmt: skip
        week = weekly_due(db, ws, now)
        if week:
            queued += bool(jobs.enqueue(db, "autopilot_plan", ws.id, {"week": week},
                                        dedupe_key=f"autopilot:{ws.id}:{week}"))  # fmt: skip
    db.commit()
    return queued
