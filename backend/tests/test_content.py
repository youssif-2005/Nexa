"""Phase 3a: Content Studio (generation, regenerate, library, hashtags, ideas)."""

import pytest

from app.ai.providers import FakeProvider
from tests.conftest import BRAND, BUSINESS, signup

BRIEF = {
    "kind": "post",
    "topic": "سبانش لاتيه",
    "platform": "instagram",
    "goal": "sales",
    "tone": "youthful",
    "language": "egyptian",
}


@pytest.fixture()
def owner(client):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/business-profile", json=BUSINESS)
    return client


def credits(c):
    return c.get("/api/v1/credits").json()


@pytest.mark.parametrize(("kind", "cost"), [("post", 1), ("ad", 1), ("reel", 2), ("hashtags", 1)])
def test_generate_each_kind(owner, kind, cost):
    r = owner.post("/api/v1/content/generate", json={**BRIEF, "kind": kind})
    assert r.status_code == 200, r.text
    variants = r.json()
    assert len(variants) == 3 and len({v["id"] for v in variants}) == 3
    assert all(v["kind"] == kind for v in variants)
    if kind == "post":
        assert all(v["text"] and "سبانش_لاتيه" in v["hashtags"] for v in variants)
        assert all(len(v["hashtags"]) <= 6 for v in variants)  # instagram limit
    if kind == "ad":
        assert all(v["headline"] and v["cta"] and v["hashtags"] == [] for v in variants)
    if kind == "reel":
        assert all(len(v["scenes"]) >= 3 and v["durationSec"] and v["hook"] for v in variants)
    if kind == "hashtags":
        assert all(v["text"] == "" and v["headline"] and len(v["hashtags"]) >= 3 for v in variants)
    assert credits(owner)["used"] == cost
    usage = {u["tool"]: u["credits"] for u in owner.get("/api/v1/credits/usage").json()}
    assert usage["content"] == cost


def test_prompt_gets_brand_business_and_brief(owner, monkeypatch):
    seen = {}
    real = FakeProvider.generate

    def spy(self, spec, req):
        seen["system"], seen["user"] = req.system, req.user
        return real(self, spec, req)

    monkeypatch.setattr(FakeProvider, "generate", spy)
    owner.post("/api/v1/content/generate", json={**BRIEF, "platform": "telegram", "goal": "messages"})
    assert BRAND["brand_name"] in seen["system"] and BUSINESS["city"] in seen["system"]
    assert "Egyptian Arabic" in seen["system"]
    assert "سبانش لاتيه" in seen["user"] and "telegram" in seen["user"] and "messages" in seen["user"]


def test_hashtag_count_follows_platform(owner):
    r = owner.post("/api/v1/content/generate", json={**BRIEF, "platform": "telegram"})
    assert all(len(v["hashtags"]) <= 2 for v in r.json())


def test_validation(owner):
    assert owner.post("/api/v1/content/generate", json={**BRIEF, "topic": ""}).status_code == 422
    assert owner.post("/api/v1/content/generate", json={**BRIEF, "topic": "x" * 121}).status_code == 422
    assert owner.post("/api/v1/content/generate", json={**BRIEF, "kind": "video"}).status_code == 422


def test_failed_generation_is_free(owner):
    FakeProvider.script = {"fake": ["auth"]}
    r = owner.post("/api/v1/content/generate", json=BRIEF)
    assert r.status_code == 503 and r.json()["error"]["code"] == "ai_unavailable"
    assert credits(owner)["used"] == 0


def test_no_credits(owner):
    from app.db.session import get_db
    from app.models import CreditAccount

    db = next(get_db())
    acct = db.query(CreditAccount).one()
    acct.balance = 1
    db.commit()
    r = owner.post("/api/v1/content/generate", json={**BRIEF, "kind": "reel"})
    assert r.status_code == 402 and r.json()["error"]["code"] == "no_credits"


def test_regenerate_one_card_is_free_and_different(owner):
    variants = owner.post("/api/v1/content/generate", json=BRIEF).json()
    used = credits(owner)["used"]
    r = owner.post("/api/v1/content/regenerate", json={"variantId": variants[1]["id"]})
    assert r.status_code == 200, r.text
    fresh = r.json()
    assert fresh["id"] not in {v["id"] for v in variants}
    assert fresh["text"] not in {v["text"] for v in variants}
    assert credits(owner)["used"] == used
    # The fresh card can be regenerated again (it replaced the old one in the run).
    assert owner.post("/api/v1/content/regenerate", json={"variantId": fresh["id"]}).status_code == 200
    # The replaced card is gone.
    assert owner.post("/api/v1/content/regenerate", json={"variantId": variants[1]["id"]}).status_code == 404


