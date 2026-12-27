"""Fixed, schema-valid answers for the fake provider (tests and working without keys)."""

from pydantic import BaseModel

from app.core.brand_config import TYPE_DEFAULTS, TYPE_PALETTES


def fake_output(task: str, inputs: dict, schema: type[BaseModel]) -> dict:
    business_type = inputs.get("business_type", "other")
    defaults = TYPE_DEFAULTS.get(business_type, TYPE_DEFAULTS["other"])
    if task == "smoke":
        out = {"ok": True, "reply": "أهلاً! ده رد تجريبي من MINTA."}
    elif task == "brand_kit_build":
        out = {
            "palettes": TYPE_PALETTES.get(business_type, TYPE_PALETTES["other"]),
            "font_pairing_id": "modern",
            "tone": inputs.get("tone") or defaults["tone"],
            "style_tags": defaults["styleTags"],
        }
    elif task == "brand_kit_extract":
        out = {"style_tags": defaults["styleTags"], "tone": defaults["tone"], "confidence": 0.8}
    elif task in FAKE_CONTENT:
        out = FAKE_CONTENT[task](inputs)
    else:
        raise KeyError(f"no fake output for task {task}")
    return schema.model_validate(out).model_dump()


# ---------- Content Studio: clearly sample text, built from the brief so every field shows up ----------


def _ctx(inputs: dict) -> tuple[str, str, int, int]:
    brief = inputs.get("brief") or {}
    brand = (inputs.get("brand") or {}).get("brand_name") or "البراند"
    count = int(inputs.get("count", 3))
    offset = len(inputs.get("avoid") or [])  # regenerations give a different sample
    return brief.get("topic", "منتجنا"), brand, count, offset


def _posts(inputs):
    topic, brand, count, off = _ctx(inputs)
    lines = [
        f"{topic} وصل {brand}! جرّبه النهارده وقولنا رأيك. (نص تجريبي)",
        f"يومك محتاج حاجة حلوة؟ {topic} من {brand} مستنيك. (نص تجريبي)",
        f"في {brand} بنحب نفاجئك: {topic} بقى متاح. (نص تجريبي)",
        f"{topic} + قعدة حلوة في {brand} = أحلى بريك. (نص تجريبي)",
    ]
    return {"variants": [{"text": lines[(off + i) % 4], "hashtags": [topic, brand, "مصر"]} for i in range(count)]}


def _ads(inputs):
    topic, brand, count, off = _ctx(inputs)
    heads = ["جديد عندنا", "متفوّتش الفرصة", "طعم يستاهل", "جرّبه النهارده"]
    return {
        "variants": [
            {
                "headline": f"{heads[(off + i) % 4]}: {topic}",
                "text": f"{topic} من {brand}. (نص تجريبي)",
                "cta": "اطلب دلوقتي",
            }
            for i in range(count)
        ]
    }


def _reels(inputs):
    topic, brand, count, off = _ctx(inputs)
    return {
        "variants": [
            {
                "title": f"فكرة {off + i + 1}: {topic}",
                "hook": f"لقطة قريبة لـ {topic} وصوت أول رشفة",
                "scenes": ["تحضير المنتج", "لقطة للمكان", "عميل بيجرّب ويبتسم"],
                "duration_sec": 15,
                "caption": f"{topic} في {brand}. (نص تجريبي)",
                "hashtags": [topic, brand],
            }
            for i in range(count)
        ]
    }


def _reel_video_prompt(inputs):
    n = min(inputs["max_shots"], 1 + len(inputs["script"]["scenes"]))
    return {
        "shots": [{"visual": f"Test shot {i + 1}"} for i in range(n)],
        "look": "Warm natural light",
        "sound": "Soft music",
    }


def _reel_video_texts(inputs):
    name = inputs.get("product") or inputs["script"]["title"]
    return {
        "hook": {"text": inputs["script"]["title"][:60], "strong": ""},
        "points": [{"text": name[:60], "strong": ""}, {"text": "نص تجريبي", "strong": "تجريبي"}],
        "cta": {"text": "ابعتلنا رسالة", "strong": ""},
        "comment_word": "",
        "music": "upbeat",
        "steam": False,
    }


