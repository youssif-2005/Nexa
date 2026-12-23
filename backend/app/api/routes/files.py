from fastapi import APIRouter, Depends, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core.errors import AppError
from app.core.security import utcnow
from app.db.scoped import get_scoped, scoped
from app.db.session import get_db
from app.models import File
from app.schemas import UploadedFileOut
from app.services.files import file_url, save_upload, storage_path

router = APIRouter(prefix="/files", tags=["files"], dependencies=[Depends(csrf_guard)])


def out(f: File) -> UploadedFileOut:
    return UploadedFileOut(
        id=f.id,
        name=f.original_name,
        size_bytes=f.size_bytes,
        kind=f.kind,
        status=f.status,
        uploaded_at=f.created_at,
        fail_reason=f.fail_reason,
        url=file_url(f.id),
    )


@router.post("", response_model=UploadedFileOut, status_code=201)
async def upload(file: UploadFile, purpose: str = Form(...), ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    row = await save_upload(db, file, workspace_id=ctx.wid, user_id=ctx.user.id, purpose=purpose)
    db.commit()
    return out(row)


@router.get("", response_model=list[UploadedFileOut])
def list_files(purpose: str | None = None, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    q = scoped(File, ctx.wid).where(File.deleted_at.is_(None)).order_by(File.created_at.desc())
    if purpose:
        q = q.where(File.purpose == purpose)
    else:
        # Image Studio files are listed by /images, style screenshots and crops by /brand/style
        q = q.where(File.purpose.not_in(("generated_image", "style_screenshot", "style_crop")))
    return [out(f) for f in db.scalars(q)]


@router.get("/{file_id}", response_model=UploadedFileOut)
def get_file(file_id: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    f = get_scoped(db, File, ctx.wid, file_id)
    if f.deleted_at:
        raise AppError("not_found", 404)
    return out(f)


@router.get("/{file_id}/content")
def file_content(file_id: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    f = get_scoped(db, File, ctx.wid, file_id)
    headers = {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"}
    if f.kind == "svg":
        # A script inside an SVG must never run, even if the URL is opened directly.
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    inline = f.kind in ("png", "jpg", "webp", "svg")
    return FileResponse(
        storage_path(f.storage_key),
        media_type=f.mime,
        headers=headers,
        filename=f.original_name,
        content_disposition_type="inline" if inline else "attachment",
    )


@router.delete("/{file_id}")
def delete_file(file_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    f = get_scoped(db, File, ctx.wid, file_id)
    f.deleted_at = utcnow()  # the blob is removed later by cleanup_old_files (Phase 4)
    db.commit()
    return {"ok": True}
