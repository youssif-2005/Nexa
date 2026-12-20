"""Dev "email": messages are written as files to backend/outbox/ (decision C8).

Nothing is logged: a reset link is a secret, so it only lives in the outbox file.
"""

from datetime import UTC, datetime

from app.core.config import get_settings
from app.core.ids import new_id


def send(to: str, subject: str, body: str) -> str:
    folder = get_settings().outbox_dir
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    path = folder / f"{stamp}-{new_id('mail')}.txt"
    path.write_text(
        f"To: {to}\nSubject: {subject}\nDate: {datetime.now(UTC).isoformat()}\n\n{body}\n", encoding="utf-8"
    )
    return path.name
