"""Data Analyst (Phase 3c): upload, safe parse, stats in code, model writes the words.

Prompt-injection guard (decision P3C-INJECTION): file text reaches a model only as JSON inside a
<data> block (Jinja `tojson` escapes < and >), and document excerpts have < and > removed, so file text
can never close the block. Spreadsheets send computed stats only, never rows. Sizes are logged, not content.
"""

import hashlib
import json
import logging
import re
import shutil
from datetime import UTC, datetime
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.analyst import DataFileError, compute, parse
from app.analyst.compute import STEADY
from app.analyst.detect import ROLES, apply_model_map, detect
from app.analyst.values import normalize_header
from app.core.errors import AppError
from app.core.ids import new_id
from app.db.scoped import get_scoped, scoped
from app.models import DataAnalysis, File
from app.services.brand import get_brand_kit
from app.services.files import file_url, save_upload, storage_path

log = logging.getLogger("nexa.analyst")
SAMPLE = Path(__file__).resolve().parent.parent / "assets" / "samples" / "ben-w-hekaya-sales.xlsx"
DOC_EXCERPT_CHARS = 12_000
AI_FALLBACK_ERRORS = {"ai_unavailable", "ai_refused", "spend_cap"}


# ---------- Files ----------


def file_out(f: File) -> dict:
    return {
        "id": f.id, "name": f.original_name, "sizeBytes": f.size_bytes, "kind": f.kind, "status": f.status,
        "uploadedAt": f.created_at.replace(tzinfo=f.created_at.tzinfo or UTC).isoformat(),
        "failReason": f.fail_reason, "url": file_url(f.id),
    }  # fmt: skip


def list_files(db: Session, wid: str) -> list[dict]:
    q = scoped(File, wid).where(File.purpose == "data", File.deleted_at.is_(None)).order_by(File.created_at.desc())
    rows = list(db.scalars(q))
    analyzed = set(db.scalars(scoped(DataAnalysis, wid).with_only_columns(DataAnalysis.file_id)))
    out = []
    for f in rows:
        item = file_out(f)
        if f.status == "ready" and f.id not in analyzed:
            item["status"] = "analyzing"  # stored before the analyst existed (e.g. from onboarding)
        out.append(item)
    return out


async def upload(db: Session, upload_file: UploadFile, wid: str, uid: str) -> dict:
    try:
        parse.refuse_macro_name(upload_file.filename or "")
        row = await save_upload(db, upload_file, workspace_id=wid, user_id=uid, purpose="data")
    except DataFileError as e:
        raise AppError("data_file", 422, {"reason": e.reason}) from None
    except AppError as e:
        if e.code == "file_too_large":
            raise AppError("data_file", 413, {"reason": "too_big"}) from None
        if e.code == "file_type":
            reason = "empty" if (e.details or {}).get("reason") == "empty" else "corrupted"
            raise AppError("data_file", 415, {"reason": reason}) from None
        raise
    row.status = "analyzing"
    db.commit()
    return file_out(row)


def add_sample(db: Session, wid: str, uid: str) -> dict:
    data = Path(SAMPLE).read_bytes()
    fid = new_id("fil")
    now = datetime.now(UTC)
    key = f"{wid}/{now:%Y/%m}/{fid}.xlsx"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SAMPLE, path)
    row = File(
        id=fid, workspace_id=wid, purpose="data", original_name="مبيعات-تجريبية.xlsx", storage_key=key,
        mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind="xlsx",
        size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), status="analyzing", uploaded_by=uid,
    )  # fmt: skip
    db.add(row)
    db.commit()
    return file_out(row)


def _data_file(db: Session, wid: str, file_id: str) -> File:
    f = get_scoped(db, File, wid, file_id)
    if f.deleted_at or f.purpose != "data":
        raise AppError("not_found", 404)
    return f


# ---------- Analysis ----------


def _ai(db, task, wid, uid, inputs) -> tuple[dict | None, str | None]:
    """Model call that never breaks the analysis: on failure the screen falls back to template text."""
    size = len(json.dumps(inputs, ensure_ascii=False, default=str).encode())
    log.info("analyst task=%s sending %d bytes of computed data", task, size)
    try:
        res = run_text(db, task=task, workspace_id=wid, user_id=uid, inputs=inputs)
    except AppError as e:
        if e.code in AI_FALLBACK_ERRORS:
            log.warning("analyst task=%s fell back to template text: %s", task, e.code)
            return None, None
        raise
    return res.data.model_dump(), res.model


