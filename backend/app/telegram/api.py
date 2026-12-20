"""A small Telegram Bot API client.

The bot token is part of every request URL, so it must never reach a log line, an exception message or a
traceback: httpx's own request logging is silenced here, and every transport error is replaced by a
TelegramError raised `from None` (no chained httpx exception that would carry the URL).
"""

import logging
import re
from typing import Any

import httpx

from app.core.config import get_settings

for _name in ("httpx", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)

TOKEN_RE = re.compile(r"^\d{5,12}:[A-Za-z0-9_-]{30,50}$")
TEXT_LIMIT = 4096  # sendMessage text, UTF-16 code units
CAPTION_LIMIT = 1024  # sendPhoto caption

_transport: httpx.BaseTransport | None = None


def set_transport(transport: httpx.BaseTransport | None) -> None:
    """Tests route every call to a fake Telegram server."""
    global _transport
    _transport = transport


def tg_len(text: str) -> int:
    """Telegram counts UTF-16 code units."""
    return len(text.encode("utf-16-le")) // 2


class TelegramError(Exception):
    """code: invalid_token | network | unknown_outcome | server | rate_limited | chat_not_found | not_admin |
    bot_removed | blocked | too_long | bad_request | forbidden. Never carries the token."""

    def __init__(self, code: str, retry_after: int | None = None, description: str = ""):
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after
        self.description = description[:200]


def _classify(status: int, description: str) -> str:
    d = description.lower()
    if status in (401, 404):
        return "invalid_token"
    if status == 429:
        return "rate_limited"
    if status >= 500:
        return "server"
    if "too long" in d or "too_long" in d:
        return "too_long"
    if status == 403:
        if "blocked" in d:
            return "blocked"
        if "kicked" in d or "not a member" in d:
            return "bot_removed"
        return "forbidden"
    if "chat not found" in d:
        return "chat_not_found"
    if "rights" in d or "administrator" in d or "inaccessible" in d or "not enough" in d:
        return "not_admin"
    return "bad_request"


class Bot:
    def __init__(self, token: str):
        self._token = token

    def __repr__(self) -> str:  # never print the token
        return "Bot(***)"

    def call(self, method: str, params: dict[str, Any] | None = None, *, files: dict | None = None,
             timeout: float = 15.0) -> Any:  # fmt: skip
        url = f"{get_settings().telegram_api_base}/bot{self._token}/{method}"
        try:
            with httpx.Client(transport=_transport, timeout=timeout) as client:
                if files:
                    r = client.post(url, data={k: str(v) for k, v in (params or {}).items()}, files=files)
                else:
                    r = client.post(url, json=params or {})
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            raise TelegramError("network") from None  # the request never left: safe to try again
        except httpx.HTTPError:
            raise TelegramError("unknown_outcome") from None  # it may have arrived: do not resend blindly
        try:
            body = r.json()
        except ValueError:
            raise TelegramError("server" if r.status_code >= 500 else "bad_request") from None
        if body.get("ok"):
            return body.get("result")
        status = int(body.get("error_code") or r.status_code)
        description = str(body.get("description") or "")
        retry_after = (body.get("parameters") or {}).get("retry_after")
        raise TelegramError(_classify(status, description), retry_after=retry_after, description=description)

    def get_me(self) -> dict:
        return self.call("getMe")

    def send_message(self, chat_id: str | int, text: str, **extra: Any) -> dict:
        return self.call("sendMessage", {"chat_id": chat_id, "text": text, **extra})

    def send_photo(self, chat_id: str | int, photo: bytes | str, caption: str, mime: str = "image/png") -> dict:
        if isinstance(photo, str):  # an https URL Telegram fetches itself
            return self.call("sendPhoto", {"chat_id": chat_id, "photo": photo, "caption": caption})
        ext = "jpg" if "jpeg" in mime else mime.rsplit("/", 1)[-1]
        return self.call("sendPhoto", {"chat_id": chat_id, "caption": caption},
                         files={"photo": (f"image.{ext}", photo, mime)}, timeout=60.0)  # fmt: skip
