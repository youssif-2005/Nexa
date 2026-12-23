"""Content Studio: generate posts, ads, reels and hashtag sets through the AI layer; keep the library."""

import re
from datetime import timedelta

from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.core.brand_config import TOPIC_IDEAS
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import utcnow
from app.db.scoped import get_scoped, scoped
from app.models import AiCache, ContentGeneration, ContentItem
from app.services.brand import get_brand_kit, get_business

KIND_TASK = {"post": "content_post", "ad": "content_ad", "reel": "content_reel", "hashtags": "content_hashtags"}
HASHTAG_COUNT = {"instagram": 6, "facebook": 3, "telegram": 2}
FREE_REGENERATIONS = 6  # per generation; one card at a time
IDEAS_TTL = timedelta(hours=12)


def to_tag(s: str) -> str:
    """Any phrase to a hashtag body (same rule as the frontend): no #, punctuation removed, spaces to _."""
    s = re.sub(r"[^\w\s]", "", s.strip().lstrip("#"))
    return re.sub(r"\s+", "_", s.strip())


def clean_tags(tags: list[str], limit: int) -> list[str]:
    out: list[str] = []
    for t in tags:
        tag = to_tag(t)
        if tag and tag not in out:
            out.append(tag)
    return out[:limit]


def _context(db: Session, workspace_id: str) -> tuple[dict | None, dict | None]:
    return get_brand_kit(db, workspace_id), get_business(db, workspace_id)


def _variants(kind: str, data, gen_id: str, start: int, brief: dict) -> list[dict]:
    limit = HASHTAG_COUNT[brief["platform"]]
    out = []
    if kind == "hashtags":
        for s in data.sets:
            out.append({"kind": kind, "headline": s.name.strip(), "text": "", "hashtags": clean_tags(s.hashtags, 8)})
    else:
        for v in data.variants:
            if kind == "post":
                out.append({"kind": kind, "text": v.text.strip(), "hashtags": clean_tags(v.hashtags, limit)})
            elif kind == "ad":
                out.append(
                    {"kind": kind, "headline": v.headline.strip(), "text": v.text.strip(), "cta": v.cta.strip(),
                     "hashtags": []}
                )  # fmt: skip
            else:
                out.append(
                    {"kind": kind, "headline": v.title.strip(), "hook": v.hook.strip(),
                     "scenes": [s.strip() for s in v.scenes], "durationSec": v.duration_sec,
                     "text": v.caption.strip(), "hashtags": clean_tags(v.hashtags, limit)}
                )  # fmt: skip
    for i, v in enumerate(out):
        v["id"] = f"{gen_id}-{start + i}"
    return out


def _run(db, ctx, brief: dict, count: int, avoid: list[str], charge: bool = True):
    brand, business = _context(db, ctx.wid)
    from app.services import style_defaults

    writing = style_defaults.writing_style(db, ctx.wid)
    return run_text(
        db,
        task=KIND_TASK[brief["kind"]],
        workspace_id=ctx.wid,
        user_id=ctx.user.id,
        inputs={
            "brief": brief,
            "brand": brand,
            "business": business,
            "language": brief["language"],
            "count": count,
            "avoid": avoid,
            "hashtag_count": style_defaults.hashtag_count(writing, HASHTAG_COUNT[brief["platform"]]),
            "writing_style": writing,
        },
        charge=charge,
    ).data


def generate(db: Session, ctx, brief: dict) -> list[dict]:
    """Three variants for the brief. Costs the kind's credits (reserved, refunded on failure)."""
    gen = ContentGeneration(
        id=new_id("cgn"), workspace_id=ctx.wid, created_by=ctx.user.id, kind=brief["kind"], brief=brief, variants=[]
    )
    data = _run(db, ctx, brief, 3, [])
    variants = _variants(brief["kind"], data, gen.id, 0, brief)
    if not variants:
        raise AppError("ai_unavailable", 503, {"lastError": "empty"})
    gen.variants = variants
    db.add(gen)
    db.commit()
    return variants


def _summary(v: dict) -> str:
    if v["kind"] == "hashtags":
        return f"{v.get('headline', '')}: " + " ".join(v["hashtags"])
    return " | ".join(x for x in (v.get("headline"), v.get("text")) if x)[:300]


def regenerate(db: Session, ctx, variant_id: str) -> dict:
    """A fresh take on one card, different from those on screen. Free up to FREE_REGENERATIONS per run."""
    gen_id = variant_id.rsplit("-", 1)[0]
    gen = get_scoped(db, ContentGeneration, ctx.wid, gen_id)
    current = [v for v in gen.variants if v["id"] == variant_id]
    if not current:
        raise AppError("not_found", 404)
    if gen.regenerations >= FREE_REGENERATIONS:
        raise AppError("limit", 429, {"freeRegenerations": FREE_REGENERATIONS})
    data = _run(db, ctx, gen.brief, 1, [_summary(v) for v in gen.variants], charge=False)
    start = 3 + gen.regenerations
    [fresh] = _variants(gen.kind, data, gen.id, start, gen.brief)[:1]
    gen.variants = [fresh if v["id"] == variant_id else v for v in gen.variants]
    gen.regenerations += 1
    db.commit()
    return fresh