def _hashtag_sets(inputs):
    topic, brand, count, off = _ctx(inputs)
    names = ["الأكثر انتشاراً", "متخصصة", "محلية"]
    return {
        "sets": [
            {"name": names[(off + i) % 3], "hashtags": [topic, brand, "مصر", f"عروض_{off + i}"]} for i in range(count)
        ]
    }


def _suggest(inputs):
    brand = (inputs.get("brand") or {}).get("brand_name") or "البراند"
    return {"hashtags": [brand, "جديد", "مصر", "عروض", "قهوة"]}


def _ideas(inputs):
    return {"ideas": ["منتج الأسبوع", "ورا الكواليس", "رأي العملاء"]}


def _headline(inputs):
    words = str(inputs.get("prompt", "")).split()[:5]
    return {"headline": " ".join(words) or "جديد عندنا"}


# ---------- Data Analyst: built from the computed facts only ----------


def _column_map(inputs):
    return {"columns": []}


def _data_summary(inputs):
    f = inputs.get("facts") or {}
    if f.get("kind") == "sales":
        top = (f.get("top_products") or [{}])[0].get("name", "")
        return {
            "summary": f"ملخص تجريبي: الإيراد {f.get('revenue_total')} جنيه من {f.get('orders')} طلب، "
            f"والأكتر مبيعاً {top}."
        }
    return {"summary": f"ملخص تجريبي: الجدول فيه {f.get('rows', 0)} صف و{len(f.get('columns') or [])} عمود."}


def _doc_findings(inputs):
    f = inputs.get("facts") or {}
    return {
        "summary": f"ملخص تجريبي: الملف فيه {f.get('paragraphs', 0)} فقرة.",
        "praise": "",
        "request": "",
        "findings": [],
    }


def _data_answer(inputs):
    return {"text": "إجابة تجريبية محسوبة من بيانات الملف."}


# ---------- Competitors: only what the pasted text clearly says (sample wording) ----------


def _competitor_profile(inputs):
    import re

    text = str(inputs.get("text", ""))
    words = [w for w in re.findall(r"[\w\u0600-\u06FF]{4,}", text)][:3]
    return {"products": words or None, "price_level": None, "posts_per_week": None, "themes": None, "strengths": None}


def _competitor_analysis(inputs):
    comps = inputs.get("competitors") or []
    filled = sum(1 for c in comps for v in (c.get("profile") or {}).values() if v)
    thin = filled < 3
    return {
        "swot": {"strengths": ["نقطة قوة تجريبية"], "weaknesses": [], "opportunities": [], "threats": []},
        "recommendations": [{"title": "اقتراح تجريبي", "why": "مبني على المعلومات اللي اتكتبت بس", "tool": "content",
                             "content_kind": "post", "topic": "عرض الأسبوع"}],
        "limited_data": thin,
        "note": "المعلومات عن المنافسين قليلة، الصق بوستات أو أسعار أكتر." if thin else "",
    }  # fmt: skip


# ---------- Assistant: numbers only from the computed context ----------


def _assistant(inputs):
    ctx = inputs.get("context") or {}
    q = str(inputs.get("question", ""))
    sales = ctx.get("sales")
    if any(w in q for w in ("مبيع", "بيتباع", "sales", "منتج", "إيراد", "ايراد")):
        if not sales:
            return {"text": "لسه مفيش بيانات مبيعات. ارفع شيت المبيعات في محلل البيانات وأقدر أجاوبك.",
                    "card": {"kind": "tool", "tool": "analyst"}, "follow_ups": ["إزاي أرفع شيت المبيعات؟"],
                    "missing_data": True}  # fmt: skip
        top = (sales.get("top_products") or [{}])[0]
        return {
            "text": f"رد تجريبي: الأكتر مبيعاً {top.get('name')} بإيراد {top.get('revenue')} جنيه.",
            "card": {"kind": "chart", "chart": "sales_by_product"},
            "follow_ups": ["إيه أقل منتج بيتباع؟"],
            "missing_data": False,
        }
    return {"text": "رد تجريبي من مساعد MINTA.", "card": {"kind": "none"}, "follow_ups": [], "missing_data": False}


