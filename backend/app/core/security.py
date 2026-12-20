"""Passwords (Argon2), access tokens (JWT) and opaque one-time tokens (stored hashed)."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Response
from pwdlib import PasswordHash

from app.core.config import get_settings

ACCESS_COOKIE = "nexa_access"
REFRESH_COOKIE = "nexa_refresh"
_hasher = PasswordHash.recommended()  # Argon2id


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        # Same cost as a real check, so response time does not reveal unknown emails.
        _hasher.hash(password)
        return False
    return _hasher.verify(password, password_hash)


def utcnow() -> datetime:
    return datetime.now(UTC)


def create_access_token(user_id: str, workspace_id: str | None) -> str:
    s = get_settings()
    now = utcnow()
    payload = {
        "sub": user_id,
        "wid": workspace_id,
        "iat": now,
        "exp": now + timedelta(minutes=s.access_ttl_minutes),
        "typ": "access",
    }
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict | None:
    try:
        data = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    return data if data.get("typ") == "access" else None


def new_opaque_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def set_auth_cookies(response: Response, access: str, refresh: str) -> None:
    s = get_settings()
    common = {"httponly": True, "secure": s.cookie_secure, "samesite": "lax"}
    response.set_cookie(ACCESS_COOKIE, access, max_age=s.access_ttl_minutes * 60, path="/", **common)
    # The refresh cookie is only sent to the auth routes.
    response.set_cookie(REFRESH_COOKIE, refresh, max_age=s.refresh_ttl_days * 86400, path="/api/v1/auth", **common)


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth")
