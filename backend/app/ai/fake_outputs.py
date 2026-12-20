"""Fixed, schema-valid answers for the fake provider (tests and working without keys)."""

from pydantic import BaseModel

from app.core.brand_config import TYPE_DEFAULTS, TYPE_PALETTES


def fake_output(task: str, inputs: dict, schema: type[BaseModel]) -> dict:
    business_type = inputs.get("business_type", "other")
    defaults = TYPE_DEFAULTS.get(business_type, TYPE_DEFAULTS["other"])
    if task == "smoke":
        out = {"ok": True, "reply": "أهلاً! ده رد تجريبي من NEXA."}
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


FAKE_CONTENT = {
    "content_post": _posts,
    "content_ad": _ads,
    "content_reel": _reels,
    "content_hashtags": _hashtag_sets,
    "hashtag_suggest": _suggest,
    "content_ideas": _ideas,
    "image_headline": _headline,
}
