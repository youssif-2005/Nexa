"""Reel videos: a saved reel idea -> one short vertical clip, made in the background.

start: checks -> credits reserved -> a job is queued. The worker's video thread runs `make`: the script becomes
English directions (free text task), the provider makes the clip, the file is stored and the owner is told.
Any failure gives the credits back. A clip is never retried by itself, because a second try could be paid twice.
"""

import hashlib
import io
import logging
import time
from datetime import timedelta

from PIL import Image, ImageOps
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.ai.service import run_text
from app.automation import jobs
from app.core.brand_config import STYLE_PALETTES
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.db.scoped import get_scoped, scoped
from app.images import kinds
from app.models import AiCall, ContentItem, File, ReelVideo
from app.services import credits, products, video_plan
from app.services.brand import get_brand_kit, get_business
from app.services.files import MIME, file_url, storage_path
from app.services.notify import notify
from app.videos.providers import VideoJob, get_video_provider

log = logging.getLogger("nexa.videos")
TASK = "reel_video"
ACTIVE = ("queued", "generating")
MAX_ACTIVE = 2  # per workspace, so one business cannot hold the queue
GIVE_UP = timedelta(minutes=30)  # longer than the job lease: whatever still runs then is lost
REF_SIDE = 1280
LIBRARY = "/app/content?view=library"

RULES = (
    "One vertical 9:16 video. Photorealistic, natural motion, correct hands and physics. "
    "No written words, captions, letters, logos or watermarks added anywhere. No speech, no voice-over, no singing."
)


def price(seconds: int) -> int:
    """Credits for a clip. The sample provider is free: it makes no real video."""
    provider = get_video_provider()
    if provider.demo:
        return 0
    prices = aicfg._raw()[1].get("video_tasks") or {}
    if provider.own_pictures:
        return int(prices.get("standard_video", {}).get("credits", 2))
    return int(prices.get(TASK, {}).get("credits_per_second", 1) * seconds)


def options() -> dict:
    p = get_video_provider()
    lengths = [{"seconds": s, "credits": price(s)} for s in p.seconds]
    return {"demo": p.demo, "standard": p.own_pictures, "lengths": lengths}


def out(row: ReelVideo) -> dict:
    return {
        "id": row.id,
        "contentId": row.content_id,
        "status": row.status,
        "seconds": row.seconds,
        "productId": row.product_id,
        "demo": row.provider == "fake",
        "error": row.error_code,
        "url": file_url(row.file_id) if row.file_id else None,
        "createdAt": row.created_at,
    }


def _close(db: Session, row: ReelVideo, status: str, **values) -> bool:
    """Ends a video once: a row that already ended (for example given up on) is left alone."""
    res = db.execute(
        update(ReelVideo)
        .where(ReelVideo.id == row.id, ReelVideo.status.in_(ACTIVE))
        .values(status=status, finished_at=utcnow(), **values)
        .execution_options(synchronize_session=False)
    )
    db.commit()
    db.refresh(row)
    return res.rowcount == 1


def _fail(db: Session, row: ReelVideo, code: str, tell: bool = True) -> None:
    if not _close(db, row, "failed", error_code=code[:30]):
        return
    credits.refund(db, row.workspace_id, row.reserve_id)
    if tell:
        notify(db, row.workspace_id, "video_failed", {"title": row.script["title"]}, LIBRARY,
               dedupe_key=f"video:{row.id}")  # fmt: skip


def _give_up_old(db: Session, workspace_id: str) -> None:
    old = scoped(ReelVideo, workspace_id).where(ReelVideo.status.in_(ACTIVE), ReelVideo.created_at < utcnow() - GIVE_UP)
    for row in db.scalars(old).all():
        _fail(db, row, "timeout", tell=False)


def list_videos(db: Session, workspace_id: str) -> list[dict]:
    _give_up_old(db, workspace_id)
    return [out(r) for r in db.scalars(scoped(ReelVideo, workspace_id).order_by(ReelVideo.created_at.desc()))]


