"""MINTA Assistant (Phase 3d-2). Decisions P3D-ASSIST-*.

- Context is computed in code: Brand Kit and business profile (system prompt), the latest analyst stats
  (computed facts only, never rows), the latest competitor analysis. All of it goes to the model as JSON
  inside <data> blocks, with the chat history (last N messages, each shortened).
- Numbers: chart cards are filled by code from the stored stats; the model only names the chart. Every
  number in the reply text is checked against the numbers in the context, the history and the question;
  a reply with an unknown number is asked for once more, then replaced by a safe answer.
- 0 credits, but each call counts toward the workspace and global USD caps (run_text), and is rate-limited.
"""

import logging
import re
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.analyst.values import ARABIC_DIGITS
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.db.scoped import get_scoped, scoped
from app.models import AssistantConversation, AssistantMessage, CompetitorAnalysisRow, CompetitorRow, DataAnalysis, File
from app.services import chatbot
from app.services.analyst import WEEKDAYS, readable, safe_text
from app.services.brand import get_brand_kit, get_business
from app.services.posts import counts as post_counts

log = logging.getLogger("nexa.assistant")
REPAIR = "\nYour previous reply used numbers that are not in the data block ({numbers}). Use only numbers from the data, or say the data is missing."  # noqa: E501
SAFE_REPLY = {
    "ar": "مش متأكد من الرقم ده من البيانات اللي عندي، فمش هقول رقم مش موجود. افتح محلل البيانات تشوف الأرقام بالظبط.",
    "en": "I can't confirm that number from the data I have, so I won't guess. "
    "Open the Data Analyst to see the exact numbers.",
}  # fmt: skip
NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


def _iso(d: datetime) -> str:
    return (d if d.tzinfo else d.replace(tzinfo=UTC)).isoformat()


# ---------- Context (computed in code) ----------


def _latest(db: Session, wid: str, kind: str) -> tuple[DataAnalysis, File] | None:
    row = db.execute(
        select(DataAnalysis, File)
        .join(File, File.id == DataAnalysis.file_id)
        .where(DataAnalysis.workspace_id == wid, DataAnalysis.kind == kind, File.deleted_at.is_(None))
        .order_by(DataAnalysis.created_at.desc())
        .limit(1)
    ).first()
    return (row[0], row[1]) if row else None


def context(db: Session, wid: str) -> dict:
    """Everything the assistant may know besides the Brand Kit and business profile. No raw rows."""
    ctx: dict = {
        "sales": None,
        "other_sheets": [],
        "documents": [],
        "competitors": None,
        "not_connected_yet": ["posting times", "post queue", "occasions calendar", "customer messages"],
    }
    sales = _latest(db, wid, "sales")
    if sales:
        a, f = sales
        ctx["sales"] = {"file": f.original_name, "analyzed_at": _iso(a.created_at)[:10], **readable(a.facts)}
        # Totals per product and per weekday (computed, not rows), so follow-up questions have the numbers.
        ctx["sales"]["products"] = [
            {"name": p["product"], "units": readable(p["units"]), "revenue": readable(p["revenue"])}
            for p in a.result.get("byProduct", [])[:12]
        ]
        if a.result.get("byWeekday"):
            ctx["sales"]["orders_by_weekday"] = {WEEKDAYS[d["day"]]: d["orders"] for d in a.result["byWeekday"]}
    for kind, key in (("table", "other_sheets"), ("document", "documents")):
        got = _latest(db, wid, kind)
        if got:
            a, f = got
            facts = {k: v for k, v in a.facts.items() if k != "columns"} if kind == "table" else a.facts
            ctx[key].append({"file": f.original_name, **readable(facts), "summary": a.summary_text})
    comps = list(db.scalars(scoped(CompetitorRow, wid).where(CompetitorRow.deleted_at.is_(None))))
    if comps:
        latest = db.scalar(
            scoped(CompetitorAnalysisRow, wid).order_by(CompetitorAnalysisRow.created_at.desc()).limit(1)
        )
        ctx["competitors"] = {
            "names": [c.name for c in comps],
            "profiles": {c.name: c.profile for c in comps},
            "swot": latest.swot if latest else None,
            "analysis_limited_data": latest.limited_data if latest else None,
        }
    return ctx


