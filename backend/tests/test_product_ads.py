"""Ads with the real product (Step C): the compositing pipeline on synthetic golden images, quality gates and
fallback, 4 distinct variants, text off by default, price never invented, credits, Mode B off."""

import numpy as np
import pytest
from PIL import Image

from app.images import product_ad as pa
from app.images import samples
from app.services import cutout
from tests.test_products import add_photo, add_product, owner, run_jobs  # noqa: F401  (fixture)


@pytest.fixture(scope="module")
def cup():
    return samples.cutout_rgba()


def tpl(kind="solid", **extra):
    t = samples.templates()
    base = {
        "solid": t["solid_band"],
        "gradient": t["gradient_text"],
        "pattern": t["pattern_frame"],
        "photo": t["photographic"],
    }[kind]
    return {**base, **extra}


def render(cup, template, **kw):
    return pa.render(
        pa.AdInput(
            product=cup,
            template=template,
            palette=samples.PALETTE,
            fmt=(template or {}).get("format", "1:1"),
            light={"direction": "top"},
            **kw,
        )
    )


# ---------- pure pipeline ----------


def test_background_follows_the_template_colors(cup):
    r = render(cup, tpl("solid"))
    corner = np.asarray(r.image)[60:120, 60:120].reshape(-1, 3).mean(0)
    assert np.abs(corner - np.array([0x6B, 0x3E, 0x26])).max() < 22  # the template's own color (vignette aside)
    band = np.asarray(r.image)[1050, 540]
    assert band.mean() > 180  # the light bottom band is drawn
    assert not r.approximate_background
    assert render(cup, tpl("pattern")).approximate_background  # a pattern is redrawn, not copied


def test_product_is_never_stretched_and_stays_inside_margins(cup):
    for kind in ("solid", "gradient", "pattern", "photo"):
        r = render(cup, tpl(kind))
        assert r.gates["no_stretch"] and r.gates["margins"], kind
        assert abs(r.metrics["aspect_placed"] / r.metrics["aspect_src"] - 1) < 0.03


def test_color_transfer_is_small_and_bounded(cup):
    loud = np.broadcast_to(np.array([0, 40, 255], np.float32), (400, 400, 3)).copy()
    _, shift = pa.color_match(cup, loud, strength=1.0)
    assert abs(shift["dL"]) <= pa.MAX_L_SHIFT + 0.01
    assert max(abs(shift["da"]), abs(shift["db"])) <= pa.MAX_AB_SHIFT + 0.01
    out, small = pa.color_match(cup, loud)
    inside = cup[..., 3] > 200
    diff = np.abs(out[..., :3][inside].astype(int) - cup[..., :3][inside].astype(int)).mean()
    assert diff < 18  # better, not different


