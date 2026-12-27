import io
import zipfile

from tests.conftest import BRAND, BUSINESS, png_bytes, signup


def upload(c, data: bytes, name: str, purpose: str):
    return c.post("/api/v1/files", files={"file": (name, data)}, data={"purpose": purpose})


def test_onboarding_complete_saves_brand_and_business(client):
    signup(client)
    assert client.get("/api/v1/brand-kit").status_code == 404
    r = client.post("/api/v1/onboarding/complete", json={"brand": BRAND, "business": BUSINESS})
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/brand-kit").json() == BRAND
    assert client.get("/api/v1/business-profile").json()["city"] == "Cairo"
    me = client.get("/api/v1/auth/me").json()
    assert me["onboardingComplete"] is True
    assert me["workspace"]["name"] == "Test Cafe"


def test_brand_kit_validation(client):
    signup(client)
    bad = {
        **BRAND,
        "colors": {**BRAND["colors"], "primary": "red"},
        "fonts": {"heading": "Comic Sans", "body": "Arial"},
    }
    r = client.put("/api/v1/brand-kit", json=bad)
    assert r.status_code == 422
    fields = r.json()["error"]["details"]["fields"]
    assert "colors.primary" in fields and "fonts.heading" in fields
    r = client.put("/api/v1/brand-kit", json={**BRAND, "logo_url": "https://evil.example/x.png"})
    assert r.status_code == 422


def test_brand_kit_versions(client):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/brand-kit", json={**BRAND, "tone": "premium"})
    versions = client.get("/api/v1/brand-kit/versions").json()
    assert [v["version"] for v in versions] == [2, 1]


def test_logo_upload_and_analysis_path_a(client):
    signup(client)
    r = upload(client, png_bytes((107, 62, 38)), "logo.png", "logo")
    assert r.status_code == 201, r.text
    f = r.json()
    assert f["kind"] == "png" and f["url"] == f"/api/v1/files/{f['id']}/content"
    r = client.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": f["id"], "businessType": "cafe"})
    assert r.status_code == 200
    a = r.json()
    assert a["lowConfidence"] is False
    assert a["colors"]["primary"].startswith("#6")
    # The logo can be used as the Brand Kit logo and is served back.
    assert client.put("/api/v1/brand-kit", json={**BRAND, "logo_url": f["url"]}).status_code == 200
    img = client.get(f["url"])
    assert img.status_code == 200 and img.headers["content-type"] == "image/png"
    assert img.headers["x-content-type-options"] == "nosniff"


def test_the_page_color_behind_a_logo_is_not_a_brand_color(tmp_path):
    from PIL import Image, ImageDraw

    from app.services.colors import dominant_colors

    im = Image.new("RGB", (200, 200), (243, 233, 220))  # cream page
    ImageDraw.Draw(im).ellipse((70, 70, 130, 130), fill=(31, 92, 102))
    im.save(tmp_path / "logo.png")
    colors = dominant_colors(tmp_path / "logo.png")
    assert colors[0].startswith("#1") and not any(c.startswith("#F") for c in colors)


def test_build_brand_path_b(client):
    signup(client)
    r = client.post("/api/v1/onboarding/build-brand", json={"type": "pharmacy"})
    p = r.json()
    assert len(p["palettes"]) == 3 and p["tone"] == "formal" and len(p["fonts"]) == 3


def test_upload_type_checked_by_content(client):
    signup(client)
    # An executable renamed to .png is refused.
    assert upload(client, b"MZ\x90\x00" + b"\x00" * 100, "logo.png", "logo").status_code == 415
    # A real PNG named .xlsx is refused for data.
    assert upload(client, png_bytes(), "sales.xlsx", "data").status_code == 415
    # Empty files are refused.
    assert upload(client, b"", "empty.csv", "data").status_code == 415
    # CSV and XLSX are accepted for data.
    assert upload(client, b"product,units\nlatte,10\n", "sales.csv", "data").json()["kind"] == "csv"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml", "<workbook/>")
    assert upload(client, buf.getvalue(), "sales.xlsx", "data").json()["kind"] == "xlsx"


def test_upload_size_limit(client, monkeypatch):
    from app.core.config import get_settings

    signup(client)
    monkeypatch.setattr(get_settings(), "max_image_mb", 1)
    big = png_bytes() + b"\x00" * (1024 * 1024 + 10)
    r = upload(client, big, "logo.png", "logo")
    assert r.status_code == 413 and r.json()["error"]["code"] == "file_too_large"


def test_svg_served_sandboxed(client):
    signup(client)
    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>'
    f = upload(client, svg, "logo.svg", "logo").json()
    r = client.get(f["url"])
    assert "sandbox" in r.headers["content-security-policy"]
    a = client.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": f["id"], "businessType": "cafe"}).json()
    assert a["lowConfidence"] is True


def test_workspaces_are_isolated(client, make_client):
    signup(client, email="a@example.com")
    f = upload(client, png_bytes(), "logo.png", "logo").json()
    client.put("/api/v1/brand-kit", json={**BRAND, "logo_url": f["url"]})

    b = make_client()
    signup(b, email="b@example.com")
    # B cannot see, download, delete or reuse A's file, and does not see A's Brand Kit.
    assert b.get(f"/api/v1/files/{f['id']}").status_code == 404
    assert b.get(f["url"]).status_code == 404
    assert b.delete(f"/api/v1/files/{f['id']}").status_code == 404
    assert b.get("/api/v1/files").json() == []
    assert b.get("/api/v1/brand-kit").status_code == 404
    assert b.put("/api/v1/brand-kit", json={**BRAND, "logo_url": f["url"]}).status_code == 404
    r = b.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": f["id"], "businessType": "cafe"})
    assert r.status_code == 404


def test_requires_login(client):
    assert client.get("/api/v1/brand-kit").json()["error"]["code"] == "unauthenticated"


def test_public_config(client):
    assert len(client.get("/api/v1/plans").json()) == 3
    assert client.get("/api/v1/config/palettes", params={"type": "cafe"}).status_code == 200
    assert client.get("/api/v1/config/palettes", params={"type": "spaceship"}).status_code == 422
    assert client.get("/api/v1/health").json()["ok"] is True


def test_plan_limits_flag(app_env, monkeypatch):
    from app.core.config import get_settings
    from app.core.errors import AppError
    from app.core.plans import require_feature, require_within

    try:
        require_feature("free", "images")
        raise AssertionError("should be blocked")
    except AppError as e:
        assert e.code == "plan_required"
    require_feature("business", "images")
    try:
        require_within("pro", "team", 2)
        raise AssertionError("should be blocked")
    except AppError as e:
        assert e.code == "limit"
    monkeypatch.setattr(get_settings(), "plan_limits_enforced", False)
    require_feature("free", "images")
    require_within("free", "team", 10)


def test_demo_seed(app_env, monkeypatch):
    from app.core.config import get_settings
    from app.seed.demo import seed_demo

    monkeypatch.setattr(get_settings(), "demo_user_password", "demo-pass-123")
    assert "created" in seed_demo()
    assert "already exists" in seed_demo()