def has_sales(db: Session, wid: str) -> bool:
    return _latest(db, wid, "sales") is not None


DAY_NAMES = {
    "ar": ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"],
    "en": ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
}


def sales_chart(db: Session, wid: str, source: str, lang: str = "ar") -> dict | None:
    got = _latest(db, wid, "sales")
    if not got:
        return None
    r = got[0].result
    if source == "sales_by_month" and len(r.get("byMonth") or []) > 1:
        data = [{"label": m["month"], "value": m["revenue"]} for m in r["byMonth"]]
    elif source == "sales_by_weekday" and r.get("byWeekday"):
        data = [{"label": DAY_NAMES[lang][d["day"]], "value": d["orders"]} for d in r["byWeekday"]]
    else:
        data = [{"label": p["product"], "value": p["revenue"]} for p in r["byProduct"][:8]]
        source = "sales_by_product"
    return {"kind": "chart", "source": source, "title": source, "data": data}


# ---------- Number check ----------


def numbers_in(text: str) -> set[float]:
    out = set()
    for m in NUMBER.findall(str(text).translate(ARABIC_DIGITS)):
        try:
            out.add(float(m.replace(",", "")))
        except ValueError:
            continue
        if "," in m and "." not in m:  # "12,5" written with a decimal comma
            try:
                out.add(float(m.replace(",", ".")))
            except ValueError:
                pass
    return out


def _collect(v, acc: set[float]) -> None:
    if isinstance(v, dict):
        for x in v.values():
            _collect(x, acc)
    elif isinstance(v, list):
        for x in v:
            _collect(x, acc)
    elif isinstance(v, bool):
        return
    elif isinstance(v, int | float):
        acc.add(float(v))
    elif isinstance(v, str):
        acc |= numbers_in(v)


def allowed_numbers(*sources) -> set[float]:
    acc: set[float] = set()
    for s in sources:
        _collect(s, acc)
    more = set()
    for n in acc:  # the same number, rounded or shown as a percentage or in thousands
        more |= {round(n), round(n, 1), round(n * 100, 1), round(n * 100), round(n / 1000, 1), round(n / 1000)}
    return acc | more


def unknown_numbers(text: str, allowed: set[float]) -> list[float]:
    bad = []
    for n in numbers_in(text):
        if n <= 10 or 2000 <= n <= 2100 and n == int(n):  # small counts and years are fine
            continue
        if not any(abs(n - a) <= max(0.051, abs(a) * 0.005) for a in allowed):
            bad.append(n)
    return bad


# ---------- Conversations ----------


def _msg_out(m: AssistantMessage) -> dict:
    out = {"id": m.id, "role": m.role, "text": m.text, "createdAt": _iso(m.created_at)}
    if m.card:
        out["card"] = m.card
    if m.follow_ups:
        out["followUps"] = m.follow_ups
    return out


def _conv_out(c: AssistantConversation, messages: list[AssistantMessage] | None = None) -> dict:
    out = {"id": c.id, "title": c.title, "updatedAt": _iso(c.updated_at)}
    if messages is not None:
        out["messages"] = [_msg_out(m) for m in messages]
    return out


def _messages(db: Session, wid: str, cid: str) -> list[AssistantMessage]:
    q = scoped(AssistantMessage, wid).where(AssistantMessage.conversation_id == cid)
    # A question and its answer can share a timestamp: the question comes first.
    return sorted(db.scalars(q), key=lambda m: (m.created_at, m.role != "user"))


def _conv(db: Session, wid: str, cid: str) -> AssistantConversation:
    c = get_scoped(db, AssistantConversation, wid, cid)
    if c.deleted_at:
        raise AppError("not_found", 404)
    return c