# ---------- library ----------


def item_out(row: ContentItem) -> dict:
    out = {
        "id": row.id,
        "kind": row.kind,
        "text": row.text,
        "hashtags": row.hashtags or [],
        "brief": row.brief,
        "savedAt": row.saved_at,
    }
    for key, val in (
        ("headline", row.headline), ("cta", row.cta), ("hook", row.hook), ("scenes", row.scenes),
        ("durationSec", row.duration_sec),
    ):  # fmt: skip
        if val is not None:
            out[key] = val
    return out


def _apply(row: ContentItem, v: dict) -> None:
    row.kind = v.get("kind", row.kind)
    if "text" in v:
        row.text = v["text"]
    if "headline" in v:
        row.headline = v["headline"]
    if "cta" in v:
        row.cta = v["cta"]
    if "hook" in v:
        row.hook = v["hook"]
    if "scenes" in v:
        row.scenes = v["scenes"]
    if "durationSec" in v:
        row.duration_sec = v["durationSec"]
    if "hashtags" in v:
        row.hashtags = clean_tags(v["hashtags"] or [], 30)


def list_saved(db: Session, workspace_id: str) -> list[dict]:
    rows = db.scalars(
        scoped(ContentItem, workspace_id).where(ContentItem.deleted_at.is_(None)).order_by(ContentItem.saved_at.desc())
    )
    return [item_out(r) for r in rows]


def save(db: Session, ctx, variant: dict, brief: dict) -> dict:
    vid = variant.get("id") or ""
    gen_id = vid.rsplit("-", 1)[0] if "-" in vid else None
    if gen_id and db.scalar(scoped(ContentGeneration, ctx.wid).where(ContentGeneration.id == gen_id)) is None:
        gen_id = None  # not ours (or edited text only): keep the text, drop the link
    row = ContentItem(
        id=new_id("cit"), workspace_id=ctx.wid, brief=brief, generation_id=gen_id, created_by=ctx.user.id,
        saved_at=utcnow(), hashtags=[],
    )  # fmt: skip
    _apply(row, variant)
    db.add(row)
    db.commit()
    return item_out(row)


def update(db: Session, workspace_id: str, item_id: str, patch: dict) -> dict:
    row = get_scoped(db, ContentItem, workspace_id, item_id)
    if row.deleted_at is not None:
        raise AppError("not_found", 404)
    _apply(row, {k: v for k, v in patch.items() if k != "kind"})
    db.commit()
    return item_out(row)


def remove(db: Session, workspace_id: str, item_id: str) -> None:
    row = get_scoped(db, ContentItem, workspace_id, item_id)
    row.deleted_at = utcnow()  # soft delete so "undo" can restore it
    db.commit()


def restore(db: Session, workspace_id: str, item_id: str) -> dict:
    row = get_scoped(db, ContentItem, workspace_id, item_id)
    row.deleted_at = None
    db.commit()
    return item_out(row)


# ---------- free helpers ----------


def suggest_hashtags(db: Session, ctx, text: str) -> list[str]:
    brand, business = _context(db, ctx.wid)
    language = (brand or {}).get("language", "egyptian")
    data = run_text(
        db, task="hashtag_suggest", workspace_id=ctx.wid, user_id=ctx.user.id,
        inputs={"text": text, "brand": brand, "business": business, "language": language},
    ).data  # fmt: skip
    return clean_tags(data.hashtags, 5)


def ideas(db: Session, ctx) -> list[str]:
    """Three topic ideas, cached for a few hours; config ideas if the AI layer is unavailable."""
    brand, business = _context(db, ctx.wid)
    btype = (brand or {}).get("business_type") or (business or {}).get("type") or "other"
    now = utcnow()
    cached = db.scalar(scoped(AiCache, ctx.wid).where(AiCache.key == "content_ideas"))
    if cached and cached.expires_at > now:
        return cached.data
    try:
        data = run_text(
            db, task="content_ideas", workspace_id=ctx.wid, user_id=ctx.user.id,
            inputs={"brand": brand, "business": business, "language": (brand or {}).get("language", "egyptian")},
        ).data  # fmt: skip
        result = [i.strip() for i in data.ideas if i.strip()][:3]
    except AppError as e:
        if e.code not in ("ai_unavailable", "ai_refused", "spend_cap"):
            raise
        return TOPIC_IDEAS.get(btype, TOPIC_IDEAS["other"])
    if cached is None:
        cached = AiCache(id=new_id("acc"), workspace_id=ctx.wid, key="content_ideas", data=result, expires_at=now)
        db.add(cached)
    cached.data, cached.expires_at = result, now + IDEAS_TTL
    db.commit()
    return result