def start(db: Session, ctx, content_id: str, seconds: int, product_id: str | None) -> dict:
    item = get_scoped(db, ContentItem, ctx.wid, content_id)
    if item.deleted_at is not None:
        raise AppError("not_found", 404)
    provider = get_video_provider()
    if item.kind != "reel" or seconds not in provider.seconds:
        raise AppError("validation", 422, {"fields": {"seconds" if item.kind == "reel" else "contentId": "invalid"}})
    if product_id:
        products.product_row(db, ctx.wid, product_id)
    _give_up_old(db, ctx.wid)
    active = db.scalars(scoped(ReelVideo, ctx.wid).where(ReelVideo.status.in_(ACTIVE))).all()
    if len(active) >= MAX_ACTIVE or any(v.content_id == item.id for v in active):
        raise AppError("video_busy", 409)
    credits.check_caps(db, ctx.wid)
    _check_budget(db, ctx.wid, provider.usd_per_second * (seconds + sum(v.seconds for v in active)))
    reserve_id = credits.reserve(db, ctx.wid, price(seconds), TASK)
    try:
        row = ReelVideo(
            id=new_id("vid"), workspace_id=ctx.wid, content_id=item.id, product_id=product_id, seconds=seconds,
            script={"title": item.headline or item.brief.get("topic", ""), "hook": item.hook or "",
                    "scenes": item.scenes or [], "caption": item.text or "", "cta": item.cta or "",
                    "language": (item.brief or {}).get("language") or "egyptian"},
            status="queued", provider=provider.name, reserve_id=reserve_id, created_by=ctx.user.id,
            created_at=utcnow(),
        )  # fmt: skip
        db.add(row)
        db.flush()
        jobs.enqueue(db, TASK, ctx.wid, {"video_id": row.id}, dedupe_key=f"{TASK}:{row.id}")
        db.commit()
    except BaseException:
        db.rollback()
        credits.refund(db, ctx.wid, reserve_id)
        raise
    return out(row)


def _check_budget(db: Session, workspace_id: str, usd: float) -> None:
    """One clip can cost more than what is left of the monthly guard, so its price is checked before, not after."""
    from app.core.config import get_settings

    acct = credits.get_account(db, workspace_id)
    if acct.usd_cap_month > 0 and float(acct.usd_spent_month) + usd > float(acct.usd_cap_month):
        raise AppError("spend_cap", 402, {"scope": "workspace"})
    cap = get_settings().ai_global_usd_cap_month
    if cap > 0 and credits.global_spent_this_month(db) + usd > cap:
        raise AppError("spend_cap", 402, {"scope": "global"})


# ---------- in the worker ----------


def _product_refs(db: Session, row: ReelVideo, limit: int) -> tuple[str, str, tuple[bytes, ...]]:
    """The product's name, how to treat it, and its original photos (what it really looks like)."""
    product = products.product_row(db, row.workspace_id, row.product_id)
    refs = []
    photos = products._photos(db, row.workspace_id, product.id)
    for photo in photos[:limit]:
        f = get_scoped(db, File, row.workspace_id, photo.original_file_id)
        img = ImageOps.exif_transpose(Image.open(storage_path(f.storage_key))).convert("RGB")
        img.thumbnail((REF_SIDE, REF_SIDE))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=90)
        refs.append(buf.getvalue())
    business = get_business(db, row.workspace_id) or {}
    kind = kinds.infer(business.get("type"), product.category, product.name, photos[0].angle if photos else None)
    return product.name, kind.prompt_care if refs else "", tuple(refs)


