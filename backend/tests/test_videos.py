"""Reel ideas turned into clips: the sample provider, the credits of a paid one, failures, limits, isolation."""

import io
from datetime import timedelta

import numpy as np
import pytest
from PIL import Image

from app.automation import jobs
from app.automation.worker import run_once
from app.core.errors import AppError
from app.core.security import utcnow
from app.models import AiCall, CreditAccount, Job, ReelVideo
from app.videos import providers
from app.videos.providers import VideoOut
from tests.conftest import signup

BRIEF = {"kind": "reel", "topic": "لاتيه", "platform": "instagram", "goal": "sales", "tone": "friendly",
         "language": "egyptian"}  # fmt: skip


class Paid:
    """A stand-in for a real, paid model."""

    name, model, demo, seconds, usd_per_second, max_refs = "paid", "paid-1", False, (5, 10), 0.07, 3
    own_pictures = False
    jobs: list = []
    error: Exception | None = None

    def generate(self, job):
        Paid.jobs.append(job)
        if Paid.error:
            raise Paid.error
        return VideoOut(b"clip", "mp4", "paid-1", 0.07 * job.seconds)


@pytest.fixture()
def paid(monkeypatch):
    Paid.jobs, Paid.error = [], None
    monkeypatch.setitem(providers._PROVIDERS, "fake", Paid)


@pytest.fixture()
def db(client):
    from app.db.session import get_db

    gen = get_db()
    yield next(gen)
    gen.close()


def reel(c, **change):
    [v, *_] = c.post("/api/v1/content/generate", json=BRIEF).json()
    r = c.post("/api/v1/content/saved", json={"variant": {**v, **change}, "brief": BRIEF})
    assert r.status_code == 201, r.text
    return r.json()


def start(c, content_id, seconds=5, **kw):
    return c.post("/api/v1/videos", json={"contentId": content_id, "seconds": seconds, **kw})


def balance(c):
    return c.get("/api/v1/credits").json()["balance"]


def test_sample_video_from_idea_to_file(client, db):
    signup(client, plan="pro")
    assert client.get("/api/v1/videos/options").json()["demo"] is True
    item, before = reel(client), balance(client)
    r = start(client, item["id"])
    assert r.status_code == 202 and r.json()["status"] == "queued" and r.json()["url"] is None
    run_once(db)
    [v] = client.get("/api/v1/videos").json()
    assert (v["status"], v["contentId"], v["demo"]) == ("ready", item["id"], True)
    f = client.get(v["url"], headers={"Range": "bytes=0-99"})
    assert f.status_code == 206 and f.headers["content-type"] == "video/webm" and f.content[:4] == b"\x1aE\xdf\xa3"
    assert balance(client) == before  # a sample is free
    assert client.get("/api/v1/files").json() == []
    [n] = [n for n in client.get("/api/v1/notifications").json() if n["kind"] == "video_ready"]
    assert n["params"]["title"] == item["headline"]


def test_paid_video_costs_credits_and_uses_the_real_product(client, db, paid):
    signup(client, plan="pro")
    item, before = reel(client), balance(client)
    photo = io.BytesIO()
    Image.new("RGB", (600, 600), (107, 62, 38)).save(photo, "PNG")
    pid = client.post("/api/v1/products", json={"name": "Spanish latte"}).json()["id"]
    up = client.post(
        f"/api/v1/products/{pid}/photos", files={"file": ("a.png", photo.getvalue())}, data={"angle": "front"}
    )
    assert up.status_code == 201, up.text
    assert start(client, item["id"], 10, productId=pid).status_code == 202
    assert balance(client) == before - 10
    run_once(db)
    assert client.get("/api/v1/videos").json()[0]["status"] == "ready"
    [job] = Paid.jobs
    assert len(job.refs) == 1 and job.refs[0][:2] == b"\xff\xd8"
    assert "Test shot 1" in job.prompt and "No speech" in job.prompt and "exactly as in the reference" in job.prompt
    assert balance(client) == before - 10
    call = db.query(AiCall).filter_by(task="reel_video").one()
    assert call.ok and call.cost_usd == pytest.approx(0.7)


@pytest.mark.parametrize("error,code", [
    (AppError("video_blocked", 422), "video_blocked"), (RuntimeError("boom"), "video_unavailable"),
])  # fmt: skip
def test_failure_returns_the_credits_and_is_not_retried(client, db, paid, error, code):
    signup(client, plan="pro")
    item, before = reel(client), balance(client)
    Paid.error = error
    start(client, item["id"])
    run_once(db)
    run_once(db)
    [v] = client.get("/api/v1/videos").json()
    assert (v["status"], v["error"]) == ("failed", code) and len(Paid.jobs) == 1
    assert balance(client) == before
    Paid.error = None
    assert start(client, item["id"]).status_code == 202  # the owner can try again