def test_regenerate_limit(owner):
    from app.services.content import FREE_REGENERATIONS

    vid = owner.post("/api/v1/content/generate", json=BRIEF).json()[0]["id"]
    for _ in range(FREE_REGENERATIONS):
        r = owner.post("/api/v1/content/regenerate", json={"variantId": vid})
        assert r.status_code == 200
        vid = r.json()["id"]
    r = owner.post("/api/v1/content/regenerate", json={"variantId": vid})
    assert r.status_code == 429 and r.json()["error"]["code"] == "limit"


def test_library_save_edit_delete_restore(owner):
    v = owner.post("/api/v1/content/generate", json={**BRIEF, "kind": "reel"}).json()[0]
    r = owner.post("/api/v1/content/saved", json={"variant": v, "brief": {**BRIEF, "kind": "reel"}})
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["kind"] == "reel" and item["scenes"] == v["scenes"] and item["brief"]["topic"] == BRIEF["topic"]
    assert item["savedAt"] and item["id"] != v["id"]
    r = owner.patch(f"/api/v1/content/saved/{item['id']}", json={"text": "نص معدّل", "hashtags": ["#قهوة جديدة"]})
    assert r.json()["text"] == "نص معدّل" and r.json()["hashtags"] == ["قهوة_جديدة"]
    assert [i["id"] for i in owner.get("/api/v1/content/saved").json()] == [item["id"]]
    assert owner.delete(f"/api/v1/content/saved/{item['id']}").status_code == 200
    assert owner.get("/api/v1/content/saved").json() == []
    assert owner.post(f"/api/v1/content/saved/{item['id']}/restore").status_code == 200
    assert owner.get("/api/v1/content/saved").json()[0]["text"] == "نص معدّل"


def test_library_is_per_workspace(owner, make_client):
    v = owner.post("/api/v1/content/generate", json=BRIEF).json()[0]
    item = owner.post("/api/v1/content/saved", json={"variant": v, "brief": BRIEF}).json()
    other = make_client()
    signup(other, email="b@example.com")
    assert other.get("/api/v1/content/saved").json() == []
    assert other.patch(f"/api/v1/content/saved/{item['id']}", json={"text": "x"}).status_code == 404
    assert other.delete(f"/api/v1/content/saved/{item['id']}").status_code == 404
    assert other.post("/api/v1/content/regenerate", json={"variantId": v["id"]}).status_code == 404


def test_suggest_hashtags(owner):
    r = owner.post("/api/v1/content/hashtags/suggest", json={"text": "قهوة الصبح"})
    assert r.status_code == 200
    tags = r.json()
    assert 1 <= len(tags) <= 5 and all("#" not in t and " " not in t for t in tags)
    assert credits(owner)["used"] == 0


def test_free_calls_are_rate_limited(owner):
    from app.api.routes.content import FREE_CALLS_PER_MINUTE

    for _ in range(FREE_CALLS_PER_MINUTE):
        assert owner.post("/api/v1/content/hashtags/suggest", json={"text": "قهوة"}).status_code == 200
    r = owner.post("/api/v1/content/hashtags/suggest", json={"text": "قهوة"})
    assert r.status_code == 429


def test_ideas_cached_and_fallback(owner, monkeypatch):
    calls = []
    real = FakeProvider.generate

    def spy(self, spec, req):
        calls.append(req.task)
        return real(self, spec, req)

    monkeypatch.setattr(FakeProvider, "generate", spy)
    first = owner.get("/api/v1/content/ideas").json()
    assert len(first) == 3
    assert owner.get("/api/v1/content/ideas").json() == first
    assert calls.count("content_ideas") == 1  # second call came from the cache


def test_ideas_fall_back_to_config(owner):
    FakeProvider.script = {"fake": ["auth", "auth"]}
    assert owner.get("/api/v1/content/ideas").json() == ["سبانش لاتيه", "عرض المذاكرة", "آيس كوفي بالكراميل"]


def test_to_tag():
    from app.services.content import clean_tags, to_tag

    assert to_tag("#سبانش لاتيه!") == "سبانش_لاتيه"
    assert to_tag("  Iced   coffee ") == "Iced_coffee"
    assert clean_tags(["#a", "a", "b c", "", "!!"], 5) == ["a", "b_c"]