def list_conversations(db: Session, wid: str) -> list[dict]:
    q = scoped(AssistantConversation, wid).where(AssistantConversation.deleted_at.is_(None))
    return [_conv_out(c) for c in db.scalars(q.order_by(AssistantConversation.updated_at.desc()).limit(50))]


def get_conversation(db: Session, wid: str, cid: str) -> dict:
    c = _conv(db, wid, cid)
    return _conv_out(c, _messages(db, wid, cid))


def remove(db: Session, wid: str, cid: str) -> dict:
    c = _conv(db, wid, cid)
    data = _conv_out(c, _messages(db, wid, cid))
    c.deleted_at = datetime.now(UTC)
    db.commit()
    return data


def restore(db: Session, wid: str, cid: str) -> dict:
    c = get_scoped(db, AssistantConversation, wid, cid)
    c.deleted_at = None
    db.commit()
    return _conv_out(c)


def _title(text: str) -> str:
    t = re.sub(r"\s+", " ", text).strip()
    return t if len(t) <= 60 else t[:57].rstrip() + "..."


def _history(messages: list[AssistantMessage]) -> list[dict]:
    s = get_settings()
    out = []
    for m in messages[-s.assistant_history_messages :]:
        text = m.text if len(m.text) <= s.assistant_history_chars else m.text[: s.assistant_history_chars] + "…"
        out.append({"role": m.role, "text": text})
    return out


def _lang(brand: dict | None) -> str:
    return "en" if (brand or {}).get("language") == "english" else "ar"


def answer(db: Session, wid: str, uid: str, question: str, history: list[AssistantMessage]) -> dict:
    """One reply: {text, card, followUps}. Numbers are checked; charts come from code."""
    brand = get_brand_kit(db, wid)
    ctx = context(db, wid)
    hist = _history(history)
    inputs = {"brand": brand, "business": get_business(db, wid), "language": (brand or {}).get("language", "egyptian"),
              "context": ctx, "history": hist, "question": safe_text(question)}  # fmt: skip
    allowed = allowed_numbers(ctx, hist, question, get_business(db, wid))
    log.info("assistant: context %d chars, history %d messages", len(str(ctx)), len(hist))
    data = None
    for attempt in range(2):
        res = run_text(db, task="assistant", workspace_id=wid, user_id=uid, inputs=inputs)
        out = res.data.model_dump()
        bad = unknown_numbers(out["text"] + " " + (out["card"].get("caption") or ""), allowed)
        if not bad:
            data = out
            break
        log.warning("assistant reply had numbers not in the data (attempt %d): %d numbers", attempt + 1, len(bad))
        inputs = {
            **inputs,
            "question": safe_text(question) + REPAIR.format(numbers=", ".join(f"{n:g}" for n in bad[:5])),
        }
    if data is None:
        card = sales_chart(db, wid, "sales_by_product", _lang(brand)) or {"kind": "tool", "tool": "analyst"}
        return {"text": SAFE_REPLY[_lang(brand)], "card": card, "followUps": []}

    card_in = data["card"]
    card = None
    if card_in["kind"] == "chart":
        card = sales_chart(db, wid, card_in.get("chart") or "sales_by_product", _lang(brand)) or {
            "kind": "tool",
            "tool": "analyst",
        }
    elif card_in["kind"] == "post" and card_in.get("caption"):
        card = {"kind": "post", "caption": card_in["caption"], "topic": card_in.get("topic") or ""}
    elif card_in["kind"] == "image" and card_in.get("topic"):
        card = {"kind": "image", "prompt": card_in["topic"]}
    elif card_in["kind"] == "tool" and card_in.get("tool"):
        card = {"kind": "tool", "tool": card_in["tool"]}
    if data["missing_data"] and card is None:
        card = {"kind": "tool", "tool": "analyst"} if ctx["sales"] is None else None
    return {"text": data["text"], "card": card, "followUps": [f[:120] for f in data["follow_ups"]][:3]}


