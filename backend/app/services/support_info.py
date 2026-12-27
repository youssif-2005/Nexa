# ruff: noqa: E501  (long answers read better on one line)
"""What MINTA's support bot knows about MINTA. One place for the facts: the model reads them all, and without a
model `match` picks one answer by keywords. Prices, credits and plan features come from the real config."""

import re

from app.ai.config import credit_prices
from app.core.plans import PLANS, plan_value

PLAN_NAMES = {"free": {"ar": "المجانية", "en": "Free"}, "pro": {"ar": "Pro", "en": "Pro"},
              "business": {"ar": "Business", "en": "Business"}}  # fmt: skip

_HUMAN = ("حد يكلمني", "اكلم حد", "شخص", "موظف", "بني ادم", "انسان", "الادمن", "خدمه العملا", "الدعم", "كلمني", "كلموني",
          "human", "real person", "agent", "someone from")  # fmt: skip
_PROBLEM = ("مشكل", "مش شغال", "مش بيشتغل", "مش راضي", "عطل", "شكوي", "اتخصم", "استرجاع", "استرد", "ايرور", "غلط",
            "مش عارف ادخل", "problem", "not working", "doesn't work", "broken", "error", "bug", "refund", "charged",
            "complain")  # fmt: skip
_HELLO = ("اهلا", "هاي", "سلام", "السلام", "صباح", "مساء", "ازيك", "hi", "hello", "hey")
_THANKS = ("شكرا", "متشكر", "تسلم", "thanks", "thank you")


def norm(text: str) -> str:
    text = re.sub(r"[\u064b-\u0652\u0640]", "", text)  # vowel marks and tatweel
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي")):
        text = text.replace(a, b)
    return " ".join(text.lower().split())


def _plans_with(feature: str, lang: str) -> str:
    names = [PLAN_NAMES[p["id"]][lang] for p in PLANS if plan_value(p["id"], feature)]
    return (" و" if lang == "ar" else " and ").join(names)


def _plan_line(p: dict, lang: str) -> str:
    name, credits = PLAN_NAMES[p["id"]][lang], p["credits"]
    if lang == "ar":
        price = "ببلاش" if not p["monthlyPrice"] else (
            f"{p['monthlyPrice']} جنيه في الشهر، أو {p['yearlyMonthlyPrice']} في الشهر لو الدفع سنوي")  # fmt: skip
        return f"- {name}: {price}، و{credits} كريديت كل شهر."
    price = "free" if not p["monthlyPrice"] else (
        f"EGP {p['monthlyPrice']} a month, or {p['yearlyMonthlyPrice']} a month billed yearly")  # fmt: skip
    return f"- {name}: {price}, with {credits} credits every month."


