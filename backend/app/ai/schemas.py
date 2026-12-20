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


SCHEMAS: dict[str, type[BaseModel]] = {
    "smoke": SmokeOut,
    "brand_kit_build": BrandBuildOut,
    "brand_kit_extract": BrandExtractOut,
}
