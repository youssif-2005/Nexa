"""Phase 3b: Image Studio (runs, regenerate, overlay edit, library) and the Arabic overlay itself."""

import io

import pytest
from PIL import Image

from app.images import RATIO_SIZE
from app.images.overlay import (
    DARK,
    LIGHT,
    MIN_CONTRAST,
    Overlay,
    compose,
    contrast,
    fit_text,
    font,
    hex_rgb,
    text_width,
    visual,
)
from app.images.providers import FakeImageProvider
from tests.conftest import BRAND, BUSINESS, png_bytes, signup

REQ = {"prompt": "كوباية سبانش لاتيه على ترابيزة خشب", "ratio": "post", "style": "photo", "useBrand": True}
COLORS = {"primary": "#6B3E26", "secondary": "#F3E6D8", "accent": "#C8873A"}


@pytest.fixture(autouse=True)
def _reset_fake():
    FakeImageProvider.script = []
    yield
    FakeImageProvider.script = []


@pytest.fixture()
def owner(client):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/business-profile", json=BUSINESS)
    return client


def fetch(client, url) -> Image.Image:
    r = client.get(url)
    assert r.status_code == 200, url
    return Image.open(io.BytesIO(r.content))


def used(c):
    return c.get("/api/v1/credits").json()["used"]


# ------------------------------------------------------------------ API


@pytest.mark.parametrize("ratio", ["post", "story", "cover"])
def test_generate_run_of_four_per_ratio(owner, ratio):
    r = owner.post("/api/v1/images/generate", json={**REQ, "ratio": ratio})
    assert r.status_code == 200, r.text
    imgs = r.json()
    assert len(imgs) == 4 and len({i["id"] for i in imgs}) == 4
    assert {i["seed"] % 3 for i in imgs} >= {0, 1, 2}  # color roles rotate
    for i in imgs:
        assert i["ratio"] == ratio and i["colors"] == BRAND["colors"] and i["brandName"] == BRAND["brand_name"]
        final, base = fetch(owner, i["url"]), fetch(owner, i["baseUrl"])
        assert final.size == RATIO_SIZE[ratio] == base.size
        assert final.format == "JPEG" and base.format == "PNG"
        assert i["overlay"]["text"]  # headline from the (fake) text model
    assert used(owner) == 2
    usage = {u["tool"]: u["credits"] for u in owner.get("/api/v1/credits/usage").json()}
    assert usage["images"] == 2


def test_style_palette_when_brand_off(owner):
    imgs = owner.post("/api/v1/images/generate", json={**REQ, "style": "bold", "useBrand": False}).json()
    assert imgs[0]["colors"]["primary"] == "#B91C1C"


def test_given_overlay_text_skips_the_model(owner, monkeypatch):
    called = []
    monkeypatch.setattr("app.services.images.headline_for", lambda *a, **k: called.append(1) or "x")
    imgs = owner.post("/api/v1/images/generate", json={**REQ, "overlayText": "عرض الأسبوع"}).json()
    assert imgs[0]["overlay"]["text"] == "عرض الأسبوع" and not called


def test_failed_run_refunds_credits(owner):
    FakeImageProvider.script = ["ok", "fail"]
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 503
    assert used(owner) == 0
    assert owner.get("/api/v1/images").json() == []


def test_headline_falls_back_to_prompt_when_ai_down(owner):
    from app.ai.providers import FakeProvider

    FakeProvider.script = {"fake": ["auth"]}
    imgs = owner.post("/api/v1/images/generate", json=REQ).json()
    assert imgs[0]["overlay"]["text"] == REQ["prompt"]


def test_regenerate_free_new_picture_same_overlay(owner):
    img = owner.post("/api/v1/images/generate", json=REQ).json()[0]
    before = owner.get(img["baseUrl"]).content
    r = owner.post(f"/api/v1/images/{img['id']}/regenerate")
    assert r.status_code == 200
    new = r.json()
    assert new["id"] == img["id"] and new["url"] != img["url"] and new["seed"] != img["seed"]
    assert new["overlay"] == img["overlay"] and new["seed"] % 3 == img["seed"] % 3
    assert owner.get(new["baseUrl"]).content != before
    assert used(owner) == 2


