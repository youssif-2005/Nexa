"""Phase 4c: owner approval from Telegram (signed inline buttons) and the owner commands /pause /resume /status."""

import json
from datetime import timedelta

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.automation import clock, state
from app.automation.worker import run_once
from app.core.ids import new_id
from app.models import ChannelConnection, Post, PostEvent, Workspace
from tests.test_telegram import OWNER_CHAT, FakeTelegram, full_setup, owner_update, poll
from tests.test_telegram import db as db  # noqa: F401  (fixtures)
from tests.test_telegram import now as now  # noqa: F401

STRANGER = 777002


class ApprovalTelegram(FakeTelegram):
    """Adds the methods 4c uses and keeps reply_markup of what was sent."""

    def __init__(self):
        super().__init__()
        self.answers: list[dict] = []
        self.edits: list[dict] = []
        self.markups: list[dict | None] = []
        self.refuse_url_buttons = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        params = (
            {}
            if request.headers.get("content-type", "").startswith("multipart/")
            else json.loads(request.content or b"{}")
        )
        if method == "answerCallbackQuery":
            self.calls.append(method)
            self.answers.append(params)
            return httpx.Response(200, json={"ok": True, "result": True})
        if method == "editMessageText":
            self.calls.append(method)
            self.edits.append(params)
            return httpx.Response(200, json={"ok": True, "result": True})
        if method == "setMyCommands":
            self.calls.append(method)
            return httpx.Response(200, json={"ok": True, "result": True})
        if method == "sendMessage":
            rows = (params.get("reply_markup") or {}).get("inline_keyboard") or []
            if self.refuse_url_buttons and any("url" in b for row in rows for b in row):
                self.calls.append(method)
                return self._err(400, "Bad Request: BUTTON_URL_INVALID")
            self.markups.append(params.get("reply_markup"))
        return super().handler(request)