def topics(lang: str) -> list[tuple[str, tuple[str, ...], str]]:
    """(id, keywords already normalized, answer)."""
    ar = lang == "ar"
    cost = credit_prices()
    plans = "\n".join(_plan_line(p, lang) for p in PLANS)

    def with_(feature: str) -> str:
        return _plans_with(feature, lang)

    return [
        ("plans", ("باقه", "باقات", "سعر", "اسعار", "بكام", "تكلفه", "كام جنيه", "price", "pricing", "plan", "cost", "how much"),
         f"الباقات:\n{plans}\nالأسعار دي تجريبية دلوقتي ومفيش دفع حقيقي." if ar else
         f"The plans:\n{plans}\nThese are trial prices for now, and no real payment is taken."),
        ("subscribe", ("اشترك", "اشتراك", "ارقي", "ترقيه", "ادفع", "الدفع", "subscribe", "upgrade", "pay", "sign up"),
         "عشان تشترك أو تغيّر باقتك: افتح \"الإعدادات والاشتراك\"، وبعدها \"الباقة والكريديت\"، واختار الباقة وأكّد. الرصيد الجديد بيبدأ على طول. الدفع تجريبي دلوقتي، ومش هنطلب بيانات كارت." if ar else
         'To subscribe or change your plan: open "Settings and billing", then "Plan and credits", pick a plan and confirm. The new credits start right away. Payment is a demo for now, and no card details are asked for.'),
        ("cancel", ("الغي", "الغاء", "انزل لباقه", "المجانيه", "cancel", "downgrade", "unsubscribe"),
         "تقدر ترجع للباقة المجانية في أي وقت من \"الإعدادات والاشتراك\"، وبعدها \"الباقة والكريديت\". رصيدك هيبقى رصيد الباقة المجانية، وشغلك بيفضل محفوظ." if ar else
         'You can go back to the Free plan any time from "Settings and billing", then "Plan and credits". Your credits become the Free plan\'s credits, and your work stays saved.'),
        ("credits", ("كريديت", "رصيد", "credit", "balance"),
         f"الكريديت هو رصيد التوليد بالذكاء الاصطناعي، وبيتجدد كل 30 يوم. البوست بـ {cost['content_post']}، ومجموعة الصور الإعلانية بـ {cost['image_ad']}، وحملة المناسبة بـ {cost['occasion_campaign']}. MINTA بيوريك التكلفة قبل ما تولّد. لو الرصيد خلص، استنى التجديد أو رقّي الباقة." if ar else
         f"Credits are your balance for AI generations, and they renew every 30 days. A post costs {cost['content_post']}, a set of ad images {cost['image_ad']}, and an occasion campaign {cost['occasion_campaign']}. MINTA shows the cost before you generate. If you run out, wait for the renewal or upgrade."),
        ("channels", ("انستجرام", "انستا", "فيسبوك", "واتساب", "تليجرام", "منصات", "اربط", "ربط", "instagram", "facebook", "whatsapp", "telegram", "connect", "platforms"),
         "تقدر تنشر من MINTA على تليجرام وصفحات فيسبوك، والربط من صفحة \"الربط بالمنصات\". إنستجرام وواتساب لسه مش متاحين." if ar else
         'MINTA can publish to Telegram and Facebook Pages. Connect them from the "Integrations" page. Instagram and WhatsApp are not available yet.'),
        ("autopilot", ("اوتوبايلوت", "الطيار الالي", "تلقائي", "جدوله", "اجدول", "ينشر", "موافق", "autopilot", "schedule", "automatic", "approval"),
         f"الأوتوبايلوت بيجهّز خطة بوستات ويجدولها، وموجود في باقات {with_('autopilot')}. الوضع الافتراضي إن مفيش بوست بيتنشر غير بموافقتك، والبوست اللي ميعاده يعدّي من غير موافقة مش بيتنشر." if ar else
         f"Autopilot prepares a plan of posts and schedules them. It is in the {with_('autopilot')} plans. By default nothing is published without your approval, and a post whose time passes without approval is not published."),
        ("occasions", ("مناسبات", "رمضان", "العيد", "عيد الام", "occasion", "ramadan", "eid", "campaign"),
         "تقويم المناسبات بيجهّزلك حملة قبل المناسبة بـ 7 لـ 14 يوم: فكرة عرض، وبوست تهنئة، وبوست إعلان. المناسبات الدينية والوطنية بتستنى موافقتك دايماً." if ar else
         "The occasions calendar prepares a campaign 7 to 14 days ahead: an offer idea, a greeting post and an announcement. Religious and national occasions always wait for your approval."),
        ("images", ("صوره", "صور", "تصميم", "image", "picture", "design"),
         f"استوديو الصور بيعمل صور إعلانية بألوان وهوية البراند بتاعك، وتقدر تستخدم صور منتجاتك الحقيقية من صفحة \"منتجاتي\". موجود في باقات {with_('images')}." if ar else
         f'Image Studio makes ad images in your brand\'s colors and identity, and you can use your real product photos from "My products". It is in the {with_("images")} plans.'),
        ("chatbot", ("بوت", "يرد علي العملا", "عملائي", "chatbot", "bot", "reply to customers"),
         f"بوت خدمة العملاء بيرد على عملائك على تليجرام من المعلومات اللي تكتبها: المواعيد والمكان والأسعار. جهّزه من صفحة \"البوت والرسايل\"، وموجود في باقات {with_('chatbot')}." if ar else
         f'The customer chatbot answers your customers on Telegram from the info you write: hours, location and prices. Set it up from the "Chatbot and inbox" page. It is in the {with_("chatbot")} plans.'),
        ("analyst", ("بيانات", "تحليل", "مبيعات", "اكسل", "شيت", "analy", "data", "excel", "sales", "sheet"),
         "محلل البيانات بيقرأ شيت المبيعات بتاعك (Excel أو CSV أو Word)، ويطلعلك ملخص ورسوم، وتقدر تسأله عن بياناتك بالعربي. موجود في كل الباقات." if ar else
         "The data analyst reads your sales file (Excel, CSV or Word), gives you a summary and charts, and answers questions about your data. It is in every plan."),
        ("competitors", ("منافس", "competitor", "swot"),
         f"تحليل المنافسين بيقارنك بمنافسيك من المعلومات اللي تضيفها عنهم، ويطلعلك تحليل SWOT وتوصيات. موجود في باقات {with_('competitors')}." if ar else
         f"Competitor analysis compares you with your competitors from the info you add about them, and gives you a SWOT and recommendations. It is in the {with_('competitors')} plans."),
        ("content", ("بوست", "كابشن", "محتوي", "هاشتاج", "ريلز", "post", "caption", "content", "hashtag", "reel"),
         "استوديو المحتوى بيكتب بوستات وكابشنز وإعلانات وأفكار ريلز وهاشتاجات بأسلوب البراند بتاعك، بالمصري أو الفصحى أو الإنجليزي. موجود في كل الباقات." if ar else
         "Content Studio writes posts, captions, ads, reel ideas and hashtags in your brand's voice, in Egyptian Arabic, standard Arabic or English. It is in every plan."),
        ("brand", ("هويه", "لوجو", "الوان", "براند", "brand", "logo", "colors"),
         "هوية البراند (اللوجو والألوان والخطوط والأسلوب) بتتسجل مرة واحدة وكل الأدوات بتشتغل بيها. تقدر تعدّلها في أي وقت من صفحة \"هوية البراند\"." if ar else
         'Your brand identity (logo, colors, fonts and tone) is saved once and every tool uses it. You can edit it any time from the "Brand Kit" page.'),
        ("privacy", ("خصوصيه", "بياناتي", "سريه", "امان", "privacy", "private", "secure", "my data"),
         "محادثاتك مع عملائك وملفاتك خاصة بيك، وفريق MINTA مش بيشوفها. الفريق بيشوف بس الرسايل اللي بتتبعت هنا في \"تواصل معنا\" وبيانات حسابك وباقتك." if ar else
         'Your chats with your customers and your files are private, and the MINTA team does not see them. The team sees only what you write here in "Contact us", plus your account and plan details.'),
        ("what", ("مينتا", "minta", "نيكسا", "nexa", "خدمات", "خدماتكم", "مزايا", "مميزات", "ادوات", "بتعملو", "بيعمل ايه", "services", "features", "tools", "what do you do", "what is"),
         "MINTA منصة فيها أدوات التسويق كلها في مكان واحد، وبتشتغل بهوية البراند بتاعك: كتابة البوستات، وتصميم الصور، والجدولة والنشر، وحملات المناسبات، وتحليل البيانات والمنافسين، وبوت يرد على عملائك. تحب تعرف أكتر عن أنهي أداة، ولا عن الباقات؟" if ar else
         "MINTA puts your marketing tools in one place, all working from your brand identity: writing posts, designing images, scheduling and publishing, occasion campaigns, data and competitor analysis, and a bot that answers your customers. Want to know more about a tool, or about the plans?"),
    ]  # fmt: skip