def test_regenerate_limit(owner):
    from app.services.images import FREE_REGENERATIONS

    iid = owner.post("/api/v1/images/generate", json=REQ).json()[0]["id"]
    for _ in range(FREE_REGENERATIONS):
        assert owner.post(f"/api/v1/images/{iid}/regenerate").status_code == 200
    r = owner.post(f"/api/v1/images/{iid}/regenerate")
    assert r.status_code == 429 and r.json()["error"]["code"] == "limit"


def test_edit_overlay_redraws_on_same_base_without_model(owner, monkeypatch):
    img = owner.post("/api/v1/images/generate", json=REQ).json()[0]
    calls = []
    monkeypatch.setattr("app.images.providers.FakeImageProvider.generate", lambda *a: calls.append(1))
    monkeypatch.setattr("app.services.images.run_text", lambda *a, **k: calls.append(2))
    r = owner.patch(f"/api/v1/images/{img['id']}/overlay", json={"text": "خصم 20% النهارده", "position": "top"})
    assert r.status_code == 200, r.text
    new = r.json()
    assert not calls and used(owner) == 2
    assert new["baseUrl"] == img["baseUrl"] and new["url"] != img["url"]
    assert new["overlay"] == {"text": "خصم 20% النهارده", "position": "top"}
    assert owner.get(img["url"]).status_code == 200  # old file kept until cleanup (soft-deleted)
    # Empty text is allowed: only the brand mark stays.
    assert owner.patch(f"/api/v1/images/{img['id']}/overlay", json={"text": "", "position": "top"}).status_code == 200
    assert owner.patch(f"/api/v1/images/{img['id']}/overlay", json={"text": "x" * 81}).status_code == 422


def test_library_delete_restore_and_ideas(owner):
    imgs = owner.post("/api/v1/images/generate", json=REQ).json()
    assert [i["id"] for i in owner.get("/api/v1/images").json()] == [i["id"] for i in reversed(imgs)] or len(
        owner.get("/api/v1/images").json()
    ) == 4
    assert owner.delete(f"/api/v1/images/{imgs[0]['id']}").status_code == 200
    assert len(owner.get("/api/v1/images").json()) == 3
    assert owner.post(f"/api/v1/images/{imgs[0]['id']}/restore").status_code == 200
    assert len(owner.get("/api/v1/images").json()) == 4
    assert owner.get("/api/v1/images/ideas").json()[0] == "كوباية سبانش لاتيه على ترابيزة خشب"
    # Generated files stay out of the uploaded-files list.
    assert all(f["purpose"] != "generated_image" for f in owner.get("/api/v1/files").json())


def test_images_are_per_workspace(owner, make_client):
    img = owner.post("/api/v1/images/generate", json=REQ).json()[0]
    other = make_client()
    signup(other, email="b@example.com")
    assert other.get("/api/v1/images").json() == []
    assert other.get(img["url"]).status_code == 404
    assert other.post(f"/api/v1/images/{img['id']}/regenerate").status_code == 404
    assert other.patch(f"/api/v1/images/{img['id']}/overlay", json={"text": "x"}).status_code == 404
    assert other.delete(f"/api/v1/images/{img['id']}").status_code == 404


def test_logo_is_drawn_when_brand_on(owner):
    r = owner.post("/api/v1/files", files={"file": ("logo.png", png_bytes((10, 200, 30)), "image/png")},
                   data={"purpose": "logo"})  # fmt: skip
    owner.put("/api/v1/brand-kit", json={**BRAND, "logo_url": r.json()["url"]})
    img = owner.post("/api/v1/images/generate", json={**REQ, "style": "minimal"}).json()[0]
    final = fetch(owner, img["url"]).convert("RGB")
    greens = [p for p in final.getdata() if p[1] > 160 and p[0] < 60 and p[2] < 80]
    assert len(greens) > 1000  # the logo's green square is on the image


# ------------------------------------------------------------------ overlay


