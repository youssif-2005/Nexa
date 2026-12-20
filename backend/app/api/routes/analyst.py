"""Data Analyst API (Phase 3c)."""

from fastapi import APIRouter, Depends, UploadFile
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.core import ratelimit
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import analyst

router = APIRouter(prefix="/analyst", tags=["analyst"], dependencies=[Depends(csrf_guard)])
ANALYZE_PER_MINUTE = 10
QUESTIONS_PER_MINUTE = 20  # questions cost no credits, so they are rate-limited


class AskIn(CamelModel):
    question: str = Field(min_length=1, max_length=500)


@router.get("/files")
def list_files(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return analyst.list_files(db, ctx.wid)


@router.post("/files", status_code=201)
async def upload(file: UploadFile, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return await analyst.upload(db, file, ctx.wid, ctx.user.id)


@router.post("/sample", status_code=201)
def sample(ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return analyst.add_sample(db, ctx.wid, ctx.user.id)


@router.post("/files/{file_id}/analyze")
def analyze(file_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    ratelimit.check(f"analyze:{ctx.wid}", ANALYZE_PER_MINUTE, 60)
    return analyst.analyze(db, ctx.wid, ctx.user.id, file_id)


@router.get("/files/{file_id}/analysis")
def analysis(file_id: str, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return analyst.get_analysis(db, ctx.wid, file_id)


@router.post("/files/{file_id}/ask")
def ask(file_id: str, body: AskIn, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    ratelimit.check(f"free-ai:{ctx.wid}", QUESTIONS_PER_MINUTE, 60)
    return analyst.ask(db, ctx.wid, ctx.user.id, file_id, body.question)