def facts(lang: str) -> str:
    """Everything the bot may say, for the model."""
    return "\n".join(f"[{tid}] {answer}" for tid, _, answer in topics(lang))


def _has(text: str, word: str) -> bool:
    # Latin words match from a word start ("hi" is not in "this"); Arabic words also carry prefixes such as "وال".
    return re.search(rf"\b{re.escape(word)}", text) is not None if word.isascii() else word in text


def match(message: str, plan: str, lang: str) -> str | None:
    """The written answer that fits the message best, or None when a person should answer."""
    text = norm(message)
    if any(_has(text, w) for w in (*_HUMAN, *_PROBLEM)):
        return None
    ar = lang == "ar"
    if any(w in text for w in ("باقتي", "my plan", "current plan")):
        name = PLAN_NAMES.get(plan, PLAN_NAMES["free"])[lang]
        return (f"باقتك الحالية: {name}. تقدر تشوف الرصيد وتغيّرها من \"الإعدادات والاشتراك\"." if ar else
                f'Your current plan is {name}. See your credits or change it from "Settings and billing".')  # fmt: skip
    best, score = None, 0
    for _, words, answer in topics(lang):
        got = sum(len(w) for w in words if _has(text, w))
        if got > score:
            best, score = answer, got
    if best:
        return best
    if any(_has(text, w) for w in _THANKS):
        return (
            "العفو! لو عندك أي سؤال تاني عن MINTA أنا هنا."
            if ar
            else "You're welcome! I'm here for any other question about MINTA."
        )
    if any(text.startswith(w) for w in _HELLO):
        return ("أهلاً بيك! أنا بوت MINTA. اسألني عن الأدوات أو الباقات أو طريقة الاشتراك." if ar else
                "Hello! I'm the MINTA bot. Ask me about the tools, the plans or how to subscribe.")  # fmt: skip
    return None
