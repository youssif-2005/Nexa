"""Workspace A must never read workspace B's files, logo links or Brand Kit (and the other way round)."""

from tests.conftest import BRAND, BUSINESS, png_bytes, signup


def _upload(c, data, name, purpose):
    r = c.post("/api/v1/files", files={"file": (name, data)}, data={"purpose": purpose})
    assert r.status_code == 201, r.text
    return r.json()


def _setup(c, email, name, color):
    signup(c, email=email)
    logo = _upload(c, png_bytes(color), "logo.png", "logo")
    data = _upload(c, b"product,sales\nlatte,10\n", "sales.csv", "data")
    kit = {**BRAND, "brand_name": name, "logo_url": logo["url"]}
    assert c.put("/api/v1/brand-kit", json=kit).status_code == 200
    assert c.put("/api/v1/business-profile", json={**BUSINESS, "name": name}).status_code == 200
    ws = c.get("/api/v1/auth/me").json()["workspace"]["id"]
    return {"logo": logo, "data": data, "ws": ws}


def test_workspace_a_cannot_read_workspace_b(client, make_client):
    a = client
    b = make_client()
    wa = _setup(a, "a@example.com", "Brand A", (200, 30, 30))
    wb = _setup(b, "b@example.com", "Brand B", (30, 30, 200))

    for me, other in ((a, wb), (b, wa)):
        # Files: metadata, the logo link, the data file, the list, delete.
        for f in (other["logo"], other["data"]):
            assert me.get(f"/api/v1/files/{f['id']}").status_code == 404
            assert me.get(f["url"]).status_code == 404
            assert me.delete(f"/api/v1/files/{f['id']}").status_code == 404
        own_ids = {f["id"] for f in me.get("/api/v1/files").json()}
        assert other["logo"]["id"] not in own_ids and other["data"]["id"] not in own_ids
        # The other workspace's logo link cannot be put into my Brand Kit or used for analysis.
        r = me.put("/api/v1/brand-kit", json={**BRAND, "logo_url": other["logo"]["url"]})
        assert r.status_code == 404
        r = me.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": other["logo"]["id"], "businessType": "cafe"})
        assert r.status_code == 404
        # Naming the other workspace explicitly is refused.
        assert me.get("/api/v1/brand-kit", headers={"X-Workspace-Id": other["ws"]}).status_code == 403
        assert me.get("/api/v1/files", headers={"X-Workspace-Id": other["ws"]}).status_code == 403

    # Each Brand Kit, its history and business profile hold only their own data.
    for c, name, own in ((a, "Brand A", wa), (b, "Brand B", wb)):
        kit = c.get("/api/v1/brand-kit").json()
        assert kit["brand_name"] == name and kit["logo_url"] == own["logo"]["url"]
        uid = c.get("/api/v1/auth/me").json()["id"]
        versions = c.get("/api/v1/brand-kit/versions").json()
        assert versions and all(v["changedBy"] == uid for v in versions)
        assert c.get("/api/v1/business-profile").json()["name"] == name
