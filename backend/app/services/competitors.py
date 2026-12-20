"""Competitors (Phase 3d-1): built only from text the owner pastes. No scraping: `link` is stored and shown,
never fetched. Unknown profile fields stay null ("not enough info"). The SWOT may only use what was provided
and says when the data is thin (decisions P3D-PASTE, P3D-SWOT)."""

import logging
import re
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.db.scoped import get_scoped, scoped
from app.models import CompetitorAnalysisRow, CompetitorRow, DataAnalysis
from app.services.analyst import safe_text
from app.services.brand import get_brand_kit, get_business

log = logging.getLogger("nexa.competitors")
PROFILE_KEYS = {"products": "products", "price_level": "priceLevel", "posts_per_week": "postsPerWeek",
                "themes": "themes", "strengths": "strengths"}  # fmt: skip
EMPTY = {k: None for k in PROFILE_KEYS}


def _iso(d: datetime) -> str:
    return (d if d.tzinfo else d.replace(tzinfo=UTC)).isoformat()


def clean_profile(p: dict) -> dict:
    """Snake-case profile with empty lists and blank strings turned into null."""
    out = {}
    for k in PROFILE_KEYS:
        v = p.get(k)
        if isinstance(v, list):
            v = [str(x).strip()[:80] for x in v if str(x).strip()] or None
        out[k] = v
    return out


def profile_out(p: dict) -> dict:
    return {camel: p.get(k) for k, camel in PROFILE_KEYS.items()}


def filled_fields(p: dict) -> int:
    return sum(1 for k in PROFILE_KEYS if p.get(k) not in (None, []))


def out(c: CompetitorRow) -> dict:
    return {
        "id": c.id, "name": c.name, "link": c.link, "pastedText": c.pasted_text or "",
        "profile": profile_out(c.profile), "addedAt": _iso(c.added_at),
    }  # fmt: skip


def _active(db: Session, wid: str) -> list[CompetitorRow]:
    q = scoped(CompetitorRow, wid).where(CompetitorRow.deleted_at.is_(None)).order_by(CompetitorRow.added_at)
    return list(db.scalars(q))


def list_competitors(db: Session, wid: str) -> list[dict]:
    rows = _active(db, wid)
    if not rows and db.scalar(scoped(CompetitorRow, wid).limit(1)) is None:
        # First visit: start from the names given in onboarding (empty profiles until text is pasted).
        names = [n.strip()[:120] for n in (get_business(db, wid) or {}).get("competitors", []) if n.strip()]
        for name in list(dict.fromkeys(names))[: get_settings().max_competitors]:
            db.add(CompetitorRow(id=new_id("cmp"), workspace_id=wid, name=name, profile=dict(EMPTY)))
        db.commit()
        rows = _active(db, wid)
    return [out(c) for c in rows]


def _check_paste(text: str | None) -> str | None:
    if text is None:
        return None
    text = text.strip()
    limit = get_settings().competitor_paste_max_chars
    if len(text) > limit:
        raise AppError("validation", 422, {"fields": {"pastedText": "too_long"}, "max": limit})
    return text or None


def _check_link(link: str | None) -> str | None:
    if not link:
        return None
    link = link.strip()
    if not re.match(r"^https?://[^\s<>\"']+$", link, re.I) or len(link) > 300:
        raise AppError("validation", 422, {"fields": {"link": "invalid"}})
    return link


def _extract(db: Session, wid: str, uid: str, name: str, text: str | None) -> dict:
    if not text:
        return dict(EMPTY)
    brand = get_brand_kit(db, wid)
    log.info("competitor profile: sending %d characters of pasted text", len(text))
    res = run_text(db, task="competitor_profile", workspace_id=wid, user_id=uid, inputs={
        "brand": brand, "business": get_business(db, wid), "language": (brand or {}).get("language", "egyptian"),
        "name": name, "text": safe_text(text),
    })  # fmt: skip
    return clean_profile(res.data.model_dump())


def add(db: Session, wid: str, uid: str, name: str, link: str | None, pasted_text: str | None) -> dict:
    name = re.sub(r"\s+", " ", name).strip()[:120]
    if not name:
        raise AppError("validation", 422, {"fields": {"name": "required"}})
    link, text = _check_link(link), _check_paste(pasted_text)
    rows = _active(db, wid)
    if len(rows) >= get_settings().max_competitors:
        raise AppError("limit", 409, {"max": get_settings().max_competitors})
    if any(c.name.casefold() == name.casefold() for c in rows):
        raise AppError("duplicate", 409)
    profile = _extract(db, wid, uid, name, text)
    row = CompetitorRow(id=new_id("cmp"), workspace_id=wid, name=name, link=link, pasted_text=text, profile=profile)
    db.add(row)
    db.commit()
    return out(row)