def send(db: Session, wid: str, uid: str, cid: str | None, text: str) -> dict:
    s = get_settings()
    text = text.strip()
    if not text or len(text) > s.assistant_message_max_chars:
        raise AppError("validation", 422, {"fields": {"text": "too_long" if text else "required"}})
    if cid:
        conv = _conv(db, wid, cid)
        count = db.scalar(
            select(func.count()).select_from(AssistantMessage).where(AssistantMessage.conversation_id == cid)
        )
        if count + 2 > s.assistant_max_messages:
            raise AppError("limit", 409, {"reason": "conversation_full", "max": s.assistant_max_messages})
        history = _messages(db, wid, cid)
    else:
        conv, history = None, []
    reply = answer(db, wid, uid, text, history)  # raises (and stores nothing) when the AI is unavailable or capped
    now = datetime.now(UTC)
    if conv is None:
        conv = AssistantConversation(
            id=new_id("cnv"), workspace_id=wid, user_id=uid, title=_title(text), created_at=now
        )
        db.add(conv)
    conv.updated_at = now
    user_msg = AssistantMessage(id=new_id("msg"), workspace_id=wid, conversation_id=conv.id, role="user", text=text,
                                created_at=now)  # fmt: skip
    bot = AssistantMessage(id=new_id("msg"), workspace_id=wid, conversation_id=conv.id, role="assistant",
                           text=reply["text"], card=reply["card"], follow_ups=reply["followUps"],
                           created_at=datetime.now(UTC))  # fmt: skip
    db.add_all([user_msg, bot])
    db.commit()
    return {"conversationId": conv.id, "user": _msg_out(user_msg), "reply": _msg_out(bot)}


def regenerate(db: Session, wid: str, uid: str, cid: str, message_id: str) -> dict:
    _conv(db, wid, cid)
    messages = _messages(db, wid, cid)
    index = next((i for i, m in enumerate(messages) if m.id == message_id and m.role == "assistant"), None)
    if index is None:
        raise AppError("not_found", 404)
    question = next((m for m in reversed(messages[:index]) if m.role == "user"), None)
    if question is None:
        raise AppError("not_found", 404)
    q_index = messages.index(question)
    reply = answer(db, wid, uid, question.text, messages[:q_index])
    m = messages[index]
    m.text, m.card, m.follow_ups = reply["text"], reply["card"], reply["followUps"]
    db.commit()
    return _msg_out(m)


# ---------- Dashboard ----------


def dashboard_data(db: Session, wid: str) -> dict:
    """Real pieces of the dashboard: the latest sales insight (or null = no data yet) and setup flags."""
    got = _latest(db, wid, "sales")
    insight = None
    if got:
        a, f = got
        month = (a.result.get("byMonth") or [{}])[-1].get("month", "")
        insight = {
            "fileName": f.original_name,
            "analyzedAt": _iso(a.created_at),
            "records": [
                {"product": p["product"], "units": p["units"], "revenue": p["revenue"], "month": month}
                for p in a.result["byProduct"][:8]
            ],
            "revenueTotal": a.result["metrics"]["revenue"],  # the share is of all sales, not only the rows shown
        }
    data_file = db.scalar(
        scoped(File, wid).where(File.purpose == "data", File.deleted_at.is_(None)).with_only_columns(File.id).limit(1)
    )
    competitors = db.scalar(
        scoped(CompetitorRow, wid)
        .where(CompetitorRow.deleted_at.is_(None))
        .with_only_columns(CompetitorRow.id)
        .limit(1)
    )
    return {
        "insight": insight,
        "topProduct": insight["records"][0]["product"] if insight else None,
        "setup": {"dataFile": data_file is not None, "competitors": competitors is not None},
        "posts": post_counts(db, wid),
        "newMessages": chatbot.new_messages(db, wid),
    }
