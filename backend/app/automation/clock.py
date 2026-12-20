"""One clock for all automation code, so tests can move time without waiting (AUTOMATION.md section 6)."""

from collections.abc import Callable
from datetime import UTC, datetime

_now: Callable[[], datetime] = lambda: datetime.now(UTC)  # noqa: E731


def now() -> datetime:
    return _now()


def set_clock(fn: Callable[[], datetime] | None) -> None:
    """Tests: `set_clock(lambda: some_utc_datetime)`; None goes back to the real clock."""
    global _now
    _now = fn or (lambda: datetime.now(UTC))
