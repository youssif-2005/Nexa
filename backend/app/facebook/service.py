"""Facebook Page publishing (decision META-FB): connect a Page with Facebook Login for Business, then publish.

Connect flow (server-side authorization code flow, Graph API version from META_GRAPH_VERSION):
1. POST /integrations/facebook/connect (owner consent) returns the Meta login URL with our config_id and a
   signed `state` bound to the workspace, the user and a 15-minute expiry.
2. Meta sends the browser to /integrations/facebook/callback with `code` and `state`. The code is exchanged
   (with the app secret, server-side only) for a user token, then for a long-lived one, and /me/accounts gives
   the Pages the owner manages, each with its Page token (long-lived, since the user token was).
3. One Page: connected at once. Several: the owner picks one in MINTA. Until then the list (with tokens) is kept
   only encrypted. The user token is never stored.

Publishing: text posts go to POST /{page}/feed (message); image posts go to POST /{page}/photos with the file
as multipart `source` and the text as `caption`. Errors map to ChannelError like Telegram's: network and Meta's
transient errors are retried, an expired or revoked token marks the connection and stops.
"""

import hashlib
import hmac
import json
import logging
import secrets
import time
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.automation import clock
from app.automation.channels import ChannelError, PublishResult
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.facebook import graph
from app.facebook.graph import GraphError
from app.models import ChannelConnection, Post
from app.telegram.service import decrypt, encrypt

log = logging.getLogger("nexa.facebook")

PLATFORM = "facebook"
STATE_TTL_S = 15 * 60
CALLBACK_PATH = "/api/v1/integrations/facebook/callback"
TEXT_LIMIT = 63206  # Facebook's post length limit


# ---------- configuration ----------


def configured() -> bool:
    s = get_settings()
    return bool(s.meta_app_id and s.meta_app_secret and s.meta_config_id)


def redirect_uri() -> str:
    return get_settings().frontend_url.rstrip("/") + CALLBACK_PATH


def _need_config() -> None:
    if not configured():
        raise AppError("fb_not_configured", 503)


# ---------- state (CSRF protection for the login round trip) ----------


def _state_key() -> bytes:
    return hashlib.sha256(("nexa-fb-state|" + get_settings().jwt_secret).encode()).digest()


def sign_state(wid: str, uid: str, now: float | None = None) -> str:
    exp = int((now or time.time()) + STATE_TTL_S)
    body = f"{wid}.{uid}.{exp}.{secrets.token_urlsafe(8)}"
    sig = hmac.new(_state_key(), body.encode(), hashlib.sha256).hexdigest()[:32]
    return f"{body}.{sig}"