def _directions(db: Session, row: ReelVideo, brand: dict, product: str | None, care: str) -> str:
    """The prompt for the video model. If no text model answers, the owner's own script is used as it is."""
    script = row.script
    try:
        data = run_text(
            db, task="reel_video_prompt", workspace_id=row.workspace_id, user_id=row.created_by,
            inputs={"script": script, "seconds": row.seconds, "max_shots": max(1, min(6, row.seconds // 2)),
                    "product": product, "brand": brand or None, "business": get_business(db, row.workspace_id),
                    "language": "english"},
        ).data  # fmt: skip
        shots, look, sound = [s.visual for s in data.shots], data.look, data.sound
    except AppError as e:
        if e.code not in ("ai_unavailable", "ai_refused"):
            raise
        shots = [s for s in (script["hook"], *script["scenes"]) if s] or [script["title"]]
        look, sound = "Warm, natural light, clean composition.", "Light background music and natural sounds."
    lines = "\n".join(f"Shot {i}: {s}" for i, s in enumerate(shots, 1))
    parts = [RULES, f"Length: {row.seconds} seconds, {len(shots)} shots in this order:", lines, look, f"Sound: {sound}"]
    return "\n".join([*parts, care] if care else parts)


def make(db: Session, video_id: str, workspace_id: str) -> None:
    row = db.scalar(scoped(ReelVideo, workspace_id).where(ReelVideo.id == video_id))
    if row is None or row.status not in ACTIVE:
        return
    if row.status == "generating":  # the worker stopped in the middle: never pay for the same clip twice
        _fail(db, row, "interrupted")
        return
    row.status = "generating"
    db.commit()
    try:
        _make(db, row)
    except AppError as e:
        db.rollback()
        log.warning("video %s failed: %s %s", row.id, e.code, (e.details or {}).get("lastError", ""))
        _fail(db, row, e.code)
    except Exception:
        db.rollback()
        log.exception("video %s failed", row.id)
        _fail(db, row, "video_unavailable")


def _model_job(db: Session, row: ReelVideo, brand: dict, max_refs: int) -> VideoJob:
    """What an AI video model needs: English directions and photos of the real product."""
    product, care, refs = _product_refs(db, row, max_refs) if row.product_id else (None, "", ())
    colors = {k: (brand.get("colors") or {}).get(k) or v for k, v in STYLE_PALETTES["minimal"].items()}
    return VideoJob(
        prompt=_directions(db, row, brand, product, care), seconds=row.seconds, colors=colors, refs=refs,
        scenes=tuple(s for s in (row.script["hook"], *row.script["scenes"]) if s),
    )  # fmt: skip


def _make(db: Session, row: ReelVideo) -> None:
    wid = row.workspace_id
    provider = get_video_provider()
    credits.check_caps(db, wid)
    brand = get_brand_kit(db, wid) or {}
    if provider.own_pictures:
        job = video_plan.build(db, row, brand)
    else:
        job = _model_job(db, row, brand, provider.max_refs)
    started = time.monotonic()
    try:
        clip = provider.generate(job)
    except Exception as e:
        reason = f"{e.code}:{(e.details or {}).get('lastError', '')}" if isinstance(e, AppError) else type(e).__name__
        _log_call(db, row, provider.name, provider.model, started, 0, reason[:30])
        raise
    call = _log_call(db, row, provider.name, clip.model, started, clip.cost_usd, None)

    fid = new_id("fil")
    key = f"{wid}/{utcnow():%Y/%m}/{fid}.{clip.kind}"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(clip.data)
    db.add(File(
        id=fid, workspace_id=wid, purpose=TASK, original_name=f"minta-reel-{row.id[-6:]}.{clip.kind}", storage_key=key,
        mime=MIME[clip.kind], kind=clip.kind, size_bytes=len(clip.data), status="ready", uploaded_by=row.created_by,
        sha256=hashlib.sha256(clip.data).hexdigest(),
    ))  # fmt: skip
    db.commit()
    if _close(db, row, "ready", file_id=fid, model=clip.model):
        credits.commit(db, wid, row.reserve_id, call.id)
        notify(db, wid, "video_ready", {"title": row.script["title"]}, LIBRARY, dedupe_key=f"video:{row.id}")


def _log_call(db, row: ReelVideo, provider: str, model: str, started: float, cost: float, error: str | None) -> AiCall:
    call = AiCall(
        id=new_id("aic"), workspace_id=row.workspace_id, user_id=row.created_by, task=TASK, provider=provider,
        model=model[:80], prompt_version="reel_video/v1", attempt=1, cost_usd=cost,
        latency_ms=int((time.monotonic() - started) * 1000), ok=error is None, error_code=error,
    )  # fmt: skip
    db.add(call)
    db.commit()
    credits.add_usd(db, row.workspace_id, cost)
    return call