def _autopilot(inputs):
    brand = ((inputs.get("brand") or {}).get("brand_name")) or "البراند"
    ideas = ["منتج اليوم", "صباح الخير", "سؤال للمتابعين", "من ورا الكواليس", "نصيحة سريعة", "قعدة المسا",
             "اقتراح الويك إند"]  # fmt: skip
    out = []
    for i, slot in enumerate(inputs.get("slots") or []):
        topic = ideas[i % len(ideas)]
        out.append({"text": f"{topic} في {brand} ({slot.get('day')} {slot.get('time')}). (نص تجريبي)", "topic": topic})
    return {"posts": out}


def _campaign(inputs):
    o = inputs.get("occasion") or {}
    brand = ((inputs.get("brand") or {}).get("brand_name")) or "البراند"
    name = o.get("name_ar") or o.get("name") or "المناسبة"
    level = inputs.get("offer_level", "normal")
    with_offer = level != "none"
    return {
        "greeting": f"كل سنة وإنتم طيبين بمناسبة {name}. من كل فريق {brand}. (نص تجريبي)",
        "offer_title": f"هدية {name}" if with_offer else "",
        "offer_details": "ضيف تفاصيل العرض هنا. (نص تجريبي)" if with_offer else "",
        "announcement": f"بمناسبة {name} مستنيينكم في {brand}، وفيه مفاجأة صغيرة. (نص تجريبي)" if with_offer else "",
        "headline": name,
        "image_prompt": "A warm festive table setting, soft light",
    }


def _norm(t: str) -> str:
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي")):
        t = t.replace(a, b)
    return t.lower()


def _support(inputs):
    from app.services import support_info

    reply = support_info.match(inputs["message"], inputs["plan"], "en" if inputs["language"] == "english" else "ar")
    return {"answered": reply is not None, "reply": reply or ""}