def verify_state(state: str, wid: str, uid: str) -> bool:
    try:
        s_wid, s_uid, exp, nonce, sig = state.split(".")
    except ValueError:
        return False
    body = f"{s_wid}.{s_uid}.{exp}.{nonce}"
    good = hmac.new(_state_key(), body.encode(), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(good, sig):
        return False
    return s_wid == wid and s_uid == uid and exp.isdigit() and int(exp) >= time.time()


# ---------- connection ----------


def _row(db: Session, wid: str) -> ChannelConnection | None:
    return db.scalar(select(ChannelConnection).where(ChannelConnection.workspace_id == wid,
                                                     ChannelConnection.platform == PLATFORM))  # fmt: skip


def get_conn(db: Session, wid: str) -> ChannelConnection | None:
    row = _row(db, wid)
    return row if row is not None and row.status == "connected" else None


def ready(conn: ChannelConnection | None) -> bool:
    return bool(conn and conn.status == "connected" and conn.channel_id and conn.last_error != "invalid_token")


def out(db: Session, wid: str) -> dict:
    row = _row(db, wid)
    base = {"configured": configured(), "connected": False, "ready": False, "page": None, "choices": None,
            "lastError": None, "connectedAt": None, "redirectUri": redirect_uri()}  # fmt: skip
    if row is None:
        return base
    if row.status == "choosing":
        return {**base, "choices": row.detected_channel or []}
    return {**base, "connected": True, "ready": ready(row), "page": {"id": row.channel_id, "name": row.channel_title},
            "lastError": row.last_error,
            "connectedAt": row.connected_at.isoformat() if row.connected_at else None}  # fmt: skip


def login_url(db: Session, wid: str, uid: str, consent: bool) -> dict:
    """Step 1. The owner agreed that MINTA may publish to the Page they choose (explicit consent first)."""
    _need_config()
    if not consent:
        raise AppError("consent_required", 422)
    s = get_settings()
    q = {"client_id": s.meta_app_id, "redirect_uri": redirect_uri(), "state": sign_state(wid, uid),
         "config_id": s.meta_config_id, "response_type": "code"}  # fmt: skip
    return {"url": f"{s.meta_dialog_base}/{s.meta_graph_version}/dialog/oauth?{urlencode(q)}"}


def _exchange(code: str) -> str:
    s = get_settings()
    short = graph.call("GET", "oauth/access_token", params={
        "client_id": s.meta_app_id, "client_secret": s.meta_app_secret, "redirect_uri": redirect_uri(), "code": code,
    })  # fmt: skip
    token = short.get("access_token")
    if not token:
        raise GraphError("bad_request")
    try:
        long = graph.call("GET", "oauth/access_token", params={
            "grant_type": "fb_exchange_token", "client_id": s.meta_app_id, "client_secret": s.meta_app_secret,
            "fb_exchange_token": token,
        })  # fmt: skip
        token = long.get("access_token") or token
    except GraphError as e:
        log.info("long-lived token exchange failed (%s); using the short-lived one", e.code)
    return token


def _pages(user_token: str) -> list[dict]:
    body = graph.call("GET", "me/accounts", params={"fields": "id,name,access_token,tasks", "limit": 100,
                                                     "access_token": user_token})  # fmt: skip
    pages = []
    for p in body.get("data") or []:
        tasks = p.get("tasks")
        if not p.get("access_token") or (tasks is not None and "CREATE_CONTENT" not in tasks):
            continue  # the owner cannot post on this Page
        pages.append({"id": str(p["id"]), "name": str(p.get("name") or "")[:255], "token": p["access_token"]})
    return pages


def finish_login(db: Session, wid: str, uid: str, code: str | None, state: str | None, error: str | None) -> str:
    """Step 2 (the callback). Returns the outcome for the redirect: connected | choose | <error code>."""
    if not state or not verify_state(state, wid, uid):
        return "fb_bad_state"
    if error or not code:
        return "fb_cancelled"
    if not configured():
        return "fb_not_configured"
    try:
        pages = _pages(_exchange(code))
    except GraphError as e:
        log.info("facebook login failed: %s", e.code)
        return "fb_login_failed"
    if not pages:
        return "fb_no_pages"
    row = _row(db, wid)
    if row is None:
        row = ChannelConnection(id=new_id("chc"), workspace_id=wid, platform=PLATFORM)
        db.add(row)
    row.consent_at, row.consent_by, row.last_error = clock.now(), uid, None
    if len(pages) == 1:
        _connect(row, pages[0])
        db.commit()
        return "connected"
    row.status = "choosing"
    row.credentials_enc = encrypt(json.dumps({"pages": pages}))
    row.detected_channel = [{"id": p["id"], "name": p["name"]} for p in pages]
    row.channel_id = row.channel_title = None
    db.commit()
    return "choose"


def _connect(row: ChannelConnection, page: dict) -> None:
    row.status = "connected"
    row.credentials_enc = encrypt(json.dumps({"token": page["token"]}))
    row.channel_id, row.channel_title, row.channel_ok = page["id"], page["name"], True
    row.detected_channel = None
    row.token_mask = None
    row.connected_at = clock.now()


def choose_page(db: Session, wid: str, page_id: str) -> dict:
    row = _row(db, wid)
    if row is None or row.status != "choosing" or not row.credentials_enc:
        raise AppError("not_found", 404)
    pages = json.loads(decrypt(row.credentials_enc)).get("pages") or []
    page = next((p for p in pages if p["id"] == page_id), None)
    if page is None:
        raise AppError("not_found", 404)
    _connect(row, page)
    db.commit()
    return out(db, wid)


def disconnect(db: Session, wid: str) -> None:
    row = _row(db, wid)
    if row is not None:
        db.delete(row)  # the encrypted Page token goes with it; reconnecting asks for consent again
        db.commit()


def _token(conn: ChannelConnection) -> str:
    return json.loads(decrypt(conn.credentials_enc))["token"]


# ---------- publishing ----------


class FacebookAdapter:
    platform = PLATFORM

    def publish(self, db: Session, post: Post) -> PublishResult:
        from app.telegram.service import _image

        conn = get_conn(db, post.workspace_id)
        if conn is None:
            raise ChannelError("not_connected", retryable=False)
        if not ready(conn):
            raise ChannelError("channel_not_ready", retryable=False)
        if len(post.caption) > TEXT_LIMIT:
            raise ChannelError("too_long", retryable=False)
        try:
            token = _token(conn)
        except AppError:
            raise ChannelError("not_connected", retryable=False) from None
        image = _image(db, post)
        try:
            if image is None:
                body = graph.call("POST", f"{conn.channel_id}/feed",
                                  data={"message": post.caption, "access_token": token})  # fmt: skip
                return PublishResult(external_id=str(body["id"]))
            content, mime = image
            data = {"caption": post.caption, "published": "true", "access_token": token}
            if isinstance(content, str):  # a public https URL
                body = graph.call("POST", f"{conn.channel_id}/photos", data={**data, "url": content})
            else:
                ext = "png" if "png" in (mime or "") else "jpg"
                body = graph.call("POST", f"{conn.channel_id}/photos", data=data,
                                  files={"source": (f"post.{ext}", content, mime or "image/png")})  # fmt: skip
            return PublishResult(external_id=str(body.get("post_id") or body["id"]))
        except GraphError as e:
            raise self._error(conn, e) from None

    @staticmethod
    def _error(conn: ChannelConnection, e: GraphError) -> ChannelError:
        if e.code == "rate_limited":
            return ChannelError("rate_limited", retryable=True, retry_after=e.retry_after or 600)
        if e.code in ("network", "server"):
            return ChannelError(e.code, retryable=True)
        if e.code == "invalid_token":
            conn.last_error = "invalid_token"
            return ChannelError("invalid_token", retryable=False)
        if e.code == "permission":
            conn.last_error = "fb_permission"
            return ChannelError("fb_permission", retryable=False)
        return ChannelError(e.code, retryable=False)  # unknown_outcome, blocked, bad_request
