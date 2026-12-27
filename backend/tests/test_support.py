"""Contact us: the bot answers about MINTA, a person takes over, and admins read only this chat."""

import pytest

from app.services import support_info
from tests.conftest import signup
from tests.test_admin import A, _customer, boss, db  # noqa: F401  (fixtures)

S = "/api/v1/support"


def _say(c, text):
    r = c.post(f"{S}/messages", json={"text": text})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize(
    ("question", "part"),
    [
        ("الباقات بكام؟", "299"),
        ("أشترك إزاي؟", "الباقة والكريديت"),
        ("إيه خدمات نيكسا؟", "أدوات التسويق"),
        ("إيه المزايا اللي عندكم", "أدوات التسويق"),
        ("بتدعموا إنستجرام؟", "لسه مش متاحين"),
        ("الكريديت بيتجدد إمتى", "30 يوم"),
        ("أنا على باقتي إيه", "المجانية"),
        ("السلام عليكم", "بوت MINTA"),
        ("إيه الباقة المناسبة ليا؟", "299"),
        ("How much is the Pro plan?", "299"),
        ("How do I subscribe?", "Settings"),
        ("hi", "MINTA bot"),
    ],
)
def test_written_answers(client, question, part):
    lang = "en" if question.isascii() else "ar"
    answer = support_info.match(question, "free", lang)
    assert answer and part in answer


@pytest.mark.parametrize(
    "question", ["عايز أكلم حد من الفريق", "النشر مش شغال عندي", "I want a refund", "الجو عامل إيه النهارده"]
)
def test_a_person_answers_the_rest(client, question):
    assert support_info.match(question, "free", "en" if question.isascii() else "ar") is None


def test_bot_then_person_then_bot(client, boss):  # noqa: F811
    wid = _customer(client, "owner@cafe.com")
    assert client.get(S).json() == {"status": "bot", "messages": []}
    chat = _say(client, "الباقات بكام؟")
    assert [m["from"] for m in chat["messages"]] == ["owner", "bot"] and chat["status"] == "bot"
    assert boss.get(f"{A}/support/waiting").json() == {"count": 0}

    chat = _say(client, "النشر مش شغال عندي")
    assert chat["status"] == "waiting" and chat["messages"][-1]["note"] == "handover"
    assert boss.get(f"{A}/support").json()["items"][0]["lastText"] == "النشر مش شغال عندي"
    chat = _say(client, "الباقات بكام؟")  # the bot stays quiet while a person is expected
    assert chat["messages"][-1]["from"] == "owner"
    box = boss.get(f"{A}/support?waiting=true").json()
    assert (box["total"], box["waiting"], box["items"][0]["business"]) == (1, 1, "Owner")
    assert box["items"][0]["lastText"] == "الباقات بكام؟"

    t = boss.post(f"{A}/support/{wid}/reply", json={"text": "أهلاً، بنشوفها"}).json()
    assert t["status"] == "answered" and t["messages"][-1]["author"] == "Boss"
    boss.post(f"{A}/support/{wid}/reply", json={"text": "اتحلت"})
    bells = [n for n in client.get("/api/v1/notifications").json() if n["kind"] == "support"]
    assert len(bells) == 1 and bells[0]["href"] == "/app/support" and not bells[0]["read"]
    chat = client.get(S).json()
    assert chat["messages"][-1]["text"] == "اتحلت" and chat["messages"][-1]["author"] is None
    assert next(n for n in client.get("/api/v1/notifications").json() if n["kind"] == "support")["read"]
    assert boss.get(f"{A}/support/waiting").json() == {"count": 0}

    assert _say(client, "شكراً، سؤال تاني")["status"] == "waiting"
    assert boss.post(f"{A}/support/{wid}/done").json()["status"] == "bot"
    assert _say(client, "الباقات بكام؟")["messages"][-1]["from"] == "bot"


def test_owner_asks_for_a_person_and_goes_back(client):
    signup(client)
    chat = client.post(f"{S}/person", headers={"Accept-Language": "en"}).json()
    assert chat["status"] == "waiting" and "MINTA team" in chat["messages"][-1]["text"]
    assert len(client.post(f"{S}/person").json()["messages"]) == 1  # a second press adds nothing
    assert client.post(f"{S}/bot").json()["status"] == "bot"


def test_chats_are_separate_and_guarded(client, make_client, boss):  # noqa: F811
    _customer(client, "owner@cafe.com")
    _say(client, "SECRET question")
    other = make_client()
    assert other.get(S).status_code == 401
    wid = _customer(other, "other@cafe.com", "Other")
    assert other.get(S).json()["messages"] == []
    assert client.post(f"{S}/messages", json={"text": "  "}).status_code == 422
    assert client.post(f"{S}/messages", json={"text": "x" * 1001}).status_code == 422
    # an admin can write first to a business that never wrote
    assert boss.post(f"{A}/support/{wid}/reply", json={"text": "hello"}).json()["status"] == "answered"
    assert other.get(S).json()["messages"][0]["text"] == "hello"
    assert boss.post(f"{A}/support/ws_nope/reply", json={"text": "hello"}).status_code == 404


def test_the_free_tier_answers_only_until_a_claude_key_is_added():
    from app.ai import config as aicfg
    from app.core.config import Settings

    s = Settings(ai_profile="dev", ai_provider_override="", gemini_api_key="k", gemini_text_model="g",
                 anthropic_api_key="")  # fmt: skip
    assert [m.key for m in aicfg.resolve_chain("support_reply", s)] == ["gemini_dev"]
    s = Settings(ai_profile="dev", ai_provider_override="", gemini_api_key="k", gemini_text_model="g",
                 anthropic_api_key="a")  # fmt: skip
    assert {m.provider for m in aicfg.resolve_chain("support_reply", s)} == {"anthropic"}


def test_without_a_model_the_written_answers_are_used(client, monkeypatch):
    from app.services import support

    signup(client)
    monkeypatch.setattr(support, "has_real_model", lambda task: False)
    monkeypatch.setattr("app.ai.service.run_text", lambda *a, **k: pytest.fail("no model call"))
    assert "299" in _say(client, "الباقات بكام؟")["messages"][-1]["text"]


def test_the_model_gets_no_contact_details_and_nothing_said_to_the_team(client, boss, monkeypatch):  # noqa: F811
    from types import SimpleNamespace as NS

    from app.services import support

    wid = _customer(client, "owner@cafe.com")
    seen = []

    def run(_, **k):
        seen.append(k["inputs"])
        return NS(data=NS(answered=True, reply="ok"))

    monkeypatch.setattr(support, "has_real_model", lambda task: True)
    monkeypatch.setattr("app.ai.service.run_text", run)
    _say(client, "رقمي 0101 234 5678 وإيميلي a.b@example.com، الباقة 299 بكام؟")
    assert seen[0]["message"] == "رقمي [number] وإيميلي [email] الباقة 299 بكام؟"
    boss.post(f"{A}/support/{wid}/reply", json={"text": "from the team"})
    _say(client, "a secret for the team")
    boss.post(f"{A}/support/{wid}/done")
    _say(client, "one")
    _say(client, "two")
    assert len(seen) == 3
    assert [m["text"] for m in seen[2]["history"]] == [seen[0]["message"], "ok", "one", "ok"]
