"""One error format for the whole API:

{"error": {"code": "...", "message": "...", "details": {...}, "requestId": "..."}}

`code` matches the frontend's ApiError codes. `message` is short, friendly, and in the
caller's language (Accept-Language: ar | en, Arabic by default).
"""

import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("nexa")

MESSAGES: dict[str, dict[str, str]] = {
    "validation": {"ar": "في بيانات ناقصة أو مش مظبوطة.", "en": "Some fields are missing or invalid."},
    "unauthenticated": {"ar": "سجّل دخولك الأول.", "en": "Please sign in first."},
    "forbidden": {"ar": "مش مسموح لك تعمل ده.", "en": "You are not allowed to do this."},
    "not_found": {"ar": "مش لاقيين اللي بتدور عليه.", "en": "Not found."},
    "invalid_credentials": {"ar": "الإيميل أو الباسورد مش صح.", "en": "Wrong email or password."},
    "email_taken": {"ar": "الإيميل ده عليه حساب بالفعل.", "en": "This email already has an account."},
    "invalid_token": {"ar": "اللينك ده مش صالح أو انتهى.", "en": "This link is invalid or expired."},
    "wrong_password": {"ar": "الباسورد الحالي مش صح.", "en": "Your current password is wrong."},
    "duplicate": {"ar": "موجود بالفعل.", "en": "Already exists."},
    "limit": {"ar": "وصلت للحد المسموح.", "en": "You reached the limit."},
    "plan_required": {"ar": "الميزة دي مش في خطتك الحالية.", "en": "This feature is not in your plan."},
    "file_too_large": {"ar": "الملف أكبر من المسموح.", "en": "The file is too large."},
    "file_type": {"ar": "نوع الملف ده مش مدعوم.", "en": "This file type is not supported."},
    "data_file": {
        "ar": "مقدرناش نقرا الملف ده. اتأكد إنه Excel أو CSV أو Word سليم ومن غير ماكرو.",
        "en": "We could not read this file. Make sure it is a valid Excel, CSV or Word file without macros.",
    },
    "conflict": {
        "ar": "حالة البوست اتغيّرت، حدّث الصفحة وجرّب تاني.",
        "en": "The post changed in the meantime. Refresh and try again.",
    },
    "paused": {
        "ar": "النشر التلقائي متوقف. شغّله الأول.",
        "en": "Automation is paused. Turn it on first.",
    },
    "not_ready": {"ar": "الملف لسه بيتحلل.", "en": "The file is still being analyzed."},
    "rate_limited": {
        "ar": "محاولات كتير، استنى دقيقة وجرّب تاني.",
        "en": "Too many attempts, wait a minute and try again.",
    },
    "csrf": {"ar": "الطلب مرفوض.", "en": "Request rejected."},
    "no_credits": {
        "ar": "رصيد الكريديت خلص. رقّي خطتك أو استنى التجديد.",
        "en": "You are out of credits. Upgrade or wait for the renewal.",
    },
    "spend_cap": {
        "ar": "وصلنا لحد الاستخدام الشهري للذكاء الاصطناعي. جرّب الشهر الجاي أو كلّمنا.",
        "en": "The monthly AI usage limit was reached. Try next month or contact us.",
    },
    "ai_unavailable": {
        "ar": "الذكاء الاصطناعي مش متاح دلوقتي، والكريديت ما اتحسبش. جرّب تاني كمان شوية.",
        "en": "AI is not available right now and no credits were used. Try again soon.",
    },
    "ai_refused": {
        "ar": "مقدرناش نعمل الطلب ده. غيّر الكلام شوية وجرّب تاني، والكريديت ما اتحسبش.",
        "en": "We could not do this request. Rephrase it and try again; no credits were used.",
    },
    "unknown": {
        "ar": "حصلت مشكلة عندنا، جرّب تاني كمان شوية.",
        "en": "Something went wrong on our side. Try again soon.",
    },
}

STATUS_CODES = {
    401: "unauthenticated",
    403: "forbidden",
    404: "not_found",
    405: "not_found",
    413: "file_too_large",
    429: "rate_limited",
}


class AppError(Exception):
    def __init__(
        self, code: str, status: int = 400, details: dict[str, Any] | None = None, headers: dict | None = None
    ):
        super().__init__(code)
        self.code = code
        self.status = status
        self.details = details or {}
        self.headers = headers


def _lang(request: Request) -> str:
    return "en" if request.headers.get("accept-language", "ar").lower().startswith("en") else "ar"


def error_response(request: Request, code: str, status: int, details: dict | None = None, headers: dict | None = None):
    rid = getattr(request.state, "request_id", None) or f"req_{uuid.uuid4().hex[:12]}"
    message = MESSAGES.get(code, MESSAGES["unknown"])[_lang(request)]
    body = {"error": {"code": code, "message": message, "details": details or {}, "requestId": rid}}
    return JSONResponse(body, status_code=status, headers=headers)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError):
        return error_response(request, exc.code, exc.status, exc.details, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")]
            fields[".".join(loc) or "_"] = err.get("type", "invalid")
        return error_response(request, "validation", 422, {"fields": fields})

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        return error_response(request, STATUS_CODES.get(exc.status_code, "unknown"), exc.status_code)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        # Log the type and request id only: exception text can contain user data.
        log.error(
            "unhandled %s on %s %s (%s)",
            type(exc).__name__,
            request.method,
            request.url.path,
            getattr(request.state, "request_id", "-"),
            exc_info=exc,
        )
        return error_response(request, "unknown", 500)
