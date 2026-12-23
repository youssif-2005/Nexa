"""A small Meta Graph API client for Facebook Pages.

Tokens and the app secret travel in the request body or query, so they must never reach a log line or an
exception: httpx request logging is silenced and every transport error becomes a GraphError raised `from None`.
"""

import logging
from typing import Any

import httpx

from app.core.config import get_settings

for _name in ("httpx", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)

_transport: httpx.BaseTransport | None = None


def set_transport(transport: httpx.BaseTransport | None) -> None:
    """Tests route every call to a fake Graph server."""
    global _transport
    _transport = transport


class GraphError(Exception):
    """code: invalid_token | permission | rate_limited | server | network | unknown_outcome | blocked |
    bad_request. Never carries a token."""

    def __init__(self, code: str, retry_after: int | None = None, meta_code: int | None = None):
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after
        self.meta_code = meta_code


def _classify(status: int, err: dict) -> str:
    code = int(err.get("code") or 0)
    if code == 190 or status == 401:
        return "invalid_token"  # expired, revoked, or the password changed: the owner connects again
    if code in (4, 17, 32, 613) or 80000 <= code < 80100:
        return "rate_limited"
    if code in (10, 200) or 200 <= code < 300 or status == 403:
        return "permission"
    if code == 368:
        return "blocked"  # Meta's spam or policy block
    if err.get("is_transient") or code in (1, 2) or status >= 500:
        return "server"
    return "bad_request"


def _base() -> str:
    s = get_settings()
    return f"{s.meta_graph_base}/{s.meta_graph_version}"


def call(method: str, path: str, *, params: dict[str, Any] | None = None, data: dict[str, Any] | None = None,
         files: dict | None = None, timeout: float = 30.0) -> dict:  # fmt: skip
    try:
        with httpx.Client(transport=_transport, timeout=timeout) as client:
            r = client.request(method, f"{_base()}/{path.lstrip('/')}", params=params, data=data, files=files)
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
        raise GraphError("network") from None  # never left: safe to try again
    except httpx.HTTPError:
        raise GraphError("unknown_outcome") from None  # may have arrived: do not post twice
    try:
        body = r.json()
    except ValueError:
        raise GraphError("server" if r.status_code >= 500 else "bad_request") from None
    if r.status_code < 400 and not (isinstance(body, dict) and "error" in body):
        return body
    err = body.get("error") if isinstance(body, dict) else {}
    err = err if isinstance(err, dict) else {}
    kind = _classify(r.status_code, err)
    raise GraphError(kind, retry_after=600 if kind == "rate_limited" else None, meta_code=err.get("code"))