def test_a_worker_that_died_never_pays_twice(client, db, paid):
    signup(client, plan="pro")
    item, before = reel(client), balance(client)
    start(client, item["id"])
    db.query(ReelVideo).update({"status": "generating"})
    db.commit()
    run_once(db)
    assert client.get("/api/v1/videos").json()[0]["error"] == "interrupted"
    assert Paid.jobs == [] and balance(client) == before


def test_a_video_nobody_finished_is_given_up_once(client, db, paid):
    signup(client, plan="pro")
    item, before = reel(client), balance(client)
    start(client, item["id"])
    db.query(ReelVideo).update({"created_at": utcnow() - timedelta(hours=1)})
    db.commit()
    for _ in range(2):
        assert client.get("/api/v1/videos").json()[0]["error"] == "timeout"
    assert balance(client) == before
    run_once(db)  # the late job does nothing
    assert Paid.jobs == [] and balance(client) == before


def test_limits(client, db, paid):
    signup(client, plan="pro")
    a, b, c = reel(client), reel(client), reel(client)
    assert start(client, a["id"], 7).status_code == 422  # not a length this model makes
    assert start(client, a["id"]).status_code == 202
    assert start(client, a["id"]).json()["error"]["code"] == "video_busy"
    assert start(client, b["id"]).status_code == 202
    assert start(client, c["id"]).json()["error"]["code"] == "video_busy"
    run_once(db)
    db.query(CreditAccount).update({"usd_spent_month": 4.8})  # pro stops at 5 USD: a 0.35 clip does not fit
    db.commit()
    r = start(client, c["id"])
    assert r.status_code == 402 and r.json()["error"]["code"] == "spend_cap"
    db.query(CreditAccount).update({"usd_spent_month": 0, "balance": 3})
    db.commit()
    assert start(client, c["id"]).json()["error"]["code"] == "no_credits"


def test_only_reels_and_only_mine(client, make_client, db):
    signup(client, plan="pro")
    item = reel(client)
    post = client.post("/api/v1/content/saved", json={
        "variant": {"kind": "post", "text": "x"}, "brief": {**BRIEF, "kind": "post"}}).json()  # fmt: skip
    assert start(client, post["id"]).status_code == 422
    start(client, item["id"])
    other = make_client()
    signup(other, email="b@example.com", plan="pro")
    assert start(other, item["id"]).status_code == 404
    assert other.get("/api/v1/videos").json() == []


def test_videos_never_hold_the_publishing_queue(client, db):
    signup(client, plan="pro")
    start(client, reel(client)["id"])
    assert run_once(db, slow=False) == 0
    [job] = jobs.claim(db, "w", slow=True)
    assert job.type == "reel_video" and job.locked_until > utcnow() + timedelta(minutes=15)
    assert jobs.release_expired(db) == 0 and db.query(Job).filter_by(status="running").count() == 1


# ---------- the standard video ----------


@pytest.fixture()
def standard(monkeypatch):
    """The real standard provider, with the drawing itself replaced: the jobs it would draw are kept."""
    from app.videos import motion

    made = []
    monkeypatch.setitem(providers._PROVIDERS, "fake", providers.StandardVideoProvider)
    monkeypatch.setattr(motion, "render", lambda job: made.append(job) or b"clip")
    return made


def cutout(size=300):
    a = np.zeros((size, size, 4), np.uint8)
    a[60:260, 80:220] = (200, 90, 30, 255)
    a[120:160, 100:200] = (250, 240, 90, 255)
    return a


def add_product(c, db, name="Spanish latte"):
    """A product with one photo and a ready cutout."""
    from app.models import Product, ProductPhoto
    from app.services.files import save_png

    photo = io.BytesIO()
    Image.new("RGB", (600, 600), (107, 62, 38)).save(photo, "PNG")
    pid = c.post("/api/v1/products", json={"name": name}).json()["id"]
    c.post(f"/api/v1/products/{pid}/photos", files={"file": ("a.png", photo.getvalue())}, data={"angle": "front"})
    run_once(db)  # the photo's own cutout job
    db.expire_all()
    row = db.query(ProductPhoto).filter_by(product_id=pid).one()
    buf = io.BytesIO()
    Image.fromarray(cutout(), "RGBA").save(buf, "PNG")
    f = save_png(db, workspace_id=row.workspace_id, user_id=None, purpose="product_cutout", data=buf.getvalue(),
                 name="c")  # fmt: skip
    db.flush()
    row.cutout_status, row.cutout_file_id = "ready", f.id
    db.commit()
    return db.get(Product, pid)