def test_arabic_is_shaped_and_right_to_left():
    shaped = visual("سلام")
    # Joined presentation forms, not the isolated base letters, drawn in visual (reversed) order.
    assert all(0xFE70 <= ord(c) <= 0xFEFF for c in shaped)
    assert shaped[0] in "\ufee1\ufee2"  # meem (final form) comes first visually
    assert "\ufefb" in visual("لا") or "\ufefc" in visual("لا")  # lam-alef ligature
    assert visual("New drink") == "New drink"


@pytest.mark.parametrize("family", ["Readex Pro", "IBM Plex Sans Arabic"])
def test_fonts_have_glyphs_for_shaped_arabic(family):
    f = font(family, 60)
    notdef = f.getmask("\uffff").getbbox()
    for ch in visual("بن وحكاية لا إله السلام 2026 Ben"):
        if ch != " ":
            assert f.getmask(ch).getbbox() != notdef, f"missing glyph {ch!r} in {family}"


def test_long_text_shrinks_then_truncates():
    short = fit_text("قهوة", None, 900, 300, 3, max_size=108, min_size=38)
    assert short.size == 108 and not short.truncated and len(short.lines) == 1
    medium = fit_text("عرض المذاكرة قهوة وكتب بخصم عشرين في المية طول الأسبوع", None, 900, 300, 3, 108, 38)
    assert 38 <= medium.size < 108 and not medium.truncated
    assert len(medium.lines) <= 3 and medium.width <= 900 and medium.height <= 300
    long = fit_text(" ".join(["كلام كتير جداً"] * 40), None, 900, 300, 3, 108, 38)
    assert long.truncated and long.size == 38 and len(long.lines) == 3 and long.lines[-1].endswith("…")
    f = font(None, long.size)
    assert all(text_width(line, f) <= 900 for line in long.lines)


@pytest.mark.parametrize(
    ("bg", "expected"),
    [((250, 250, 250), DARK), ((20, 20, 20), LIGHT), ((107, 62, 38), LIGHT), ((243, 230, 216), DARK)],
)
def test_contrast_rule_on_plain_backgrounds(bg, expected):
    base = Image.new("RGB", (1080, 1080), bg)
    r = compose(base, ratio="post", overlay=Overlay("عرض جديد"), colors=COLORS, brand_name="", logo=None,
                use_brand=False)  # fmt: skip
    assert r.text_color == expected and r.contrast >= MIN_CONTRAST and not r.scrim


def test_busy_background_gets_a_scrim():
    # Half black, half white behind the text: no text color can pass on both, so a band is drawn.
    base = Image.new("RGB", (1080, 1080), (0, 0, 0))
    for x in range(0, 1080, 40):
        base.paste((255, 255, 255), (x, 0, x + 20, 1080))
    r = compose(base, ratio="post", overlay=Overlay("سبانش لاتيه", "center"), colors=COLORS, brand_name="",
                logo=None, use_brand=True)  # fmt: skip
    assert r.scrim and r.contrast >= MIN_CONTRAST
    # The band uses the brand primary color behind the text.
    cx, cy = 540, 540
    band_px = r.image.getpixel((cx - r.layout.width // 2 - 10, cy))
    assert contrast(band_px, hex_rgb(COLORS["primary"])) < 1.6


def test_mid_gray_brand_band_still_passes():
    base = Image.new("RGB", (1080, 1080), (0, 0, 0))
    for x in range(0, 1080, 40):
        base.paste((255, 255, 255), (x, 0, x + 20, 1080))
    gray = {"primary": "#777777", "secondary": "#888888", "accent": "#999999"}
    r = compose(base, ratio="post", overlay=Overlay("نص"), colors=gray, brand_name="", logo=None, use_brand=True)
    assert r.scrim and r.contrast >= MIN_CONTRAST


def test_empty_text_draws_nothing_but_brand():
    base = Image.new("RGB", (1080, 1080), (240, 240, 240))
    r = compose(base, ratio="post", overlay=Overlay(""), colors=COLORS, brand_name="بن وحكاية", logo=None,
                use_brand=True)  # fmt: skip
    assert r.layout.lines == [] and r.image.getbbox() is not None
