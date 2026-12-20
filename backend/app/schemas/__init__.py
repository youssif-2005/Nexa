"""API shapes. They mirror web/src/api/types.ts exactly (camelCase JSON, except the Brand Kit,
which keeps the snake_case keys defined in CLAUDE.md)."""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from app.core.brand_config import ALLOWED_FONTS, BUSINESS_TYPES

BusinessType = Literal["cafe", "restaurant", "pharmacy", "online_store", "services", "other"]
Tone = Literal["friendly", "formal", "youthful", "premium"]
ContentLanguage = Literal["egyptian", "msa", "english"]
PlanId = Literal["free", "pro", "business"]

HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
EG_PHONE = re.compile(r"^01[0125]\d{8}$")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


def check_password(v: str) -> str:
    # Same rule as the signup form: 8+ chars with a letter and a digit.
    if len(v) < 8 or len(v) > 128 or not re.search(r"[^\W\d_]", v) or not re.search(r"\d", v):
        raise ValueError("password_weak")
    return v


def clean_phone(v: str | None) -> str | None:
    if v is None:
        return None
    v = re.sub(r"[\s-]", "", v)
    if v == "":
        return None
    if not EG_PHONE.match(v):
        raise ValueError("phone_invalid")
    return v


# ---------- auth ----------


class SignUpIn(CamelModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str
    phone: str | None = None
    plan: PlanId | None = None

    _pw = field_validator("password")(check_password)
    _ph = field_validator("phone")(clean_phone)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("name_short")
        return v


class LoginIn(CamelModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class ForgotIn(CamelModel):
    email: EmailStr


class ResetIn(CamelModel):
    token: str = Field(min_length=10, max_length=200)
    password: str

    _pw = field_validator("password")(check_password)


class WorkspaceOut(CamelModel):
    id: str
    name: str
    role: str
    plan: PlanId
    timezone: str
    onboarding_complete: bool


class UserOut(CamelModel):
    """Frontend `User` plus the session facts the route guards need."""

    id: str
    name: str
    email: str
    avatar_url: str | None = None
    phone: str | None = None
    plan: PlanId
    onboarding_complete: bool
    workspace: WorkspaceOut


class ProfilePatch(CamelModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    locale: Literal["ar", "en"] | None = None

    _ph = field_validator("phone")(clean_phone)


class PasswordChangeIn(CamelModel):
    current: str = Field(min_length=1, max_length=128)
    next: str

    _pw = field_validator("next")(check_password)


# ---------- brand ----------


class BrandColors(BaseModel):
    model_config = ConfigDict(extra="forbid")
    primary: str
    secondary: str
    accent: str

    @field_validator("primary", "secondary", "accent")
    @classmethod
    def _hex(cls, v: str) -> str:
        if not HEX.match(v):
            raise ValueError("color_hex")
        return v.upper()


class BrandFonts(BaseModel):
    model_config = ConfigDict(extra="forbid")
    heading: str
    body: str

    @field_validator("heading", "body")
    @classmethod
    def _allowed(cls, v: str) -> str:
        if v not in ALLOWED_FONTS:
            raise ValueError("font_not_allowed")
        return v


class BrandKitIn(BaseModel):
    """The Brand Kit JSON from CLAUDE.md section 3 (snake_case on purpose)."""

    model_config = ConfigDict(extra="forbid")
    brand_name: str = Field(min_length=1, max_length=80)
    business_type: BusinessType
    colors: BrandColors
    fonts: BrandFonts
    tone: Tone
    language: ContentLanguage
    style: str = Field(default="", max_length=300)
    # "" | "generated:<monogram|wordmark|badge>" | "/api/v1/files/<id>/content"
    logo_url: str = Field(default="", max_length=200)

    @field_validator("logo_url")
    @classmethod
    def _logo(cls, v: str) -> str:
        if (
            v == ""
            or re.fullmatch(r"generated:(monogram|wordmark|badge)", v)
            or re.fullmatch(r"/api/v1/files/[\w-]{4,32}/content", v)
        ):
            return v
        raise ValueError("logo_url_invalid")


class Audience(CamelModel):
    age_range: tuple[int, int] = (18, 45)
    interests: list[str] = Field(default_factory=list, max_length=20)
    area: str = Field(default="", max_length=120)

    @model_validator(mode="after")
    def _range(self):
        lo, hi = self.age_range
        if not (10 <= lo <= hi <= 100):
            raise ValueError("age_range_invalid")
        return self


class BusinessProfileIn(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    type: BusinessType
    description: str = Field(default="", max_length=1000)
    city: str = Field(default="", max_length=80)
    offering: Literal["products", "services", "both"]
    website: str | None = Field(default=None, max_length=300)
    audience: Audience = Field(default_factory=Audience)
    goal: Literal["sales", "followers", "messages", "awareness"]
    monthly_budget: int | None = Field(default=None, ge=0, le=100_000_000)
    competitors: list[str] = Field(default_factory=list, max_length=10)


class OnboardingCompleteIn(CamelModel):
    brand: BrandKitIn
    business: BusinessProfileIn
    # Kept for the frontend signature; Telegram and files are their own endpoints.
    setup: dict | None = None


class AnalyzeLogoIn(CamelModel):
    logo_file_id: str
    business_type: BusinessType


class LogoAnalysisOut(CamelModel):
    colors: BrandColors
    style_tags: list[str]
    tone: Tone
    low_confidence: bool


class BuildBrandIn(CamelModel):
    business_type: BusinessType = Field(alias="type")
    tone: Tone | None = None
    description: str | None = Field(default=None, max_length=1000)
    words: list[str] | None = Field(default=None, max_length=3)
    likes: str | None = Field(default=None, max_length=500)
    language: ContentLanguage | None = None


class BrandProposalOut(CamelModel):
    logos: list[Literal["monogram", "wordmark", "badge"]]
    palettes: list[BrandColors]
    fonts: list[dict]
    tone: Tone
    style_tags: list[str]


# ---------- files ----------


class UploadedFileOut(CamelModel):
    id: str
    name: str
    size_bytes: int
    kind: str
    status: str
    uploaded_at: datetime
    fail_reason: str | None = None
    url: str


assert set(BUSINESS_TYPES) == set(BusinessType.__args__)  # type: ignore[attr-defined]
