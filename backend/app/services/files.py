"""Uploads: type checked by content (magic bytes), size limits, safe storage paths."""

import hashlib
import io
import zipfile
from datetime import UTC, datetime
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.models import File

IMAGE_KINDS = {"png", "jpg", "webp"}
PURPOSE_KINDS: dict[str, set[str]] = {
    "logo": IMAGE_KINDS | {"svg"},
    "brand_material": IMAGE_KINDS | {"svg"},
    "image_upload": IMAGE_KINDS,
    "data": {"xlsx", "csv", "docx"},
    "style_screenshot": IMAGE_KINDS,  # a screenshot of a previous post (deleted after the owner confirms)
    "product_photo": IMAGE_KINDS,  # a real photo of the owner's product (never changed)
}
MIME = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
    "svg": "image/svg+xml",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "csv": "text/csv",
    "mp4": "video/mp4",
    "webm": "video/webm",
}


def sniff_kind(head: bytes, data: bytes) -> str | None:
    """What the bytes really are, whatever the file name says."""
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head.startswith(b"PK\x03\x04"):
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        except zipfile.BadZipFile:
            return None
        if any(n.startswith("xl/") for n in names):
            return "xlsx"
        if any(n.startswith("word/") for n in names):
            return "docx"
        return None
    if b"\x00" in data[:8192]:
        return None
    text = None
    for enc in ("utf-8-sig", "cp1256"):
        try:
            text = data[:65536].decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        return None
    stripped = text.lstrip()
    if stripped.startswith("<?xml") or stripped.startswith("<svg"):
        return "svg" if "<svg" in stripped[:2000] else None
    first_line = stripped.splitlines()[0] if stripped else ""
    if any(sep in first_line for sep in (",", ";", "\t")):
        return "csv"
    return None


def _max_bytes(purpose: str) -> int:
    s = get_settings()
    if purpose == "data":
        return s.max_data_file_mb * 1024 * 1024
    if purpose == "style_screenshot":
        return s.style_screenshot_max_mb * 1024 * 1024
    if purpose == "product_photo":
        return s.product_photo_max_mb * 1024 * 1024
    return s.max_image_mb * 1024 * 1024


async def save_upload(db: Session, upload: UploadFile, *, workspace_id: str, user_id: str, purpose: str) -> File:
    if purpose not in PURPOSE_KINDS:
        raise AppError("validation", 422, {"fields": {"purpose": "invalid"}})
    limit = _max_bytes(purpose)
    buf = io.BytesIO()
    while chunk := await upload.read(1024 * 256):
        buf.write(chunk)
        if buf.tell() > limit:
            raise AppError("file_too_large", 413, {"maxMb": limit // (1024 * 1024)})
    data = buf.getvalue()
    if not data:
        raise AppError("file_type", 415, {"reason": "empty"})
    kind = sniff_kind(data[:16], data)
    if kind is None or kind not in PURPOSE_KINDS[purpose]:
        raise AppError("file_type", 415, {"allowed": sorted(PURPOSE_KINDS[purpose])})

    file_id = new_id("fil")
    now = datetime.now(UTC)
    key = f"{workspace_id}/{now:%Y/%m}/{file_id}.{kind}"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

    name = Path(upload.filename or f"file.{kind}").name[:255]
    row = File(
        id=file_id,
        workspace_id=workspace_id,
        purpose=purpose,
        original_name=name,
        storage_key=key,
        mime=MIME[kind],
        kind=kind,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        # Data files are analyzed by the Data Analyst (the analyst page starts files left "analyzing").
        status="analyzing" if purpose == "data" else "ready",
        uploaded_by=user_id,
    )
    db.add(row)
    return row


def storage_path(key: str) -> Path:
    root = get_settings().storage_dir.resolve()
    path = (root / key).resolve()
    if root not in path.parents:
        raise AppError("not_found", 404)
    return path


# Files made or used inside a tool, not shown in the general file list.
HIDDEN_PURPOSES = ("generated_image", "style_screenshot", "style_crop", "product_photo", "product_cutout",
                   "product_mask", "reel_video")  # fmt: skip


def save_png(db: Session, *, workspace_id: str, user_id: str | None, purpose: str, data: bytes, name: str) -> File:
    """Stores PNG bytes made in code (crops, cutouts, masks). Not committed (the caller commits)."""
    fid = new_id("fil")
    key = f"{workspace_id}/{utcnow():%Y/%m}/{fid}.png"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    row = File(id=fid, workspace_id=workspace_id, purpose=purpose, original_name=name, storage_key=key,
               mime="image/png", kind="png", size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
               status="ready", uploaded_by=user_id)  # fmt: skip
    db.add(row)
    return row


def file_url(file_id: str) -> str:
    return f"/api/v1/files/{file_id}/content"