def add_scene(db, product, **quality):
    from app.models import GeneratedImageRow
    from app.services.files import save_png

    ids = []
    for color in ((90, 60, 40), (10, 10, 10)):  # the clean picture, then the one with words on it
        buf = io.BytesIO()
        Image.new("RGB", (400, 400), color).save(buf, "PNG")
        ids.append(save_png(db, workspace_id=product.workspace_id, user_id=None, purpose="generated_image",
                            data=buf.getvalue(), name="s").id)  # fmt: skip
    db.flush()
    db.add(GeneratedImageRow(
        id=f"img_{ids[0][4:]}", workspace_id=product.workspace_id, source="ai_product", colors={}, seed=1, provider="x",
        request={"productId": product.id, "style": "ai_scene", "quality": quality}, base_file_id=ids[0],
        final_file_id=ids[1], overlay={}, created_at=utcnow(),
    ))  # fmt: skip
    db.commit()


def test_standard_video_uses_the_products_own_pictures(client, db, standard):
    signup(client, plan="pro")
    opts = client.get("/api/v1/videos/options").json()
    assert (opts["demo"], opts["standard"]) == (False, True)
    assert [(x["seconds"], x["credits"]) for x in opts["lengths"]] == [(5, 2), (10, 2), (15, 2)]
    item, before = reel(client), balance(client)
    product = add_product(client, db)
    add_scene(db, product)
    add_scene(db, product, productSource="real")  # the model drew something else there: never used
    assert start(client, item["id"], 10, productId=product.id).status_code == 202
    run_once(db)
    [v] = client.get("/api/v1/videos").json()
    assert (v["status"], v["demo"]) == ("ready", False)
    assert client.get(v["url"]).headers["content-type"] == "video/mp4"
    assert balance(client) == before - 2
    [job] = standard
    assert [m.cutout for m in job.media] == [False, True]
    assert tuple(job.media[0].image[0, 0]) == (90, 60, 40)  # the picture without words
    assert job.plan.hook.text and job.plan.points[0].text == "Spanish latte"


def test_standard_video_without_ai_still_has_words(client, db, standard, monkeypatch):
    from app.services import video_plan

    def down(*a, **k):
        raise AppError("ai_unavailable", 503)

    monkeypatch.setattr(video_plan, "run_text", down)
    signup(client, plan="pro")
    item = reel(client, headline="قهوة الصبح")
    start(client, item["id"])
    run_once(db)
    [job] = standard
    assert job.plan.hook.text == "قهوة الصبح" and job.plan.cta.text == "ابعتلنا رسالة" and job.media == ()


def test_invented_numbers_and_comment_words_never_reach_the_screen(client, db, standard, monkeypatch):
    from types import SimpleNamespace as NS

    from app.services import video_plan

    def said(text, strong=""):
        return NS(text=text, strong=strong)

    data = NS(hook=said("خصم 50% النهارده"), points=[said("بـ 99 جنيه"),
                      said("أحسن فطار في مصر"), said("مكونات طبيعية"),
                      said("طازة كل يوم 🔥", "طازة"), said("جاهزة في ١٥ دقيقة")],
              cta=said("واستلم التفاصيل"), comment_word="مجاني", music="oriental", steam=True)  # fmt: skip
    monkeypatch.setattr(video_plan, "run_text", lambda *a, **k: NS(data=data))
    signup(client, plan="pro")
    start(client, reel(client, headline="فطار سريع", text="فطارك طازة وجاهز في 15 دقيقة")["id"])
    run_once(db)
    [job] = standard
    p = job.plan
    assert p.hook.text == "فطار سريع"  # the made-up discount fell back to the idea's title
    assert [x.text for x in p.points] == ["طازة كل يوم", "جاهزة في 15 دقيقة"]
    assert p.comment_word == "" and p.steam is False and p.mood == "oriental"