def test_contact_shadow_under_the_product_never_on_it(cup):
    light = tpl("solid", bands=[], background={"type": "solid", "colors": ["#F3E6D8"], "angle": None})
    r = render(cup, light)
    a = np.asarray(r.image).astype(int)
    layer, box, _ = pa.place(pa.AdInput(product=cup, template=light, palette=[]), 1080, 1080)
    px, py, nw, nh = box
    y = min(1079, py + nh + 6)
    # Right under the base the floor is darker than the same row far to the side, and not black.
    assert a[y, px + nw // 2].sum() < a[y, 70].sum() - 40
    assert a[y, px + nw // 2].sum() > 200
    # The product itself is not darkened by its own shadow.
    inside = np.asarray(layer)[..., 3] == 255
    assert a[inside].mean() > 120


def test_halo_detector_sees_a_bright_rim():
    rgba = np.zeros((300, 300, 4), np.uint8)
    rgba[80:220, 80:220] = (90, 60, 40, 255)
    bg = np.full((300, 300, 3), 60, np.float32)
    clean = (bg * (1 - rgba[..., 3:4] / 255) + rgba[..., :3] * (rgba[..., 3:4] / 255)).astype(np.uint8)
    rim = clean.copy()
    rim[80:220, 80:83] = rim[80:220, 217:220] = rim[80:83, 80:220] = rim[217:220, 80:220] = 250
    alpha = rgba[..., 3].astype(np.float32) / 255
    assert pa.halo_score(clean, alpha, rgba[..., :3]) < pa.HALO_LIMIT < pa.halo_score(rim, alpha, rgba[..., :3])


def test_islands_left_from_the_old_background_are_dropped(cup):
    noisy = cup.copy()
    noisy[10:20, 10:20] = (0, 255, 0, 255)
    clean = pa._drop_islands(noisy)
    assert (
        clean[15, 15, 3] == 0
        and clean[cup.shape[0] // 2, cup.shape[1] // 2, 3] == cup[cup.shape[0] // 2, cup.shape[1] // 2, 3]
    )


def test_text_is_off_by_default_and_price_is_omitted_when_empty(cup):
    r = render(cup, tpl("gradient"))
    assert r.metrics["text_contrast"] == 0.0 and r.gates["text_contrast"]
    with_text = render(cup, tpl("gradient"), text=pa.TextOptions(headline="لاتيه", price=None))
    assert with_text.metrics["text_contrast"] >= pa.MIN_TEXT_CONTRAST
    assert np.abs(np.asarray(with_text.image).astype(int) - np.asarray(r.image).astype(int)).sum() > 0
    from app.services.product_ads import price_text

    assert price_text(None) is None and price_text(75.0) == "75 ج.م" and price_text(12.5, "en") == "EGP 12.5"


def test_gates_fail_and_the_fallback_is_clean(cup):
    from app.services import product_ads

    tiny = tpl(
        "solid", productSlot={"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0, "rotation": 0, "shadow": "none"}, margins="tight"
    )
    big = pa.AdInput(product=cup, template=tiny, palette=samples.PALETTE, scale=1.05)
    first = pa.render(big)
    assert not first.gates["coverage"]  # the product would fill too much of the ad
    result, info = product_ads._render_variant(big, [])
    assert result.ok and (info["retries"] > 0 or info["fallback"])


def test_four_variants_are_visibly_different(cup):
    from app.services import product_ads

    hashes = []
    for i in range(4):
        base = pa.AdInput(
            product=cup,
            template=tpl("gradient"),
            palette=samples.PALETTE,
            fmt="4:5",
            seed=11 + i * 37,
            scale=product_ads.VARIANT_SCALE[i],
            shift=product_ads.VARIANT_SHIFT[i],
        )
        r, _ = product_ads._render_variant(base, hashes)
        hashes.append(pa.dhash(r.base))
    assert len(hashes) == 4
    assert min(pa.hamming(a, b) for i, a in enumerate(hashes) for b in hashes[i + 1 :]) >= pa.MIN_DISTANCE


def test_ssim_helper_for_mode_b():
    a = (np.random.default_rng(1).random((64, 64)) * 255).astype(np.uint8)
    assert pa.ssim(a, a) > 0.99 > pa.ssim(a, 255 - a)


def test_mask_score_prefers_a_clean_mask():
    img = samples.product_photo(400)
    good, _ = cutout.raw_mask(img, "basic")
    bad = good.copy()
    bad[:, :40] = 255  # glued to the frame
    bad[300:, :] = 128  # unsure
    assert cutout.mask_score(img, good) > cutout.mask_score(img, bad)


def test_sample_command_renders_without_keys(tmp_path):
    paths = samples.render_all(tmp_path)
    assert len([p for p in paths if "sheet" not in p.name]) == 20
    assert all(Image.open(p).size[0] == 1080 for p in paths if "sheet" not in p.name)


# ---------- API ----------


def _ready_product(c, price=None):
    pid = add_product(c, **({"price": price} if price is not None else {}))["id"]
    assert add_photo(c, pid, angle="front").status_code == 201
    run_jobs()
    return pid


def _credits(c):
    return c.get("/api/v1/billing/usage").json()


def test_generate_four_real_photo_ads_for_free(owner):  # noqa: F811
    pid = _ready_product(owner)
    r = owner.post(f"/api/v1/products/{pid}/ads", json={})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["variants"]) == 4 and body["credits"] == 0
    assert "no_templates" in body["warnings"]
    for v in body["variants"]:
        assert v["source"] == "real_photo" and v["quality"]["score"] >= 0 and v["url"]
        assert owner.get(v["url"]).status_code == 200
    # In the image library, and not "regenerated" through the AI image path.
    lib = owner.get("/api/v1/images").json()
    ids = {v["id"] for v in body["variants"]}
    assert ids <= {i["id"] for i in lib}
    assert owner.post(f"/api/v1/images/{body['variants'][0]['id']}/regenerate").status_code == 409


def test_price_comes_only_from_the_product(owner):  # noqa: F811
    pid = _ready_product(owner)
    r = owner.post(f"/api/v1/products/{pid}/ads", json={"text": {"headline": True, "price": True}})
    assert r.status_code == 200 and "price_omitted" in r.json()["warnings"]
    pid2 = _ready_product(owner, price=75)
    r2 = owner.post(f"/api/v1/products/{pid2}/ads", json={"text": {"price": True}})
    assert r2.status_code == 200 and "price_omitted" not in r2.json()["warnings"]


def test_photographic_template_costs_one_credit_for_the_plate(owner):  # noqa: F811
    from app.db.session import get_db
    from app.models import BrandKit

    pid = _ready_product(owner)
    gen = get_db()
    db = next(gen)
    kit = db.query(BrandKit).one()
    kit.style_profile = {
        "templates": [{"id": "tpl_x", "value": tpl("photo"), "pinned": True, "overallConfidence": 0.9}],
        "fields": {},
    }
    db.commit()
    gen.close()
    r = owner.post(f"/api/v1/products/{pid}/ads", json={})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["credits"] == 1
    assert all(v["templateId"] in ("tpl_x", None) for v in body["variants"])
    assert any(v["approximateBackground"] for v in body["variants"])


def test_ai_modes_can_be_turned_off(owner, monkeypatch):  # noqa: F811
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "product_ads_mode_b", False)
    pid = _ready_product(owner)
    r = owner.post(f"/api/v1/products/{pid}/ads", json={"mode": "ai_scene"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "product_ads_mode_b_unavailable"


def _with_template(photo=False):
    from app.db.session import get_db
    from app.models import BrandKit

    gen = get_db()
    db = next(gen)
    kit = db.query(BrandKit).one()
    t = {
        "id": "tpl_x",
        "value": tpl("photo" if photo else "solid"),
        "pinned": True,
        "overallConfidence": 0.9,
        "recipe": {"prompt": "A square ad design, flat solid background", "source": "code"},
    }
    kit.style_profile = {"templates": [t], "fields": {}}
    db.commit()
    gen.close()


def test_quick_designs_four_free_different_ideas_logo_off(owner):  # noqa: F811
    pid = _ready_product(owner)
    r = owner.post(
        f"/api/v1/products/{pid}/ads",
        json={"style": "quick", "text": {"headline": True, "cta": True, "ctaText": "اطلب دلوقتي"}},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["variants"]) == 4 and body["credits"] == 0
    ideas = [v["idea"] for v in body["variants"]]
    assert len(set(ideas)) == 4
    assert all(v["quality"]["textContrast"] >= 4.5 for v in body["variants"])
    assert all(v["source"] == "real_photo" and owner.get(v["url"]).status_code == 200 for v in body["variants"])


def test_ai_scene_count_costs_one_credit_each_and_puts_the_real_product_back(owner):  # noqa: F811
    pid = _ready_product(owner)
    _with_template()
    before = _credits(owner)
    r = owner.post(f"/api/v1/products/{pid}/ads", json={"mode": "ai_scene", "count": 2, "closeness": "bold"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["variants"]) == 2 and body["credits"] == 2
    for v in body["variants"]:
        assert v["source"] == "ai_product"
        # The fake model pastes the product reference into its picture: the code finds it there.
        assert v["quality"]["located"] in ("features", "color")
    after = _credits(owner)
    assert str(before) != str(after)
    assert owner.post(f"/api/v1/images/{body['variants'][0]['id']}/regenerate").status_code == 409


def test_ai_default_is_one_picture_and_failures_are_refunded(owner):  # noqa: F811
    from app.images.providers import FakeImageProvider

    pid = _ready_product(owner)
    _with_template()
    r = owner.post(f"/api/v1/products/{pid}/ads", json={"mode": "ai_same"})
    assert r.status_code == 200 and len(r.json()["variants"]) == 1 and r.json()["credits"] == 1
    FakeImageProvider.script = ["fail", "fail"]
    r2 = owner.post(f"/api/v1/products/{pid}/ads", json={"mode": "ai_same", "count": 2})
    assert r2.status_code == 503
    FakeImageProvider.script = []


def test_ai_redraw_product_is_checked(owner):  # noqa: F811
    pid = _ready_product(owner)
    _with_template()
    r = owner.post(f"/api/v1/products/{pid}/ads", json={"mode": "ai_scene", "redrawProduct": True})
    assert r.status_code == 200, r.text
    q = r.json()["variants"][0]["quality"]
    assert 0 <= q["productChange"] <= 1


def test_no_photo_and_cross_workspace(owner):  # noqa: F811
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import signup

    empty = add_product(owner)["id"]
    assert owner.post(f"/api/v1/products/{empty}/ads", json={}).status_code == 422
    pid = _ready_product(owner)
    with TestClient(create_app(), headers={"X-Requested-With": "nexa"}) as other:
        signup(other, email="other@example.com")
        assert other.post(f"/api/v1/products/{pid}/ads", json={}).status_code == 404


def test_product_kind_rules():
    from app.images import kinds

    assert kinds.infer("pharmacy", "", "Panadol").name == "packaged"
    assert kinds.infer("restaurant", "", "شاورما فراخ").name == "food"
    assert kinds.infer("", "ملابس", "تيشيرت").name == "apparel"
    assert kinds.infer("", "", "علبة", angle="packaged").name == "packaged"
    assert kinds.infer("", "", "Box meal", angle="packaged").name in ("packaged", "food")
    assert kinds.infer(None).name == "general"
    box = kinds.KINDS["packaged"]
    assert box.max_tilt == 0 and not box.recolor  # labels stay straight and in their true colors
    assert not kinds.KINDS["apparel"].recolor


def test_engine_renders_every_idea_for_any_kind(cup):
    from app.images import designs, kinds

    roles = designs.roles_from(["#00968C", "#0B4F6C", "#E8F6F4"])
    for k in ("food", "packaged", "apparel", "general"):
        spec = designs.scene_from([], "x", kinds.KINDS[k])
        for idea in designs.IDEAS:
            r = designs.render(
                designs.DesignInput(
                    product=cup,
                    roles=roles,
                    idea=idea,
                    fmt="1:1",
                    scene=spec,
                    text=designs.DesignText(headline="Name"),
                    kind=kinds.KINDS[k],
                )
            )
            assert r.image.size == (1080, 1080) and r.coverage > 0.03
            assert r.text_contrast is None or r.text_contrast >= 4.5, (k, idea, r.text_contrast)


def test_scene_learned_from_old_designs():
    from app.images import designs

    m = {
        "known": True,
        "wall": "#7A3A06",
        "floor": "#A76012",
        "brightness": 0.45,
        "temperature": "warm",
        "bokeh": 3,
        "horizon": 0.64,
        "surface": "wood",
        "pattern": True,
        "soft": True,
    }
    spec = designs.scene_from([m, {**m, "surface": "none", "horizon": None}], "pharmacy")
    assert spec.source == "old_designs" and spec.surface == "wood" and spec.pattern and spec.temperature == "warm"
    assert designs.scene_from([], "pharmacy").surface == "stone"


def test_locate_and_blend_find_the_product(cup):
    from PIL import Image

    from app.images import blend

    pic = Image.new("RGB", (800, 1000), (200, 120, 60))
    p = Image.fromarray(cup)
    p.thumbnail((380, 380))
    pic.paste(p, (230, 480), p)
    loc = blend.locate(cup, pic, (100, 300, 600, 600))
    assert loc.method in ("features", "color")
    x, y, w, h = loc.box
    assert abs((x + w / 2) - (230 + p.width / 2)) < 80
    out, box = blend.blend(pic, cup, loc)
    assert out.size == pic.size and box[2] > 100
    assert blend.changed(cup, pic, loc.box) < 0.6


def test_recipe_from_code_never_names_the_product():
    from app.services import design_recipe

    t = {
        "value": {**tpl("solid"), "format": "4:5"},
        "scene": {
            "known": True,
            "brightness": 0.5,
            "temperature": "warm",
            "bokeh": 4,
            "horizon": 0.65,
            "surface": "wood",
            "pattern": False,
            "soft": True,
        },
    }
    r = design_recipe.from_code(t, ["#F16623", "#7B3808"], {"text_position": "top", "text_weight": "bold"})
    assert r["source"] == "code" and "vertical 4:5" in r["prompt"] and "wooden table" in r["prompt"]
    assert "the product" in r["prompt"] and "#F16623" in r["prompt"]


def test_private_tasks_never_use_the_free_tier(monkeypatch):
    from app.ai import config as aicfg
    from app.core.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "ai_provider_override", "")
    monkeypatch.setattr(s, "ai_profile", "dev")
    for task in ("design_breakdown", "cutout_review", "design_ideas"):
        assert all(not m.key.startswith("gemini_dev") for m in aicfg.resolve_chain(task, s))


def test_recut_inside_a_box_and_the_review_is_saved(owner):  # noqa: F811
    from app.db.session import get_db
    from app.models import ProductPhoto

    pid = _ready_product(owner)
    photo = owner.get(f"/api/v1/products/{pid}").json()["photos"][0]
    # The vision check ran after the first cutout (the fake model says it is fine).
    gen = get_db()
    db = next(gen)
    assert db.get(ProductPhoto, photo["id"]).cutout_meta["review"]["ok"] is True
    gen.close()
    r = owner.post(
        f"/api/v1/products/photos/{photo['id']}/cutout", json={"box": {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8}}
    )
    assert r.status_code == 200, r.text
    run_jobs()
    gen = get_db()
    db = next(gen)
    row = db.get(ProductPhoto, photo["id"])
    assert row.cutout_status in ("ready", "failed") and "boxed" in row.cutout_meta["flags"]
    gen.close()


def test_settings_learned_from_posts_and_used_in_content(owner):  # noqa: F811
    from app.ai import config as aicfg
    from app.ai.service import render
    from app.db.session import get_db
    from app.models import BrandKit
    from app.services import style_defaults

    assert owner.get("/api/v1/brand/style/defaults").json()["learned"] == []
    gen = get_db()
    db = next(gen)
    kit = db.query(BrandKit).one()
    writing = {
        "language": "egyptian",
        "formality": "casual",
        "sentence_length": "short",
        "emoji_use": "many",
        "hashtag_habit": "none",
        "hashtag_position": "none",
        "cta_style": "direct",
        "example_phrasings": ["أسعار زمان", "اكتب شواية واستلم التفاصيل"],
    }
    kit.style_profile = {
        "templates": [{"id": "t", "value": {**tpl("solid"), "format": "4:5"}}],
        "fields": {
            "writingStyle": {"value": writing, "confidence": 0.8, "source": "ai", "locked": False},
            "photoStyle": {
                "value": {"background": "studio", "lighting": "bright"},
                "confidence": 0.8,
                "source": "ai",
                "locked": False,
            },
        },
    }
    db.commit()
    wid = kit.workspace_id
    d = owner.get("/api/v1/brand/style/defaults").json()
    assert d["content"]["tone"] == "youthful" and d["content"]["language"] == "egyptian"
    assert d["image"]["format"] == "4:5" and d["image"]["style"] == "minimal"
    assert d["image"]["cta"] == "اكتب شواية واستلم التفاصيل"
    assert "content.tone" in d["learned"] and "image.cta" in d["learned"]
    w = style_defaults.writing_style(db, wid)
    assert style_defaults.hashtag_count(w, 8) == 0
    system, user = render(
        aicfg.task_spec("content_post"),
        {
            "brief": {
                "platform": "instagram",
                "goal": "sales",
                "topic": "x",
                "kind": "post",
                "tone": "friendly",
                "language": "egyptian",
            },
            "writing_style": w,
            "count": 3,
            "avoid": [],
            "hashtag_count": 0,
        },
    )
    assert "learned from their previous posts" in system and "an empty list" in user
    gen.close()