def _chatbot(inputs):
    """Keyword answers from the owner's info (the real bot uses a model); never anything that is not there."""
    q = _norm(inputs.get("message", ""))
    no = {"intent": "other", "answered": False, "source": "none", "reply": ""}
    if any(w in q for w in ("اطلب", "اوردر", "طلب", "احجز", "شكوى", "order", "book")):
        return {**no, "intent": "order"}
    if q.strip().startswith(("اهلا", "هاي", "سلام", "صباح", "مساء", "hi", "hello")):
        hi = "أهلاً بيك! تحب تعرف المواعيد ولا المكان ولا المنيو؟"
        return {"intent": "greeting", "answered": True, "source": "greeting", "reply": hi}
    for line in (inputs.get("menu") or "").splitlines():
        name = _norm(line.split(":")[0]).strip()
        if len(name) > 1 and name in q:
            return {"intent": "question", "answered": True, "source": "menu", "reply": line.strip()}
    for f in inputs.get("faqs") or []:
        words = [w for w in _norm(f.get("q", "")).split() if len(w) > 2]
        if words and sum(w in q for w in words) >= max(1, len(words) // 2) and f.get("a"):
            return {"intent": "question", "answered": True, "source": "faq", "reply": f["a"]}
    checks = (("hours", ("مواعيد", "ميعاد", "فاتحين", "بتفتحو", "بتقفلو", "hours", "open")),
              ("location", ("فين", "عنوان", "مكان", "لوكيشن", "where", "address")),
              ("menu", ("منيو", "اسعار", "سعر", "بكام", "menu", "price")))  # fmt: skip
    for source, words in checks:
        if any(w in q for w in words) and inputs.get(source):
            return {"intent": "question", "answered": True, "source": source, "reply": inputs[source]}
    return {**no, "intent": "question"}


def _ocr(inputs):
    return {"readable": True, "text": "نص الكابشن التجريبي من الصورة. (نص تجريبي، عدّله)", "confidence": 0.6}


def _style(inputs):
    """A clearly generic profile (the fake provider cannot see the images); confidences stay low."""
    return {
        "layout": {"text_position": "bottom", "alignment": "center", "text_weight": "bold", "text_style": "plain",
                   "text_color": None, "band_shape": "straight" if inputs.get("band_present") else "none",
                   "logo_position": "top_end", "logo_size": "small", "margins": "normal"},
        "layout_confidence": 0.4,
        "photo_style": {"lighting": "natural", "angle": "eye_level", "saturation": "natural", "contrast": "medium",
                        "background": "lifestyle", "mood": ["warm"], "subject": "product",
                        "description": "Sample description (fake provider): a product photo in natural light."},
        "photo_style_confidence": 0.4,
        "nearest_font": "Readex Pro",
        "nearest_font_confidence": 0.4,
        "writing_style": {"language": "egyptian", "formality": "friendly", "sentence_length": "short",
                          "emoji_use": "few", "hashtag_habit": "few", "hashtag_position": "end", "cta_style": "soft",
                          "example_phrasings": ["مستنيينكم", "جرّبوا"]},
        "writing_style_confidence": 0.4,
    }  # fmt: skip


def _style_templates(inputs):
    """Generic templates (the fake provider cannot see the images): no text slots, low confidence."""
    return {"templates": [
        {"product_box": None, "product_rotation": 0, "shadow": "soft", "background_type": "solid", "text_slots": [],
         "logo_box": None, "frame": "none", "margins": "normal", "confidence": 0.3}
        for _ in range(int(inputs.get("count") or 0))
    ]}  # fmt: skip


def _style_sample(inputs):
    return {"caption": "بوست تجريبي بأسلوبك: جرّبوا مشروبنا الجديد، ومستنيينكم ☕ (نص تجريبي)",
            "headline": "جديدنا", "image_prompt": "A drink on a wooden table, natural light, eye level"}  # fmt: skip


def _design_breakdown(inputs):
    """Placeholder recipes (the fake provider cannot see the images): the code recipe, marked as a sample."""
    return {"designs": [
        {"prompt": f"{r} (sample)"[:1000], "elements": [], "layout_idea": "sample layout", "mood": "sample",
         "confidence": 0.3}
        for r in inputs.get("recipes") or []
    ]}  # fmt: skip


def _cutout_review(inputs):
    return {"ok": True, "issues": [], "product_box": None, "note": ""}


def _design_ideas(inputs):
    names = list((inputs.get("ideas") or {}).keys())[: int(inputs.get("count") or 4)]
    return {"layouts": [{"idea": n, "mood": ("bright", "pale", "dark")[i % 3], "surface": "studio", "pattern": False,
                         "twist": "sample idea"} for i, n in enumerate(names)]}  # fmt: skip


FAKE_CONTENT = {
    "caption_ocr": _ocr,
    "style_analysis": _style,
    "style_templates": _style_templates,
    "design_breakdown": _design_breakdown,
    "cutout_review": _cutout_review,
    "design_ideas": _design_ideas,
    "style_sample": _style_sample,
    "chatbot_reply": _chatbot,
    "chatbot_test": _chatbot,
    "support_reply": _support,
    "assistant": _assistant,
    "competitor_profile": _competitor_profile,
    "competitor_analysis": _competitor_analysis,
    "data_column_map": _column_map,
    "data_summary": _data_summary,
    "doc_findings": _doc_findings,
    "data_question": _data_answer,
    "content_post": _posts,
    "content_ad": _ads,
    "content_reel": _reels,
    "reel_video_prompt": _reel_video_prompt,
    "reel_video_texts": _reel_video_texts,
    "content_hashtags": _hashtag_sets,
    "hashtag_suggest": _suggest,
    "content_ideas": _ideas,
    "image_headline": _headline,
    "autopilot_post": _autopilot,
    "occasion_campaign": _campaign,
}