def _language(db, wid) -> dict:
    brand = get_brand_kit(db, wid)
    return {"brand": brand, "language": (brand or {}).get("language", "egyptian")}


PERCENT_KEYS = {"share", "growth", "growth_last_month"}
DAY_KEYS = {"day", "busiest_weekday_sun0"}
WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
WEEKDAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]


def readable(v, key: str = "", language: str = "egyptian", commas: bool = False):
    """Facts as the model should quote them: day names in the owner's language, shares and growth as "24.2%",
    money and counts without ".0" (commas: 12,345 instead of 12345)."""
    if isinstance(v, dict):
        return {k: readable(x, k, language, commas) for k, x in v.items()}
    if isinstance(v, list):
        return [readable(x, key, language, commas) for x in v]
    if key in DAY_KEYS and isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 6:
        return (WEEKDAYS if language == "english" else WEEKDAYS_AR)[v]
    if isinstance(v, float) and not isinstance(v, bool):
        if key in PERCENT_KEYS:
            return f"{v * 100:.1f}%"
        v = int(round(v)) if abs(v - round(v)) < 0.005 or abs(v) >= 100 else round(v, 2)
    if commas and isinstance(v, int) and not isinstance(v, bool) and abs(v) >= 1000:
        return f"{v:,}"
    return v


def quoted(facts: dict, lang: dict) -> dict:
    return readable(facts, language=lang["language"], commas=True)


def safe_text(s: str) -> str:
    """Document text for a <data> block: no angle brackets (cannot close the block), no control chars."""
    s = re.sub(r"[<>]", " ", s)
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", s)


def analyze(db: Session, wid: str, uid: str, file_id: str) -> dict:
    f = _data_file(db, wid, file_id)
    f.status, f.fail_reason = "analyzing", None
    old = db.scalar(select(DataAnalysis).where(DataAnalysis.file_id == f.id))
    if old:
        db.delete(old)
    db.commit()
    try:
        data = storage_path(f.storage_key).read_bytes()
        screen, facts, summary, model = _run(db, wid, uid, f, data)
    except DataFileError as e:
        log.info("analyst file=%s refused: %s", f.id, e)
        f.status, f.fail_reason = "failed", e.reason
        db.commit()
        return file_out(f)
    db.add(DataAnalysis(
        id=new_id("dan"), workspace_id=wid, file_id=f.id, kind=screen["kind"], result=screen, facts=facts,
        summary_text=summary, model=model,
    ))  # fmt: skip
    f.status = "ready"
    db.commit()
    return file_out(f)


def _run(db, wid, uid, f: File, data: bytes):
    lang = _language(db, wid)
    if f.kind == "docx":
        doc = parse.parse_docx(data)
        screen, facts = compute.document(doc)
        excerpt = safe_text(doc.text[:DOC_EXCERPT_CHARS])
        out, model = _ai(db, "doc_findings", wid, uid, {**lang, "facts": facts, "excerpt": excerpt})
        if out:
            if out.get("praise"):
                screen["insights"].append(
                    {"kind": "doc_praise", "tone": "positive", "params": {"topic": out["praise"]}}
                )
            if out.get("request"):
                screen["insights"].append(
                    {"kind": "doc_request", "tone": "attention", "params": {"request": out["request"]}}
                )
            screen["findings"] = out.get("findings") or []
            facts = {
                **facts,
                "praise": out.get("praise"),
                "request": out.get("request"),
                "findings": screen["findings"],
            }
        return screen, facts, out["summary"] if out else None, model

    sheets = parse.parse_xlsx(data) if f.kind == "xlsx" else parse.parse_csv(data)
    best = None
    for sheet in sheets:
        det = detect(sheet)
        if det.is_sales:
            best = (sheet, det)
            break
        best = best or (sheet, det)
    sheet, det = best
    if not det.is_sales and det.unsure:
        columns = [p.for_model() for p in det.profiles]
        out, _ = _ai(db, "data_column_map", wid, uid, {**lang, "columns": columns})
        if out:
            det = apply_model_map(det, {c["role"]: c["column_index"] for c in out["columns"] if c["role"] in ROLES})
    screen, facts = compute.sales(sheet, det) if det.is_sales else ({}, {})
    if not screen:
        screen, facts = compute.table(sheet, det)
    screen["sheets"] = len(sheets)
    out, model = _ai(db, "data_summary", wid, uid, {**lang, "facts": quoted(facts, lang)})
    return screen, facts, out["summary"] if out else None, model


