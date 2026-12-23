"""Product kinds: the same engine for any business, with the care each kind of product needs.

The kind is inferred from the business type, the product's category and name, and the photo's angle (a photo
marked "packaged" is a box or a bottle). The owner never has to pick it. Every rule below is about keeping the
real product honest and professional: a medicine box stays straight with its label readable and its colors
untouched, a piece of clothing keeps its true color and fabric, food may sit at a slight angle in a warm scene.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Kind:
    name: str
    scene: str  # wood | stone | studio: used only when the old designs did not show a scene
    max_tilt: float  # degrees the code may rotate the product for variety
    recolor: bool  # may the product's colors be matched toward the scene (never for labels or fabric)
    edge_light: float  # how much scene light may wrap the product's edge
    prompt_care: str  # what an image model must keep about the product (English)
    words: str  # what to call the product in a prompt (English)


KINDS: dict[str, Kind] = {
    "food": Kind(
        "food",
        "wood",
        8,
        True,
        0.22,
        "Keep the food exactly as in the reference: same ingredients, portions, colors and container.",
        "the food",
    ),
    "packaged": Kind(
        "packaged",
        "stone",
        0,
        False,
        0.08,
        "Keep the package exactly as in the reference: upright, same shape, same printed label, "
        "logos and colors; never change or invent printing on it.",
        "the packaged product",
    ),
    "apparel": Kind(
        "apparel",
        "studio",
        3,
        False,
        0.1,
        "Keep the garment exactly as in the reference: same true color, fabric texture, pattern, cut and details.",
        "the garment",
    ),
    "beauty": Kind(
        "beauty",
        "stone",
        2,
        False,
        0.12,
        "Keep the product exactly as in the reference: same bottle or jar, label and colors.",
        "the beauty product",
    ),
    "device": Kind(
        "device",
        "studio",
        4,
        False,
        0.15,
        "Keep the device exactly as in the reference: same shape, buttons, screen and colors.",
        "the device",
    ),
    "general": Kind(
        "general",
        "studio",
        5,
        False,
        0.15,
        "Keep the product exactly as in the reference: same shape, colors, labels and details.",
        "the product",
    ),
}

_WORDS = {
    "food": (
        "restaurant",
        "cafe",
        "café",
        "bakery",
        "food",
        "coffee",
        "sweet",
        "juice",
        "grill",
        "pizza",
        "burger",
        "مطعم",
        "كافيه",
        "كافية",
        "مخبز",
        "حلو",
        "أكل",
        "اكل",
        "شاورما",
        "سندوتش",
        "ساندوتش",
        "بيتزا",
        "برجر",
        "قهوة",
        "مشروب",
        "عصير",
        "وجبة",
        "طبق",
        "فطار",
        "كشري",
        "فول",
        "حواوشي",
        "كريب",
    ),
    "packaged": (
        "pharmacy",
        "medicine",
        "drug",
        "vitamin",
        "supplement",
        "box",
        "pack",
        "صيدلي",
        "دواء",
        "دوا",
        "علاج",
        "فيتامين",
        "مكمل",
        "علبة",
        "اقراص",
        "أقراص",
        "شراب",
        "كبسول",
    ),
    "apparel": (
        "clothing",
        "fashion",
        "apparel",
        "wear",
        "shirt",
        "dress",
        "shoe",
        "bag",
        "ملابس",
        "هدوم",
        "فستان",
        "قميص",
        "تيشيرت",
        "بنطلون",
        "حذاء",
        "جزمة",
        "شنطة",
        "عباية",
        "طرحة",
        "جاكيت",
        "بلوزة",
    ),
    "beauty": (
        "beauty",
        "cosmetic",
        "skin",
        "perfume",
        "salon",
        "تجميل",
        "كريم",
        "عطر",
        "برفان",
        "مكياج",
        "سيروم",
        "بشرة",
        "شامبو",
    ),
    "device": (
        "electronics",
        "mobile",
        "phone",
        "laptop",
        "device",
        "gadget",
        "موبايل",
        "لابتوب",
        "جهاز",
        "سماعة",
        "شاحن",
        "إلكترون",
        "الكترون",
    ),
}


def infer(
    business_type: str | None, category: str | None = None, name: str | None = None, angle: str | None = None
) -> Kind:
    """The product's own words (category, name) win over the business type; a packaged photo is a package unless
    the words say food (a boxed meal is still food)."""

    def match(text: str | None) -> str | None:
        t = (text or "").lower()
        for kind, words in _WORDS.items():
            if any(w in t for w in words):
                return kind
        return None

    found = match(category) or match(name) or match(business_type)
    if angle == "packaged" and found not in ("food", "beauty", "device"):
        found = "packaged"
    return KINDS[found or "general"]
