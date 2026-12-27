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
    "consent_required": {
        "ar": "لازم توافق الأول إن MINTA ينشر ويرد على العملاء من خلال البوت ده.",
        "en": "Please agree first that MINTA may post and reply through this bot.",
    },
    "tg_invalid_token": {
        "ar": "التوكن ده مش شغال. انسخه تاني كامل من @BotFather (السطر اللي تحت HTTP API) وجرّب.",
        "en": "This token does not work. Copy it again in full from @BotFather (the line under HTTP API).",
    },
    "tg_network": {
        "ar": "مقدرناش نوصل لتليجرام دلوقتي. جرّب تاني كمان شوية.",
        "en": "We could not reach Telegram right now. Try again in a moment.",
    },
    "tg_rate_limited": {
        "ar": "تليجرام طالب نستنى شوية. جرّب تاني بعد دقيقة.",
        "en": "Telegram asked us to wait. Try again in a minute.",
    },
    "tg_bot_in_use": {
        "ar": "البوت ده متربط بحساب تاني على MINTA. اعمل بوت جديد من @BotFather واستخدمه هنا.",
        "en": "This bot is connected to another MINTA account. Create a new bot with @BotFather.",
    },
    "tg_not_connected": {"ar": "اربط بوت تليجرام الأول.", "en": "Connect a Telegram bot first."},
    "tg_bad_channel": {
        "ar": "اكتب يوزر القناة زي @mychannel أو لينكها زي t.me/mychannel.",
        "en": "Enter the channel username like @mychannel or its link like t.me/mychannel.",
    },
    "tg_chat_not_found": {
        "ar": "مش لاقيين القناة دي. اتأكد من اليوزر. ولو القناة خاصة: ضيف البوت أدمن فيها، وهتظهرلك هنا لوحدها.",
        "en": "We cannot find this channel. Check the username. For a private channel, add the bot as an "
        "admin and it will show up here by itself.",
    },
    "tg_not_channel": {
        "ar": "ده مش قناة. MINTA بينشر في قنوات تليجرام (Channel) بس، مش جروبات.",
        "en": "This is not a channel. MINTA posts to Telegram channels only, not groups.",
    },
    "tg_not_admin": {
        "ar": "البوت مش أدمن في القناة. من إعدادات القناة: Administrators ثم Add Admin، واختار البوت.",
        "en": "The bot is not an admin of the channel. In the channel settings: Administrators, Add Admin, "
        "then pick the bot.",
    },
    "tg_cannot_post": {
        "ar": "البوت أدمن بس من غير صلاحية النشر. فعّل له Post Messages من صلاحيات الأدمن.",
        "en": "The bot is an admin without permission to post. Turn on Post Messages in its admin rights.",
    },
    "tg_owner_not_linked": {
        "ar": "اربط حسابك على تليجرام الأول (الخطوة 3) علشان نقدر نبعتلك رسالة التجربة.",
        "en": "Link your own Telegram account first (step 3) so we can send you the test message.",
    },
    "tg_owner_blocked": {
        "ar": "مقدرناش نبعتلك: شكلك قفلت البوت أو مسحت الشات. افتح البوت تاني واربط حسابك من جديد.",
        "en": "We could not message you: the bot seems blocked or the chat was deleted. Link your account again.",
    },
    "tg_key_missing": {
        "ar": "إعدادات تشفير التوكنات ناقصة على السيرفر. كلّم الدعم.",
        "en": "Token encryption is not configured on the server. Contact support.",
    },
    "caption_too_long": {
        "ar": "الكلام طويل على تليجرام. البوست اللي فيه صورة بياخد 1024 حرف بس، والبوست الكلام بس 4096. قصّره شوية.",
        "en": "Too long for Telegram: a post with an image takes 1024 characters, a text post 4096. Shorten it.",
    },
    "already_planned": {
        "ar": "خطة الأسبوع الجاي معمولة خلاص. تقدر تعدّل البوستات من الطابور.",
        "en": "Next week is already planned. You can edit the posts in the queue.",
    },
    "autopilot_not_configured": {
        "ar": "ظبط الأيام والمواعيد في الطيار الآلي الأول.",
        "en": "Set the days and times in Autopilot first.",
    },
    "campaign_scheduled": {
        "ar": "الحملة دي اتجدولت خلاص.",
        "en": "This campaign is already scheduled.",
    },
    "style_too_many": {
        "ar": "أقصى عدد 5 صور. امسح صورة الأول لو عايز تضيف غيرها.",
        "en": "Up to 5 screenshots. Delete one first to add another.",
    },
    "style_image_invalid": {
        "ar": "الصورة دي مش مناسبة: لازم تكون سكرين شوت واضحة لبوست (مش صغيرة أوي ولا طويلة أوي).",
        "en": "This image does not work: use a clear screenshot of one post (not tiny, not extremely long).",
    },
    "style_rect_invalid": {
        "ar": "ظبط المربعين: لازم يكونوا جوه الصورة، ومش صغيرين أوي، ومش فوق بعض.",
        "en": "Adjust the two boxes: inside the image, not too small, and not on top of each other.",
    },
    "style_original_gone": {
        "ar": "الصورة الأصلية اتمسحت بعد التأكيد. ارفعها تاني لو عايز تقصها من جديد.",
        "en": "The original screenshot was deleted after you confirmed. Upload it again to crop it again.",
    },
    "style_crop_first": {"ar": "حدد المربعين الأول.", "en": "Mark the two boxes first."},
    "style_no_screenshots": {
        "ar": "أكّد صورة واحدة على الأقل (والأفضل من 3 لـ 5) قبل التحليل.",
        "en": "Confirm at least one screenshot (3 to 5 is best) before the analysis.",
    },
    "style_not_analyzed": {"ar": "حلّل البوستات الأول.", "en": "Analyze your posts first."},
    "style_needs_brand_kit": {"ar": "احفظ هوية البراند الأول.", "en": "Save your Brand Kit first."},
    "style_template_not_found": {"ar": "القالب ده مش موجود.", "en": "This template was not found."},
    "product_not_found": {"ar": "المنتج ده مش موجود.", "en": "This product was not found."},
    "product_photo_not_found": {"ar": "الصورة دي مش موجودة.", "en": "This photo was not found."},
    "product_too_many_photos": {
        "ar": "أقصى حاجة 6 صور للمنتج. امسح صورة الأول.",
        "en": "6 photos per product at most. Delete one first.",
    },
    "product_photo_invalid": {
        "ar": "الصورة دي مش هتنفع: لازم تكون 300 بكسل على الأقل في كل ناحية، ومش طويلة أو عريضة أوي.",
        "en": "This photo will not work: it must be at least 300 px on each side and not too long or wide.",
    },
    "cutout_not_ready": {
        "ar": "قص الخلفية لسه ما خلصش. استنى ثواني وجرّب تاني.",
        "en": "The background removal is not finished yet. Wait a few seconds and try again.",
    },
    "cutout_failed": {
        "ar": "ما قدرناش نفصل المنتج عن الخلفية. صوّره على سطح سادة لونه مختلف عنه، أو استخدم الصورة الأصلية.",
        "en": "We could not separate the product from the background. Shoot it on a plain surface of a different "
        "color, or use the original photo.",
    },
    "product_no_photos": {
        "ar": "ارفع صورة واحدة على الأقل للمنتج الأول.",
        "en": "Upload at least one photo of the product first.",
    },
    "product_ads_mode_b_unavailable": {
        "ar": "وضع المشهد بالذكاء الاصطناعي لسه تجريبي ومقفول. استخدم صورة منتجك الحقيقية.",
        "en": "The AI scene mode is experimental and turned off. Use your real product photo.",
    },
    "product_ad_regenerate": {
        "ar": "إعلانات المنتج بتتعمل تاني من صفحة المنتج أو استوديو الصور، مش من هنا.",
        "en": "Product ads are made again from the product or Image Studio, not here.",
    },
    "telegram_not_connected": {
        "ar": "اربط بوت تليجرام الأول من صفحة الربط.",
        "en": "Connect your Telegram bot first on the Integrations page.",
    },
    "reply_not_sent": {
        "ar": "الرد ما اتبعتش للعميل. ممكن يكون قفل البوت، جرّب تاني بعد شوية.",
        "en": "The reply was not sent. The customer may have blocked the bot; try again later.",
    },
    "fb_not_configured": {
        "ar": "ربط فيسبوك لسه مش متظبط على السيرفر (بيانات تطبيق ميتا ناقصة).",
        "en": "Facebook is not set up on the server yet (the Meta app details are missing).",
    },
    "auto_confirm_required": {
        "ar": "النشر التلقائي الكامل محتاج تأكيد صريح منك الأول.",
        "en": "Fully automatic publishing needs your explicit confirmation first.",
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
    "workspace_suspended": {
        "ar": "الحساب ده موقوف مؤقتاً من إدارة MINTA. كلّمنا عشان نرجّعه.",
        "en": "This account is suspended by the MINTA team. Contact us to restore it.",
    },
    "signups_closed": {
        "ar": "التسجيل مقفول دلوقتي. جرّب تاني بعدين.",
        "en": "Sign-up is closed right now. Please try again later.",
    },
    "admin_exists": {"ar": "الإيميل ده أدمن بالفعل.", "en": "This email is already an admin."},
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
    "video_busy": {
        "ar": "فيه فيديو لسه بيتعمل. استناه يخلص وبعدين اعمل التاني.",
        "en": "A video is still being made. Wait for it to finish, then start another.",
    },
    "video_not_configured": {
        "ar": "عمل الفيديو مش متاح دلوقتي.",
        "en": "Making videos is not available right now.",
    },
    "video_unavailable": {
        "ar": "الفيديو ما اتعملش، والكريديت رجعلك. جرّب تاني كمان شوية.",
        "en": "The video was not made and your credits were returned. Try again soon.",
    },
    "video_blocked": {
        "ar": "موديل الفيديو رفض الفكرة دي. عدّلها وجرّب تاني.",
        "en": "The video model refused this idea. Edit it and try again.",
    },
    "image_blocked": {
        "ar": "نموذج الصور رفض الطلب ده لأسباب أمان. غيّر وصف الصورة شوية وجرّب تاني، والكريديت ما اتحسبش.",
        "en": "The image model refused this for safety reasons. Rephrase it and try again; no credits were used.",
    },
    "image_quota": {
        "ar": "خلصنا الحد المسموح لعمل الصور دلوقتي. جرّب تاني بعد شوية، والكريديت ما اتحسبش.",
        "en": "The image quota is used up for now. Try again later; no credits were used.",
    },
    "image_unavailable": {
        "ar": "خدمة الصور مش متاحة دلوقتي. جرّب تاني كمان شوية، والكريديت ما اتحسبش.",
        "en": "The image service is not available right now. Try again soon; no credits were used.",
    },
    "image_not_configured": {
        "ar": "خدمة الصور مش متظبطة على السيرفر. كلّم الدعم.",
        "en": "The image service is not configured on the server. Contact support.",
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
