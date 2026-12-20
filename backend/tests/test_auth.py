from tests.conftest import signup


def test_signup_sets_session_and_me(client):
    user = signup(client)
    assert user["email"] == "owner@example.com"
    assert user["plan"] == "free"
    assert user["onboardingComplete"] is False
    assert user["workspace"]["role"] == "owner"
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["id"] == user["id"]


def test_password_is_hashed(client):
    signup(client)
    from sqlalchemy import select

    from app.db.session import get_db
    from app.models import User

    db = next(get_db())
    u = db.scalar(select(User))
    assert u.password_hash.startswith("$argon2")
    assert "secret123" not in u.password_hash


def test_signup_validation_and_duplicate(client):
    r = client.post("/api/v1/auth/signup", json={"name": "A", "email": "bad", "password": "short"})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation"
    assert {"name", "email", "password"} <= set(err["details"]["fields"])
    signup(client, email="Dup@Example.com")
    r = client.post("/api/v1/auth/signup", json={"name": "Again", "email": "dup@example.com", "password": "secret123"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "email_taken"


def test_login_logout_and_wrong_password(client, make_client):
    signup(client)
    other = make_client()
    r = other.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "nope12345"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_credentials"
    r = other.post("/api/v1/auth/login", json={"email": "OWNER@example.com", "password": "secret123"})
    assert r.status_code == 200
    assert other.get("/api/v1/auth/me").status_code == 200
    other.post("/api/v1/auth/logout")
    assert other.get("/api/v1/auth/me").status_code == 401


def test_unknown_email_same_error(client):
    r = client.post("/api/v1/auth/login", json={"email": "ghost@example.com", "password": "secret123"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_credentials"


def test_refresh_rotates_and_cannot_be_reused(client):
    signup(client)
    old = client.cookies.get("nexa_refresh")
    assert client.post("/api/v1/auth/refresh").status_code == 200
    assert client.cookies.get("nexa_refresh") != old
    # Send the old (already used) refresh token again: it must be refused.
    assert client.post("/api/v1/auth/refresh", headers={"Cookie": f"nexa_refresh={old}"}).status_code == 401


def test_csrf_header_required(make_client):
    from fastapi.testclient import TestClient

    from app.main import create_app

    with TestClient(create_app()) as bare:
        r = bare.post("/api/v1/auth/signup", json={"name": "No", "email": "x@example.com", "password": "secret123"})
        assert r.status_code == 403
        assert r.json()["error"]["code"] == "csrf"


def test_error_message_language(client):
    r = client.post(
        "/api/v1/auth/login", json={"email": "ghost@example.com", "password": "x"}, headers={"Accept-Language": "en"}
    )
    assert r.json()["error"]["message"] == "Wrong email or password."
    r = client.post("/api/v1/auth/login", json={"email": "ghost@example.com", "password": "x"})
    assert "الباسورد" in r.json()["error"]["message"]
    assert r.json()["error"]["requestId"].startswith("req_")


def test_rate_limit_on_login(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "auth_rate_limit_per_minute", 3)
    codes = [
        client.post("/api/v1/auth/login", json={"email": "a@example.com", "password": "x"}).status_code
        for _ in range(4)
    ]
    assert codes == [401, 401, 401, 429]


def test_forgot_and_reset_password(client, make_client, app_env):
    signup(client)
    r = client.post("/api/v1/auth/password/forgot", json={"email": "owner@example.com"})
    assert r.json() == {"sent": True}
    # Unknown emails get the same answer and no mail.
    assert client.post("/api/v1/auth/password/forgot", json={"email": "ghost@example.com"}).json() == {"sent": True}
    mails = list((app_env / "outbox").glob("*.txt"))
    assert len(mails) == 1
    text = mails[0].read_text(encoding="utf-8")
    token = text.split("token=")[1].split()[0]
    r = client.post("/api/v1/auth/password/reset", json={"token": token, "password": "newpass123"})
    assert r.status_code == 200
    # The link works once, and old sessions end.
    r = client.post("/api/v1/auth/password/reset", json={"token": token, "password": "newpass123"})
    assert r.json()["error"]["code"] == "invalid_token"
    assert client.post("/api/v1/auth/refresh").status_code == 401
    c2 = make_client()
    assert (
        c2.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "newpass123"}).status_code == 200
    )


def test_profile_and_password_change(client):
    signup(client)
    r = client.patch("/api/v1/account", json={"name": "Kareem", "phone": "010 1234 5678"})
    assert r.status_code == 200
    assert r.json()["name"] == "Kareem"
    assert r.json()["phone"] == "01012345678"
    assert client.patch("/api/v1/account", json={"phone": "123"}).status_code == 422
    r = client.post("/api/v1/account/password", json={"current": "wrong", "next": "another123"})
    assert r.json()["error"]["code"] == "wrong_password"
    assert (
        client.post("/api/v1/account/password", json={"current": "secret123", "next": "another123"}).status_code == 200
    )
