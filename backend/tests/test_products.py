"""Product library, photo quality, light analysis and cutout refinement (code only, no model)."""

import io

import cv2
import numpy as np
import pytest
from PIL import Image

from app.models import ProductPhoto
from app.services import cutout, product_vision
from tests.conftest import BRAND, BUSINESS, signup

GREEN = (40, 200, 60)


def dish(size=1200, bg=GREEN, lit="top", warm=True) -> np.ndarray:
    """A round dish on a plain colored background, anti-aliased, lit from one side (drawn 4x then reduced)."""
    big = np.zeros((size * 4, size * 4, 3), np.uint8)
    big[:] = bg
    c, r = size * 2, int(size * 1.3)
    base = (175, 110, 60) if warm else (90, 110, 160)
    hi = (240, 190, 140) if warm else (170, 190, 235)
    cv2.circle(big, (c, c), r, base, -1)
    start = {"top": 180, "bottom": 0, "left": 90, "right": 270}[lit]
    cv2.ellipse(big, (c, c), (r, r), 0, start, start + 180, hi, -1)
    return cv2.resize(big, (size, size), interpolation=cv2.INTER_AREA)


def png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    return buf.getvalue()


# ---------- pure code ----------


def test_cutout_removes_the_background_fringe():
    img = dish(800)
    raw, _ = cutout.raw_mask(img, "basic")
    naive = np.dstack([img, raw])
    result = cutout.cut(img, "basic")
    assert result.confidence >= 0.8 and not result.flags
    assert cutout.fringe_score(result.rgba, GREEN) < 0.1 < cutout.fringe_score(naive, GREEN)
    a = result.rgba[..., 3]
    assert a[400, 400] == 255 and a[5, 5] == 0  # product kept, background gone
    # Feathered edge: a few soft pixels, not a hard staircase and not a wide blur.
    soft = ((a > 10) & (a < 245)).sum()
    perimeter = 2 * np.pi * 260
    assert perimeter * 0.5 < soft < perimeter * 6


def test_cutout_removes_islands_and_fills_small_holes():
    img = dish(600)
    raw, _ = cutout.raw_mask(img, "basic")
    raw = raw.copy()
    raw[20:26, 20:26] = 255  # a speck of noise far from the product
    raw[300:304, 300:304] = 0  # a pinhole inside the product
    alpha, _, _ = cutout.refine(img, raw)
    assert alpha[22, 22] == 0 and alpha[302, 302] == 255


def test_unstable_mask_is_low_confidence():
    img = dish(600)
    raw, _ = cutout.raw_mask(img, "basic")
    raw = raw.copy()
    ys, xs = np.nonzero(raw > 128)
    raw[ys[::2], xs[::2]] = 120  # half the product unsure (like steam or glass)
    result = cutout.cut(img, raw=raw)
    assert "unstable_mask" in result.flags and "low_confidence" in result.flags and result.confidence < 0.6


def test_no_background_found_is_a_failed_cutout():
    noise = (np.random.default_rng(1).random((500, 500, 3)) * 255).astype(np.uint8)
    result = cutout.cut(noise, "basic")
    assert result.confidence < 0.6


def test_manual_strokes_erase_and_restore():
    img = dish(600)
    base = cutout.cut(img, "basic")
    erased = cutout.cut(img, raw=base.raw_alpha, strokes=[{"mode": "erase", "radius": 0.03, "points": [(0.5, 0.5)]}])
    assert erased.rgba[300, 300, 3] == 0 and "manually_refined" in erased.flags
    stroke = {"mode": "restore", "radius": 0.02, "points": [(0.03, 0.03)]}
    restored = cutout.cut(img, raw=base.raw_alpha, strokes=[stroke])
    assert restored.rgba[18, 18, 3] == 255


@pytest.mark.parametrize("side", ["top", "bottom", "left", "right"])
def test_light_direction(side):
    img = dish(600, lit=side)
    alpha = cutout.cut(img, "basic").rgba[..., 3]
    assert product_vision.light(img, alpha)["direction"] == side


def test_light_temperature():
    warm = dish(600, warm=True)
    cool = dish(600, warm=False)
    assert product_vision.light(warm, cutout.cut(warm, "basic").rgba[..., 3])["temperature"] == "warm"
    assert product_vision.light(cool, cutout.cut(cool, "basic").rgba[..., 3])["temperature"] == "cool"


