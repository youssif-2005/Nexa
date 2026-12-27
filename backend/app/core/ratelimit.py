"""Small in-process sliding-window rate limiter (decision P1-RL).

Good enough for one API process (the MVP). With several processes, move the counters to the DB or Redis.
"""

import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)
_lock = Lock()


def check(key: str, limit: int, window_s: int) -> None:
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and q[0] <= now - window_s:
            q.popleft()
        if len(q) >= limit:
            retry = int(window_s - (now - q[0])) + 1
            raise AppError("rate_limited", 429, {"retryAfter": retry}, headers={"Retry-After": str(retry)})
        q.append(now)


def reset() -> None:
    with _lock:
        _hits.clear()


def client_ip(request: Request) -> str:
    from app.core.config import get_settings

    header = get_settings().client_ip_header
    if header and (ip := request.headers.get(header, "").strip()):
        return ip
    return request.client.host if request.client else "unknown"


def auth_limit(name: str):
    """Dependency: N attempts per minute per IP for one auth route."""

    def dep(request: Request) -> None:
        from app.core.config import get_settings

        check(f"{name}:{client_ip(request)}", get_settings().auth_rate_limit_per_minute, 60)

    return dep