def update_text(db: Session, wid: str, uid: str, cid: str, pasted_text: str) -> dict:
    row = get_scoped(db, CompetitorRow, wid, cid)
    if row.deleted_at:
        raise AppError("not_found", 404)
    text = _check_paste(pasted_text)
    row.profile = _extract(db, wid, uid, row.name, text)
    row.pasted_text = text
    db.commit()
    return out(row)


def remove(db: Session, wid: str, cid: str) -> None:
    row = get_scoped(db, CompetitorRow, wid, cid)
    row.deleted_at = datetime.now(UTC)
    db.commit()


def restore(db: Session, wid: str, cid: str) -> dict:
    row = get_scoped(db, CompetitorRow, wid, cid)
    if row.deleted_at is not None:
        if len(_active(db, wid)) >= get_settings().max_competitors:
            raise AppError("limit", 409, {"max": get_settings().max_competitors})
        row.deleted_at = None
        db.commit()
    return out(row)


# ---------- Analysis ----------


def you_profile(db: Session, wid: str) -> dict:
    """This business, from real data only: top products from the latest analyzed sales sheet. Everything
    else is unknown until there is data for it (posting frequency arrives with the scheduler, Phase 4)."""
    latest = db.scalar(
        scoped(DataAnalysis, wid).where(DataAnalysis.kind == "sales").order_by(DataAnalysis.created_at.desc()).limit(1)
    )
    products = [p["name"] for p in (latest.facts.get("top_products") or [])][:5] if latest else []
    return {**EMPTY, "products": products or None}


def analysis_out(a: CompetitorAnalysisRow) -> dict:
    return {
        "updatedAt": _iso(a.created_at), "covered": a.covered, "you": profile_out(a.you), "swot": a.swot,
        "recommendations": a.recommendations, "limitedData": a.limited_data, "note": a.note or None,
    }  # fmt: skip


def get_analysis(db: Session, wid: str) -> dict | None:
    a = db.scalar(scoped(CompetitorAnalysisRow, wid).order_by(CompetitorAnalysisRow.created_at.desc()).limit(1))
    return analysis_out(a) if a else None


def _action(r: dict) -> dict:
    tool, topic = r["tool"], (r.get("topic") or r["title"])[:120]
    if tool == "content":
        return {"tool": "content", "kind": r.get("content_kind") or "post", "topic": topic}
    if tool == "images":
        return {"tool": "images", "prompt": topic}
    return {"tool": tool}


def analyze(db: Session, wid: str, uid: str) -> dict:
    rows = _active(db, wid)
    if not rows:
        raise AppError("validation", 422, {"fields": {"competitors": "required"}})
    you = you_profile(db, wid)
    comps = [{"name": c.name, "profile": c.profile, "has_pasted_text": bool(c.pasted_text)} for c in rows]
    filled = {"this_business": filled_fields(you), "competitors": sum(filled_fields(c.profile) for c in rows)}
    brand = get_brand_kit(db, wid)
    res = run_text(db, task="competitor_analysis", workspace_id=wid, user_id=uid, inputs={
        "brand": brand, "business": get_business(db, wid), "language": (brand or {}).get("language", "egyptian"),
        "you": you, "competitors": comps, "filled_facts": filled,
    })  # fmt: skip
    data = res.data.model_dump()
    # Thin in code too: no pasted facts about any competitor means the model's view cannot be firm.
    limited = bool(data["limited_data"]) or filled["competitors"] == 0
    note = data.get("note") or ""
    row = CompetitorAnalysisRow(
        id=new_id("cma"), workspace_id=wid, covered=[c.id for c in rows], you=you, swot=data["swot"],
        recommendations=[
            {"id": f"r{i + 1}", "title": r["title"], "why": r["why"], "action": _action(r)}
            for i, r in enumerate(data["recommendations"])
        ],
        limited_data=limited, note=note, model=res.model,
    )  # fmt: skip
    db.add(row)
    db.commit()
    return analysis_out(row)