def test_quality_flags_and_tips():
    sharp = dish(1200)
    noise = (np.random.default_rng(2).normal(0, 25, sharp.shape)).astype(np.int16)
    good = np.clip(sharp.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    q = product_vision.quality(good)
    assert "blurry" not in q["flags"] and "low_resolution" not in q["flags"]
    blurry = cv2.GaussianBlur(sharp, (0, 0), 6)
    dark = (sharp * 0.2).astype(np.uint8)
    small = cv2.resize(sharp, (500, 500))
    assert "blurry" in product_vision.quality(blurry)["flags"]
    assert "too_dark" in product_vision.quality(dark)["flags"]
    q = product_vision.quality(small, "ar")
    assert "low_resolution" in q["flags"] and all(q["tips"])


# ---------- API ----------


@pytest.fixture()
def owner(client):
    signup(client)
    assert client.post("/api/v1/onboarding/complete", json={"brand": BRAND, "business": BUSINESS}).status_code == 200
    return client


def run_jobs():
    from app.automation.worker import run_once
    from app.db.session import get_db

    gen = get_db()
    db = next(gen)
    try:
        while run_once(db):
            pass
    finally:
        gen.close()


def add_product(c, **extra):
    r = c.post("/api/v1/products", json={"name": "لاتيه بالكراميل", **extra})
    assert r.status_code == 201, r.text
    return r.json()


def add_photo(c, pid, angle="top", data=None):
    return c.post(f"/api/v1/products/{pid}/photos", files={"file": ("dish.png", data or png(dish(900)))},
                  data={"angle": angle})  # fmt: skip


def test_product_crud_soft_delete_and_restore(owner):
    p = add_product(owner, price=None, category="مشروبات")
    assert p["price"] is None and p["photos"] == []
    r = owner.put(f"/api/v1/products/{p['id']}", json={"name": "لاتيه", "price": 75})
    assert r.json()["price"] == 75
    assert owner.delete(f"/api/v1/products/{p['id']}").status_code == 200
    assert owner.get("/api/v1/products").json() == []
    assert owner.post(f"/api/v1/products/{p['id']}/restore").json()["name"] == "لاتيه"
    assert len(owner.get("/api/v1/products").json()) == 1


def test_photo_upload_quality_cutout_and_light(owner):
    pid = add_product(owner)["id"]
    r = add_photo(owner, pid)
    assert r.status_code == 201, r.text
    photo = r.json()
    assert photo["angle"] == "top" and photo["cutoutStatus"] == "pending" and "metrics" in photo["quality"]
    run_jobs()
    photo = owner.get(f"/api/v1/products/{pid}").json()["photos"][0]
    assert photo["cutoutStatus"] == "ready" and photo["cutoutUrl"] and photo["cutoutProvider"] == "basic"
    assert photo["cutoutConfidence"] >= 0.8 and photo["light"]["direction"] == "top"
    im = Image.open(io.BytesIO(owner.get(photo["cutoutUrl"]).content))
    assert im.mode == "RGBA" and im.getpixel((2, 2))[3] == 0
    original = owner.get(photo["originalUrl"]).content
    assert Image.open(io.BytesIO(original)).mode == "RGB"  # the original is untouched

    r = owner.post(f"/api/v1/products/photos/{photo['id']}/refine", json={"feather": 2, "shrink": 1, "strokes": []})
    assert r.status_code == 200 and r.json()["refine"]["shrink"] == 1
    r = owner.patch(f"/api/v1/products/photos/{photo['id']}", json={"useOriginal": True, "angle": "front"})
    assert r.json()["useOriginal"] is True and r.json()["angle"] == "front"


def test_photo_limits_and_validation(owner):
    pid = add_product(owner)["id"]
    assert add_photo(owner, pid, angle="sideways").status_code == 422
    assert add_photo(owner, pid, data=png(dish(200))).status_code == 422  # too small
    assert add_photo(owner, pid, data=b"not an image at all").status_code in (415, 422)
    for _ in range(6):
        assert add_photo(owner, pid).status_code == 201
    r = add_photo(owner, pid)
    assert r.status_code == 409 and r.json()["error"]["code"] == "product_too_many_photos"


def test_photo_delete_and_undo(owner):
    pid = add_product(owner)["id"]
    ph = add_photo(owner, pid).json()["id"]
    assert owner.delete(f"/api/v1/products/photos/{ph}").status_code == 200
    assert owner.get(f"/api/v1/products/{pid}").json()["photos"] == []
    assert owner.post(f"/api/v1/products/photos/{ph}/restore").status_code == 200
    assert len(owner.get(f"/api/v1/products/{pid}").json()["photos"]) == 1


def test_products_and_cutouts_are_workspace_scoped(client, app_env):
    from fastapi.testclient import TestClient

    from app.main import create_app

    signup(client)
    client.post("/api/v1/onboarding/complete", json={"brand": BRAND, "business": BUSINESS})
    pid = add_product(client)["id"]
    photo = add_photo(client, pid).json()
    run_jobs()
    photo = client.get(f"/api/v1/products/{pid}").json()["photos"][0]
    with TestClient(create_app(), headers={"X-Requested-With": "nexa"}) as other:
        signup(other, email="other@example.com")
        assert other.get("/api/v1/products").json() == []
        assert other.get(f"/api/v1/products/{pid}").status_code == 404
        assert other.put(f"/api/v1/products/{pid}", json={"name": "x"}).status_code == 404
        files = {"file": ("d.png", png(dish(900)))}
        assert other.post(f"/api/v1/products/{pid}/photos", files=files).status_code == 404
        assert other.patch(f"/api/v1/products/photos/{photo['id']}", json={"angle": "top"}).status_code == 404
        assert other.post(f"/api/v1/products/photos/{photo['id']}/refine", json={}).status_code == 404
        assert other.get(photo["cutoutUrl"]).status_code == 404
        assert other.get(photo["originalUrl"]).status_code == 404


def test_cutout_job_skips_a_deleted_photo(owner):
    pid = add_product(owner)["id"]
    ph = add_photo(owner, pid).json()["id"]
    owner.delete(f"/api/v1/products/photos/{ph}")
    run_jobs()
    from app.db.session import get_db

    gen = get_db()
    db = next(gen)
    assert db.get(ProductPhoto, ph).cutout_status == "pending"
    gen.close()


def _screenshot_of_a_post() -> np.ndarray:
    """A post screenshot: a dark header with text lines, flat orange bars, a busy photo with a box in it."""
    rng = np.random.default_rng(5)
    img = np.zeros((900, 700, 3), np.uint8)
    img[:] = (36, 37, 38)
    for i in range(3):
        cv2.putText(img, "post text " * 4, (30, 40 + 30 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (230, 230, 230), 1)
    img[140:, :] = (200, 90, 20)
    photo = cv2.GaussianBlur(rng.normal(140, 60, (760, 560, 3)).clip(0, 255).astype(np.uint8), (0, 0), 1.5)
    img[140:, 70:630] = photo
    cv2.rectangle(img, (250, 350), (480, 720), (240, 240, 235), -1)
    return img


def test_screenshot_is_trimmed_to_the_photo_but_a_plain_background_is_not():
    assert cutout.photo_area(_screenshot_of_a_post()) == (70, 140, 630, 900)
    # A product on a plain white page (a jar with a narrow cap): nothing is trimmed, so the cap is never cut.
    jar = np.full((900, 800, 3), 250, np.uint8)
    cv2.rectangle(jar, (340, 60), (460, 200), (30, 90, 170), -1)
    cv2.rectangle(jar, (120, 190), (680, 860), (225, 200, 150), -1)
    assert cutout.photo_area(jar) == (0, 0, 800, 900)


def test_basic_cutout_never_sees_the_page_around_the_photo():
    out = cutout.cut(_screenshot_of_a_post(), provider="basic")
    alpha = out.rgba[..., 3]
    assert alpha[:140].max() == 0 and alpha[:, :70].max() == 0 and alpha[:, 630:].max() == 0


def test_thin_slivers_glued_to_the_product_are_dropped():
    mask = np.zeros((400, 400), bool)
    mask[100:300, 100:300] = True  # the product
    mask[195:199, 300:390] = True  # a thin streak (a strap, a hand edge) glued to its side
    out = cutout._drop_slivers(mask)
    assert out[150:250, 110:290].all() and not out[195:199, 330:390].any()


def test_a_grid_of_posts_gives_one_design_to_the_model():
    rng = np.random.default_rng(3)
    grid = np.full((520, 680, 3), 39, np.uint8)  # the page's dark gaps between four posts
    for x0, x1 in ((0, 335), (337, 680)):
        for y0, y1 in ((0, 343), (345, 520)):  # the bottom row is cut off by the screen
            grid[y0:y1, x0:x1] = rng.integers(60, 255, (y1 - y0, x1 - x0, 3), dtype=np.uint8)
    x0, y0, x1, y1 = cutout.main_panel(grid)
    assert (y0, y1) == (0, 343) and x1 - x0 in (335, 343)  # one whole top panel, not the grid
    photo = rng.integers(60, 255, (500, 400, 3), dtype=np.uint8)
    assert cutout.main_panel(photo) == (0, 0, 400, 500)  # no grid: the whole picture
    jar = np.full((600, 600, 3), 255, np.uint8)
    jar[150:450, 200:400] = rng.integers(0, 200, (300, 200, 3), dtype=np.uint8)
    assert cutout.main_panel(jar) == (0, 0, 600, 600)  # a plain background is not a grid gap
