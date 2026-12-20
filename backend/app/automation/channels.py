"""Channel adapters (AUTOMATION.md section 4). Telegram arrives in Phase 4b; until then publishing to it fails
with `not_connected` (no retries). Tests register a fake adapter with `set_adapter`."""

from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.orm import Session

from app.models import Post


class ChannelError(Exception):
    """A send that did not happen. retryable=False means trying again will not help."""

    def __init__(self, code: str, retryable: bool = True):
        super().__init__(code)
        self.code = code
        self.retryable = retryable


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
    return _overrides.get(platform) or NotConnected(platform)