def _film(seconds=10, media=(), seed=0, **plan):
    from app.videos.motion import Film, Line, MotionJob, Plan

    base = {"hook": Line("جعان دلوقتي؟", "دلوقتي؟"), "points": (Line("طعم بيتي"), Line("توصيل سريع")),
            "cta": Line("اطلب دلوقتي")}  # fmt: skip
    colors = {"primary": "#F16623", "secondary": "#FDEDE5", "accent": "#EE9668"}
    return Film(MotionJob(seconds, Plan(**{**base, **plan}), media, colors, "روح", seed=seed))


@pytest.mark.parametrize("seconds", [5, 10, 15])
@pytest.mark.parametrize("points", [0, 1, 6])
def test_timeline_fills_the_length_exactly(seconds, points):
    from app.videos.motion import UNIT, Line, Media

    film = _film(seconds, (Media(cutout()),), points=tuple(Line(f"نقطة {i}") for i in range(points)))
    shots = film.shots
    assert shots[0].start == 0 and shots[-1].end == seconds
    assert all(a.end == b.start and a.end - a.start >= UNIT for a, b in zip(shots, shots[1:], strict=False))
    assert (shots[0].kind, shots[-1].kind) == ("opening", "ending")


@pytest.mark.parametrize("kind", ["cutout", "scene", "both", "none"])
def test_frames_are_drawn_for_every_kind_of_material(kind):
    from app.videos.motion import H, Media, W

    scene = np.random.default_rng(1).integers(0, 255, (500, 700, 3), np.uint8)
    media = {"cutout": (Media(cutout()),), "scene": (Media(scene),), "both": (Media(scene), Media(cutout())),
             "none": ()}  # fmt: skip
    film = _film(5, media[kind], seed=2, mood="calm", steam=True, comment_word="شواية",
                 comment_hint="اكتب في التعليقات")  # fmt: skip
    for n in (0, 25, 78, 149):
        f = film.frame(n)
        assert f.shape == (H, W, 3) and f.std() > 3


@pytest.mark.parametrize("primary", ["#FACC15", "#FFFFFF", "#000000", "#C98B8B", "#0F766E", "#808080"])
def test_words_are_readable_on_any_brand_color(primary):
    from app.images.overlay import contrast, readable_on
    from app.videos.motion import looks

    for look in looks({"primary": primary, "secondary": "#EEEEEE", "accent": "#999999"}):
        assert contrast(look.base, look.ink) >= 4.5
        assert readable_on(look.pill)[1] >= 4.5


def test_word_order_and_highlight():
    from app.videos.motion import Line, tokens

    assert tokens(Line("اطلب Spanish latte دلوقتي", "دلوقتي")) == [
        ("اطلب", False), ("Spanish latte", False), ("دلوقتي", True)]  # fmt: skip
    assert tokens(Line("كل ده في علبة واحدة؟", "علبة واحدة"))[-1] == ("علبة واحدة؟", True)
    assert not any(s for _, s in tokens(Line("القهوة", "قهوة")))  # a part of a word is not highlighted


@pytest.mark.parametrize("mood", ["oriental", "upbeat", "calm"])
def test_music_lasts_exactly_as_long_as_the_video(mood):
    import wave

    from app.videos import music

    with wave.open(io.BytesIO(music.compose(5, mood, [2.5], 0.6, (3.3, 3.8), 1))) as w:
        assert w.getnframes() / w.getframerate() == 5
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2")
    assert 2000 < np.abs(x).mean() and np.abs(x).max() < 32000


def test_the_file_is_an_mp4_with_sound(tmp_path):
    from app.videos import encode, music

    if not encode.available():
        pytest.skip("no video encoder on this machine")
    frames = (np.full((640, 360, 3), i * 2, np.uint8) for i in range(75))
    data = encode.to_mp4(frames, music.compose(5, "calm", [], None, (), 1), 30, (360, 640), tmp_path)
    assert data[4:8] == b"ftyp" and b"avc1" in data and b"mp4a" in data


@pytest.mark.parametrize("font_name", ["Readex Pro", "IBM Plex Sans Arabic"])
def test_words_written_with_urdu_or_persian_letters_are_still_drawn(font_name):
    from fontTools.ttLib import TTFont

    from app.images.overlay import FONT_DIR, FONT_FILES, visual
    from app.videos.motion import clean

    assert clean("بسکوٹ و کریمة") == "بسكوت و كريمة"
    glyphs = TTFont(FONT_DIR / FONT_FILES[font_name]).getBestCmap()
    for text in ("بسکوٹ", "چاکلیت", "پیتزا", "ہدیہ گرم", "على مستوى", "ڤانيليا"):
        assert all(ord(c) in glyphs for c in visual(text)), text
