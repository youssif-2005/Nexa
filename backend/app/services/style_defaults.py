"""Settings filled in automatically from what the platform learned from the owner's old posts and captions.

Content Studio and Image Studio start from these (each marked "learned from your posts" on screen, and every one
can be changed). Only what was learned with enough confidence, or set by the owner, is used; nothing is guessed.
The writing style also goes into every content prompt so new captions sound like the owner.
"""

from __future__ import annotations

import re

from sqlalchemy.orm import Session

from app.models import BrandKit

MIN_CONFIDENCE = 0.4
TONE = {"casual": "youthful", "friendly": "friendly", "formal": "formal"}
LANGUAGE = {"egyptian": "egyptian", "msa": "msa", "english": "english", "mixed": "egyptian"}
CALL_WORDS = re.compile(
    r"(اطلب|إطلب|اكتب|كلم|كلّم|زور|احجز|ابعت|اتصل|تواصل|استلم|order|call|book|visit|message|dm)", re.IGNORECASE
)


def _profile(db: Session, wid: str) -> dict | None:
    kit = db.query(BrandKit).filter(BrandKit.workspace_id == wid).one_or_none()
    return kit.style_profile if kit else None


def _field(profile: dict | None, name: str) -> dict | None:
    f = ((profile or {}).get("fields") or {}).get(name) or {}
    v = f.get("value")
    if not v or f.get("source") == "not_analyzed":
        return None
    if not f.get("locked") and (f.get("confidence") or 0) < MIN_CONFIDENCE:
        return None
    return v


def writing_style(db: Session, wid: str) -> dict | None:
    """The learned writing style for content prompts (the habits only; example phrases as hints, never copied)."""
    w = _field(_profile(db, wid), "writingStyle")
    if not w:
        return None
    keys = ("formality", "sentence_length", "emoji_use", "hashtag_habit", "hashtag_position", "cta_style")
    return {**{k: w.get(k) for k in keys if w.get(k)}, "example_phrasings": list(w.get("example_phrasings") or [])[:5]}


def hashtag_count(style: dict | None, platform_count: int) -> int:
    habit = (style or {}).get("hashtag_habit")
    return 0 if habit == "none" else min(3, platform_count) if habit == "few" else platform_count


def cta_suggestion(style: dict | None) -> str | None:
    """A call to action the owner already uses (an example phrase with a call word), to pre-fill the ad button."""
    for p in (style or {}).get("example_phrasings") or []:
        if CALL_WORDS.search(p) and len(p) <= 40:
            return p.strip()
    return None


def defaults(db: Session, wid: str) -> dict:
    profile = _profile(db, wid)
    w = _field(profile, "writingStyle")
    photo = _field(profile, "photoStyle")
    layout = _field(profile, "layout")
    content: dict = {}
    learned: list[str] = []
    if w:
        if w.get("formality") in TONE:
            content["tone"] = TONE[w["formality"]]
            learned.append("content.tone")
        if w.get("language") in LANGUAGE:
            content["language"] = LANGUAGE[w["language"]]
            learned.append("content.language")
        content.update(
            {
                "length": w.get("sentence_length"),
                "emoji": w.get("emoji_use"),
                "hashtags": w.get("hashtag_habit"),
                "cta": w.get("cta_style"),
            }
        )
    image: dict = {}
    templates = list((profile or {}).get("templates") or [])
    formats = [t["value"].get("format") for t in templates if (t.get("value") or {}).get("format")]
    if formats:
        usual = max(set(formats), key=formats.count)
        image["format"] = usual if usual in ("1:1", "4:5", "9:16") else "1:1"
        image["ratio"] = "story" if usual == "9:16" else "post"
        learned += ["image.format", "image.ratio"]
    if photo:
        bg, light = photo.get("background"), photo.get("lighting")
        image["style"] = (
            "bold" if bg == "graphic" or light == "dramatic" else "minimal" if bg in ("plain", "studio") else "photo"
        )
        learned.append("image.style")
    if layout and layout.get("logo_position") not in (None, "none"):
        image["logoPosition"] = layout["logo_position"]
    cta = cta_suggestion(w)
    if cta:
        image["cta"] = cta
        learned.append("image.cta")
    return {"content": content, "image": image, "learned": learned, "hasProfile": bool(profile)}
