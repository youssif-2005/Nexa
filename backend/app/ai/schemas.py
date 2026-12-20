"""Output schemas the models must return (validated after every call)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.brand_config import STYLE_TAG_IDS

HEX = r"^#[0-9A-Fa-f]{6}$"
Tone = Literal["friendly", "formal", "youthful", "premium"]
StyleTag = Literal["warm", "modern", "minimal", "playful", "elegant", "bold", "natural", "classic"]
assert set(StyleTag.__args__) == set(STYLE_TAG_IDS)  # keep in step with product config


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SmokeOut(Strict):
    ok: bool
    reply: str = Field(description="One short sentence in Egyptian Arabic")


class Palette(Strict):
    primary: str = Field(pattern=HEX)
    secondary: str = Field(pattern=HEX, description="light background color")
    accent: str = Field(pattern=HEX)


class BrandBuildOut(Strict):
    palettes: list[Palette] = Field(min_length=2, max_length=3)
    font_pairing_id: Literal["modern", "clean", "friendly"]
    tone: Tone
    style_tags: list[StyleTag] = Field(min_length=1, max_length=3)

    @field_validator("style_tags")
    @classmethod
    def _unique(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))


class BrandExtractOut(Strict):
    style_tags: list[StyleTag] = Field(min_length=1, max_length=3)
    tone: Tone
    confidence: float = Field(ge=0, le=1, description="how sure you are the logo shows a clear style")


# ---------- Content Studio (Phase 3a) ----------


class PostVariant(Strict):
    text: str = Field(description="The full post caption, ready to publish, without hashtags")
    hashtags: list[str] = Field(max_length=10, description="hashtags without the # sign")


class PostsOut(Strict):
    variants: list[PostVariant] = Field(min_length=1, max_length=3)


class AdVariant(Strict):
    headline: str = Field(description="short ad headline")
    text: str = Field(description="primary ad text")
    cta: str = Field(description="call-to-action button text, 1 to 3 words")


class AdsOut(Strict):
    variants: list[AdVariant] = Field(min_length=1, max_length=3)


class ReelVariant(Strict):
    title: str
    hook: str = Field(description="what happens or is said in the first 3 seconds")
    scenes: list[str] = Field(min_length=3, max_length=6, description="the shots that follow, in order")
    duration_sec: int = Field(ge=7, le=90)
    caption: str = Field(description="the reel caption, without hashtags")
    hashtags: list[str] = Field(max_length=10)


class ReelsOut(Strict):
    variants: list[ReelVariant] = Field(min_length=1, max_length=3)


class HashtagSet(Strict):
    name: str = Field(description="short name of the set, e.g. popular, niche, local")
    hashtags: list[str] = Field(min_length=3, max_length=10)


class HashtagSetsOut(Strict):
    sets: list[HashtagSet] = Field(min_length=1, max_length=3)


class HashtagSuggestOut(Strict):
    hashtags: list[str] = Field(min_length=1, max_length=8)


class IdeasOut(Strict):
    ideas: list[str] = Field(min_length=3, max_length=5, description="short post topics, 2 to 5 words each")


class ImageHeadlineOut(Strict):
    headline: str = Field(description="2 to 6 words to print on the image")


SCHEMAS: dict[str, type[BaseModel]] = {
    "smoke": SmokeOut,
    "brand_kit_build": BrandBuildOut,
    "brand_kit_extract": BrandExtractOut,
    "content_post": PostsOut,
    "content_ad": AdsOut,
    "content_reel": ReelsOut,
    "content_hashtags": HashtagSetsOut,
    "hashtag_suggest": HashtagSuggestOut,
    "content_ideas": IdeasOut,
    "image_headline": ImageHeadlineOut,
}