def get_analysis(db: Session, wid: str, file_id: str) -> dict:
    f = _data_file(db, wid, file_id)
    a = db.scalar(scoped(DataAnalysis, wid).where(DataAnalysis.file_id == f.id))
    if f.status != "ready" or a is None:
        raise AppError("not_ready", 409, {"status": f.status})
    return {"fileId": f.id, **a.result, "summaryText": a.summary_text}


# ---------- Q&A: computed in code, the model writes the sentence ----------

INTENT_RULES: list[tuple[str, re.Pattern]] = [
    ("low_product", re.compile(r"أقل|اقل|ضعيف|مش بيتباع|least|worst|lowest|weak", re.I)),
    ("best_day", re.compile(r"يوم|إمتى|امتى|وقت|أيام|ايام|when|day|time|busiest", re.I)),
    ("growth", re.compile(r"شهور|شهر|نمو|زيادة|زياده|زاد|اتغير|month|growth|grow|trend|compare", re.I)),
    ("top_product", re.compile(r"منتج|بيتباع|أكتر|اكتر|مبيع|الإيراد|الايراد|product|sell|best|top|most|revenue", re.I)),
]


def detect_intent(q: str) -> str:
    return next((intent for intent, rx in INTENT_RULES if rx.search(q)), "unknown")


def compute_answer(kind: str, result: dict, facts: dict, question: str) -> tuple[str, dict, str | None]:
    """(intent, params, attachment). Everything here is arithmetic on the stored analysis."""
    if kind == "document":
        return "document", {"responses": result["document"]["responses"], "topic": facts.get("praise") or "",
                            "request": facts.get("request") or ""}, None  # fmt: skip
    if kind == "table":
        q = normalize_header(question)
        col = next(
            (c for c in result["table"]["columns"] if normalize_header(c["name"]) and normalize_header(c["name"]) in q),
            None,
        )
        return "unknown", ({"column": col} if col else {}), None
    intent = detect_intent(question)
    m, products = result["metrics"], result["byProduct"]
    total = m["revenue"] or 1
    if intent == "top_product":
        p = products[0]
        return (
            intent,
            {
                "product": p["product"],
                "units": p["units"],
                "revenue": p["revenue"],
                "share": round(p["revenue"] / total, 4),
            },
            "products",
        )
    if intent == "low_product" and len(products) > 1:
        p = products[-1]
        return intent, {"product": p["product"], "share": round(p["revenue"] / total, 4)}, "table"
    if intent == "best_day" and result.get("byWeekday"):
        best = max(result["byWeekday"], key=lambda d: d["orders"])
        return intent, {"day": best["day"], "orders": best["orders"]}, "weekdays"
    if intent == "growth" and len(result.get("byMonth") or []) >= 2:
        g = m["growth"]
        return (
            ("growth" if g >= 0 else "decline"),
            {"growth": abs(g), "revenue": result["byMonth"][-1]["revenue"]},
            "months",
        )
    return "unknown", {}, None


def spelled_out(intent: str, params: dict) -> dict:
    """The month's change with its direction in words. "decline" next to "growth: 0.3%" was read as an increase."""
    if intent not in ("growth", "decline"):
        return params
    rest = {k: v for k, v in params.items() if k != "growth"}
    direction = "up" if intent == "growth" else "down"
    if params["growth"] < STEADY:
        return {"sales_vs_last_month": "about the same (changed by less than 1%)", **rest}
    return {"sales_vs_last_month": direction, "share": params["growth"], **rest}


def ask(db: Session, wid: str, uid: str, file_id: str, question: str) -> dict:
    f = _data_file(db, wid, file_id)
    a = db.scalar(scoped(DataAnalysis, wid).where(DataAnalysis.file_id == f.id))
    if f.status != "ready" or a is None:
        raise AppError("not_ready", 409, {"status": f.status})
    intent, params, attachment = compute_answer(a.kind, a.result, a.facts, question)
    lang = _language(db, wid)
    answer_facts = quoted(spelled_out(intent, params), lang)
    asked = {"question": question, "intent": intent, "answer": answer_facts, "facts": quoted(a.facts, lang)}
    out, _ = _ai(db, "data_question", wid, uid, {**lang, **asked})
    answer = {"intent": intent, "params": {k: v for k, v in params.items() if isinstance(v, str | int | float)}}
    if attachment:
        answer["attachment"] = attachment
    if out:
        answer["text"] = out["text"]
    return answer
