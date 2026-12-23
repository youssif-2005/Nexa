"""Channel adapters (AUTOMATION.md section 4). Telegram is real since Phase 4b (app.telegram.service), Facebook
Pages since decision META-FB (app.facebook.service); other
platforms fail with `not_connected` (no retries). Tests can register a fake adapter with `set_adapter`."""

from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.orm import Session

from app.models import Post


class ChannelError(Exception):
    """A send that did not happen. retryable=False means trying again will not help."""

    def __init__(self, code: str, retryable: bool = True, retry_after: int | None = None):
        super().__init__(code)
        self.code = code
        self.retryable = retryable
        self.retry_after = retry_after  # seconds the platform asked us to wait (Telegram 429)


@dataclass
class PublishResult:
    external_id: str


class ChannelAdapter(Protocol):
    platform: str

    def publish(self, db: Session, post: Post) -> PublishResult: ...


class NotConnected:
    def __init__(self, platform: str):
        self.platform = platform

    def publish(self, db: Session, post: Post) -> PublishResult:
        raise ChannelError("not_connected", retryable=False)


_overrides: dict[str, ChannelAdapter] = {}


def set_adapter(platform: str, adapter: ChannelAdapter | None) -> None:
    if adapter is None:
        _overrides.pop(platform, None)
    else:
        _overrides[platform] = adapter


def adapter_for(platform: str) -> ChannelAdapter:
    if platform in _overrides:
        return _overrides[platform]
    if platform == "telegram":
        from app.telegram.service import TelegramAdapter

        return TelegramAdapter()
    if platform == "facebook":
        from app.facebook.service import FacebookAdapter

        return FacebookAdapter()
    return NotConnected(platform)
