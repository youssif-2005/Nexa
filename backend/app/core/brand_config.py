"""Product config for the Brand Kit (moved from the frontend's mock layer: not fake data)."""

BUSINESS_TYPES = ["cafe", "restaurant", "pharmacy", "online_store", "services", "other"]
TONES = ["friendly", "formal", "youthful", "premium"]
LANGUAGES = ["egyptian", "msa", "english"]

STYLE_TAG_IDS = ["warm", "modern", "minimal", "playful", "elegant", "bold", "natural", "classic"]

# Only these fonts are allowed (self-hosted in the app, TTFs bundled for image text later).
FONT_PAIRINGS = [
    {"id": "modern", "heading": "Readex Pro", "body": "IBM Plex Sans Arabic"},
    {"id": "clean", "heading": "IBM Plex Sans Arabic", "body": "IBM Plex Sans Arabic"},
    {"id": "friendly", "heading": "Readex Pro", "body": "Readex Pro"},
]
ALLOWED_FONTS = {f["heading"] for f in FONT_PAIRINGS} | {f["body"] for f in FONT_PAIRINGS}

TYPE_PALETTES: dict[str, list[dict[str, str]]] = {
    "cafe": [
        {"primary": "#6B3E26", "secondary": "#F3E6D8", "accent": "#C8873A"},
        {"primary": "#2F4F3A", "secondary": "#EFE9DD", "accent": "#D08C3C"},
        {"primary": "#1F2A44", "secondary": "#F5EFE6", "accent": "#B5651D"},
    ],
    "restaurant": [
        {"primary": "#9B2C2C", "secondary": "#FFF4E5", "accent": "#E0A100"},
        {"primary": "#264653", "secondary": "#F4F1DE", "accent": "#E76F51"},
        {"primary": "#3D2C2E", "secondary": "#FAF3EB", "accent": "#D4A373"},
    ],
    "pharmacy": [
        {"primary": "#0E7C66", "secondary": "#E8F6F2", "accent": "#2563EB"},
        {"primary": "#1D4ED8", "secondary": "#EEF4FF", "accent": "#10B981"},
        {"primary": "#0F766E", "secondary": "#F0FDFA", "accent": "#F59E0B"},
    ],
    "online_store": [
        {"primary": "#7C2D92", "secondary": "#FAF5FF", "accent": "#F97316"},
        {"primary": "#111827", "secondary": "#F9FAFB", "accent": "#EF4444"},
        {"primary": "#BE185D", "secondary": "#FDF2F8", "accent": "#0EA5E9"},
    ],
    "services": [
        {"primary": "#1E3A8A", "secondary": "#EFF6FF", "accent": "#F59E0B"},
        {"primary": "#334155", "secondary": "#F8FAFC", "accent": "#0EA5E9"},
        {"primary": "#065F46", "secondary": "#ECFDF5", "accent": "#6366F1"},
    ],
    "other": [
        {"primary": "#4338CA", "secondary": "#EEF2FF", "accent": "#F59E0B"},
        {"primary": "#0F172A", "secondary": "#F1F5F9", "accent": "#14B8A6"},
        {"primary": "#B45309", "secondary": "#FFFBEB", "accent": "#2563EB"},
    ],
}

TYPE_DEFAULTS: dict[str, dict] = {
    "cafe": {"tone": "youthful", "styleTags": ["warm", "modern"]},
    "restaurant": {"tone": "friendly", "styleTags": ["warm", "bold"]},
    "pharmacy": {"tone": "formal", "styleTags": ["minimal", "natural"]},
    "online_store": {"tone": "friendly", "styleTags": ["modern", "bold"]},
    "services": {"tone": "formal", "styleTags": ["minimal", "classic"]},
    "other": {"tone": "friendly", "styleTags": ["modern"]},
}

# Fallback topic ideas for Content Studio when the AI layer is unavailable (moved from the frontend mock).
TOPIC_IDEAS: dict[str, list[str]] = {
    "cafe": ["سبانش لاتيه", "عرض المذاكرة", "آيس كوفي بالكراميل"],
    "restaurant": ["وجبة العيلة", "عرض الغدا", "طبق الشيف الجديد"],
    "pharmacy": ["نصايح للشتا", "عروض العناية بالبشرة", "فيتامينات المناعة"],
    "online_store": ["تشكيلة جديدة", "شحن مجاني", "عرض نهاية الأسبوع"],
    "services": ["خدمة جديدة", "استشارة مجانية", "خصم الحجز المبكر"],
    "other": ["منتج جديد", "عرض الأسبوع", "قصة البراند"],
}

# Image Studio (moved from the frontend mock): quick prompt ideas and the palettes used when
# "use my Brand Kit" is off.
IMAGE_PROMPT_IDEAS: dict[str, list[str]] = {
    "cafe": ["كوباية سبانش لاتيه على ترابيزة خشب", "عرض المذاكرة: قهوة وكتب", "آيس كوفي بالكراميل في يوم صيف"],
    "restaurant": ["طبق مشويات على ترابيزة العيلة", "عرض الغدا: وجبة وكانز", "طبق الشيف الجديد"],
    "pharmacy": ["منتجات عناية بالبشرة على رف أبيض", "نصيحة صحية للشتا", "عرض الفيتامينات"],
    "online_store": ["تشكيلة جديدة على خلفية سادة", "شحن مجاني لكل الطلبات", "عرض نهاية الأسبوع"],
    "services": ["فريقنا في الشغل", "خصم الحجز المبكر", "خدمة جديدة"],
    "other": ["منتج جديد", "عرض الأسبوع", "قصة البراند"],
}
STYLE_PALETTES: dict[str, dict[str, str]] = {
    "minimal": {"primary": "#1F2937", "secondary": "#F5F5F4", "accent": "#A8A29E"},
    "bold": {"primary": "#B91C1C", "secondary": "#FEF3C7", "accent": "#F59E0B"},
    "photo": {"primary": "#3F2A1E", "secondary": "#E7D7C9", "accent": "#B07A4A"},
    "illustration": {"primary": "#1D4ED8", "secondary": "#E0F2FE", "accent": "#F97316"},
    "festive": {"primary": "#6D28D9", "secondary": "#FDF4FF", "accent": "#FACC15"},
}