@pytest.fixture()
def tg(app_env, monkeypatch):
    monkeypatch.setenv("TELEGRAM_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("TELEGRAM_MODE", "polling")
    from app.core.config import get_settings
    from app.telegram import api

    get_settings.cache_clear()
    fake = ApprovalTelegram()
    api.set_transport(httpx.MockTransport(fake.handler))
    yield fake
    api.set_transport(None)


@pytest.fixture()
def ready(client, tg, db, now):
    full_setup(client, tg, db)
    tg.sent.clear()
    tg.markups.clear()
    return db.scalar(select(ChannelConnection))


def pending_post(db, conn, *, minutes=60, sensitive=False, caption="عرض الكنافة بالمانجا النهارده"):
    p = Post(id=new_id("pst"), workspace_id=conn.workspace_id, caption=caption, platform="telegram",
             scheduled_at=clock.now() + timedelta(minutes=minutes), source="occasion" if sensitive else "autopilot",
             sensitive=sensitive, created_at=clock.now())  # fmt: skip
    state.create(db, p, "pending_approval", "autopilot")
    db.commit()
    return p


_uid = [1000]


def tap(tg, data, chat_id=OWNER_CHAT, from_id=None, message_id=501, text="🔔 بوست مستني موافقتك"):
    _uid[0] += 1
    tg.updates.append({
        "update_id": _uid[0],
        "callback_query": {
            "id": f"cb{_uid[0]}", "data": data, "from": {"id": from_id or chat_id, "first_name": "سارة"},
            "message": {"message_id": message_id, "chat": {"id": chat_id, "type": "private"}, "text": text},
        },
    })  # fmt: skip
    return _uid[0]


def buttons(tg) -> dict:
    rows = tg.markups[-1]["inline_keyboard"]
    return {b["text"]: b.get("callback_data") or b.get("url") for row in rows for b in row}


def ask(db, tg, conn, **kw):
    """A post that waits for approval, and its request delivered to the owner."""
    p = pending_post(db, conn, **kw)
    run_once(db)
    return p, buttons(tg)


APPROVE, REJECT, EDIT = "✅ موافقة", "❌ رفض", "✏️ تعديل في MINTA"


# ---------- the request message ----------


def test_pending_post_sends_signed_buttons_to_the_owner(ready, tg, db):
    p, b = ask(db, tg, ready)
    msg = tg.sent[-1]
    assert msg["chat_id"] == OWNER_CHAT and "مستني موافقتك" in msg["text"] and "الكنافة" in msg["text"]
    assert b[APPROVE].startswith(f"a|{p.id}|1|") and b[REJECT].startswith(f"r|{p.id}|1|")
    sig = b[APPROVE].rsplit("|", 1)[1]
    assert len(sig) >= 16 and all(c in "0123456789abcdef" for c in sig)
    assert all(len(v.encode()) <= 64 for k, v in b.items() if k != EDIT)
    assert b[EDIT].endswith(f"/app/scheduler?tab=approvals&post={p.id}")
    run_once(db)
    assert len(tg.markups) == 1  # one request per version


def test_sensitive_post_says_it_needs_the_owner(ready, tg, db):
    ask(db, tg, ready, sensitive=True)
    assert "مناسبة دينية أو وطنية" in tg.sent[-1]["text"]


def test_url_button_refused_puts_the_link_in_the_text(ready, tg, db):
    tg.refuse_url_buttons = True
    p, b = ask(db, tg, ready)
    assert EDIT not in b and f"post={p.id}" in tg.sent[-1]["text"]


def test_no_linked_owner_sends_nothing(ready, tg, db):
    ready.owner_chat_id = None
    db.commit()
    pending_post(db, ready)
    run_once(db)
    assert tg.markups == [] and tg.sent == []


# ---------- taps ----------


def test_approve_goes_through_state_as_owner_telegram(ready, tg, db):
    p, b = ask(db, tg, ready, sensitive=True)
    tap(tg, b[APPROVE])
    poll(db)
    db.refresh(p)
    assert p.status == "scheduled" and p.approved_by == f"owner_telegram:{OWNER_CHAT}"
    events = db.scalars(select(PostEvent).where(PostEvent.post_id == p.id).order_by(PostEvent.created_at)).all()
    assert [(e.to_status, e.actor_type) for e in events][-2:] == [("approved", "owner_telegram"),
                                                                 ("scheduled", "owner_telegram")]  # fmt: skip
    assert "اتوافق عليه" in tg.answers[-1]["text"]
    edit = tg.edits[-1]
    assert edit["chat_id"] == OWNER_CHAT and edit["message_id"] == 501 and "اتوافق عليه" in edit["text"]
    assert "reply_markup" not in edit  # the buttons are gone


def test_reject(ready, tg, db):
    p, b = ask(db, tg, ready)
    tap(tg, b[REJECT])
    poll(db)
    db.refresh(p)
    assert p.status == "rejected" and "اترفض" in tg.edits[-1]["text"]


def test_forged_callback_is_refused(ready, tg, db):
    p, b = ask(db, tg, ready)
    good = b[APPROVE]
    forged = [
        good[:-1] + ("0" if good[-1] != "0" else "1"),  # one hex char changed
        good.replace("a|", "r|", 1),  # signature of approve used for reject
        f"a|{p.id}|1|" + "0" * 20,
        f"a|{p.id}|1|" + good.rsplit("|", 1)[1][:16],  # truncated signature
        "a|pst_x|1|zz",
        "",
    ]
    for data in forged:
        tap(tg, data)
    poll(db)
    db.refresh(p)
    assert p.status == "pending_approval"
    assert [a["text"] for a in tg.answers] == ["الزرار ده مش صالح."] * len(forged)


def test_signature_from_another_connection_is_refused(ready, tg, db):
    from app.telegram.approvals import sign

    p, _ = ask(db, tg, ready)
    tap(tg, f"a|{p.id}|1|{sign('chc_other', 'a', p.id, 1)}")
    poll(db)
    db.refresh(p)
    assert p.status == "pending_approval" and tg.answers[-1]["text"] == "الزرار ده مش صالح."


def test_old_version_is_refused_and_a_new_request_is_sent(ready, tg, db):
    p, old = ask(db, tg, ready)
    state.bump(db, p, "user", "usr_x")  # edited in the app: version 2
    db.commit()
    run_once(db)
    new = buttons(tg)
    assert new[APPROVE].startswith(f"a|{p.id}|2|")
    tap(tg, old[APPROVE])
    poll(db)
    db.refresh(p)
    assert p.status == "pending_approval" and "النسخة دي قديمة" in tg.answers[-1]["text"]
    assert "النسخة دي قديمة" in tg.edits[-1]["text"]
    tap(tg, new[APPROVE])
    poll(db)
    db.refresh(p)
    assert p.status == "scheduled"


def test_wrong_chat_cannot_act(ready, tg, db):
    p, b = ask(db, tg, ready)
    tap(tg, b[APPROVE], chat_id=STRANGER)  # someone else's chat
    tap(tg, b[APPROVE], from_id=STRANGER)  # someone else pressing in a group with the owner (not private)
    poll(db)
    db.refresh(p)
    assert p.status == "pending_approval"
    assert [a["text"] for a in tg.answers] == ["الزرار ده لصاحب الحساب المربوط بس."] * 2
    assert tg.edits == []


def test_double_tap_acts_once(ready, tg, db):
    p, b = ask(db, tg, ready)
    tap(tg, b[APPROVE])
    tap(tg, b[APPROVE])
    tap(tg, b[REJECT])
    poll(db)
    db.refresh(p)
    assert p.status == "scheduled"
    approvals = db.scalars(select(PostEvent).where(PostEvent.post_id == p.id, PostEvent.to_status == "approved")).all()
    assert len(approvals) == 1
    assert [a["text"] for a in tg.answers][1:] == ["البوست ده اتوافق عليه قبل كده."] * 2


def test_same_update_delivered_twice_is_handled_once(ready, tg, db):
    p, b = ask(db, tg, ready)
    uid = tap(tg, b[APPROVE])
    poll(db)
    ready.update_offset = uid  # Telegram sends it again
    db.commit()
    poll(db)
    assert len(tg.answers) == 1


def test_approving_a_published_post_is_refused(ready, tg, db, now):
    p, b = ask(db, tg, ready)
    state.move(db, p, "approved", "user", "usr_x")
    state.move(db, p, "scheduled", "user", "usr_x")
    db.commit()
    now.advance(minutes=61)
    run_once(db)
    db.refresh(p)
    assert p.status == "published"
    tap(tg, b[APPROVE])
    tap(tg, b[REJECT])
    poll(db)
    db.refresh(p)
    assert p.status == "published"
    assert [a["text"] for a in tg.answers] == ["البوست ده اتنشر خلاص، مينفعش يتغيّر من هنا."] * 2


def test_tap_after_the_time_marks_missed_not_published(ready, tg, db, now):
    p, b = ask(db, tg, ready, minutes=10)
    now.advance(minutes=11)
    tap(tg, b[APPROVE])
    poll(db)
    db.refresh(p)
    assert p.status == "missed" and "عدّى" in tg.answers[-1]["text"]


def test_post_removed_in_the_app(ready, tg, db):
    p, b = ask(db, tg, ready)
    p.deleted_at = clock.now()
    db.commit()
    tap(tg, b[APPROVE])
    poll(db)
    assert tg.answers[-1]["text"] == "البوست ده اتشال من الطابور."


def test_post_of_another_workspace_is_unknown(ready, tg, db, make_client):
    from app.telegram.approvals import sign
    from tests.conftest import signup

    signup(make_client(), email="other@example.com")
    other_ws = db.scalar(select(Workspace.id).where(Workspace.id != ready.workspace_id))
    other = Post(id=new_id("pst"), workspace_id=other_ws, caption="x", platform="telegram",
                 scheduled_at=clock.now() + timedelta(hours=1), created_at=clock.now())  # fmt: skip
    state.create(db, other, "pending_approval", "autopilot")
    db.commit()
    tap(tg, f"a|{other.id}|1|{sign(ready.id, 'a', other.id, 1)}")  # a valid signature, wrong workspace
    poll(db)
    db.refresh(other)
    assert other.status == "pending_approval" and tg.answers[-1]["text"] == "البوست ده اتشال من الطابور."


# ---------- owner commands ----------


def test_pause_resume_status(ready, tg, db, now):
    ws = db.get(Workspace, ready.workspace_id)
    ask(db, tg, ready)
    owner_update(tg, 50, "/status")
    owner_update(tg, 51, "/pause")
    owner_update(tg, 52, "/pause")
    poll(db)
    replies = [m["text"] for m in tg.sent if m["chat_id"] == OWNER_CHAT][-3:]
    assert "النشر: شغال" in replies[0] and "مستني موافقتك: 1" in replies[0] and "آخر نشر: لسه" in replies[0]
    assert "وقفت النشر" in replies[1] and "واقف أصلاً" in replies[2]
    db.refresh(ws)
    assert ws.automation_paused
    owner_update(tg, 53, "/status@sara_test_bot")
    owner_update(tg, 54, "/resume")
    poll(db)
    replies = [m["text"] for m in tg.sent if m["chat_id"] == OWNER_CHAT][-2:]
    assert "النشر: واقف" in replies[0] and "رجع يشتغل" in replies[1]
    db.refresh(ws)
    assert not ws.automation_paused


def test_commands_from_another_chat_do_nothing(ready, tg, db):
    owner_update(tg, 60, "/pause", chat_id=STRANGER)
    poll(db)
    assert not db.get(Workspace, ready.workspace_id).automation_paused
    assert tg.sent[-1] == {"method": "sendMessage", "chat_id": STRANGER, "text": "الأوامر دي لصاحب الحساب المربوط بس.",
                           "multipart": False}  # fmt: skip


def test_commands_menu_is_set_on_connect(ready, tg):
    assert "setMyCommands" in tg.calls
