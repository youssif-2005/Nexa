"""Output schemas the models must return (validated after every call)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.brand_config import ALLOWED_FONTS, STYLE_TAG_IDS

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


class VideoShot(Strict):
    visual: str = Field(max_length=600, description="English: what is seen, what moves, camera and light")


class ReelVideoPromptOut(Strict):
    shots: list[VideoShot] = Field(min_length=1, max_length=6)
    look: str = Field(max_length=300)
    sound: str = Field(max_length=300)


class ScreenLine(Strict):
    text: str = Field(max_length=60, description="the words on the screen")
    strong: str = Field(max_length=40, description="one or two words copied exactly from text to highlight, or empty")


class ReelVideoTextsOut(Strict):
    hook: ScreenLine
    points: list[ScreenLine] = Field(min_length=1, max_length=6)
    cta: ScreenLine
    comment_word: str = Field(max_length=20, description="the one word viewers are asked to comment, or empty")
    music: Literal["oriental", "upbeat", "calm"]
    steam: bool = Field(description="true only for food or a drink that is served hot")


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


# ---------- Data Analyst (Phase 3c) ----------

ColumnRole = Literal["order_id", "date", "quantity", "price", "revenue", "product", "customer", "category"]


class ColumnRoleOut(Strict):
    role: ColumnRole
    column_index: int = Field(ge=0, description="index of the column in the list you were given")


class ColumnMapOut(Strict):
    columns: list[ColumnRoleOut] = Field(max_length=8, description="only columns you are confident about")


class DataSummaryOut(Strict):
    summary: str = Field(
        max_length=600, description="2 to 3 short sentences for the owner, using only the given numbers"
    )


class DocFindingsOut(Strict):
    summary: str = Field(max_length=600, description="2 to 3 short sentences about what the document says")
    praise: str = Field(default="", max_length=80, description="what readers praise most, a few words, or empty")
    request: str = Field(default="", max_length=80, description="the most repeated request, a few words, or empty")
    findings: list[str] = Field(default_factory=list, max_length=4, description="short useful findings")


class DataAnswerOut(Strict):
    text: str = Field(max_length=500, description="the answer in 1 to 2 short sentences")


# ---------- Competitors (Phase 3d-1) ----------

ShortText = Field(max_length=80)


class CompetitorProfileOut(Strict):
    """null (or an empty list) means the pasted text did not say."""

    products: list[str] | None = Field(default=None, max_length=8, description="products or services named in the text")
    price_level: Literal[1, 2, 3] | None = Field(
        default=None, description="1 budget, 2 mid, 3 premium; only if prices are given"
    )
    posts_per_week: float | None = Field(default=None, ge=0, le=100, description="only if post dates show it")
    themes: list[str] | None = Field(default=None, max_length=6, description="recurring topics of their posts")
    strengths: list[str] | None = Field(default=None, max_length=5, description="what customers or the text praise")


class SwotOut(Strict):
    strengths: list[str] = Field(default_factory=list, max_length=4)
    weaknesses: list[str] = Field(default_factory=list, max_length=4)
    opportunities: list[str] = Field(default_factory=list, max_length=4)
    threats: list[str] = Field(default_factory=list, max_length=4)


class RecommendationOut(Strict):
    title: str = Field(max_length=120)
    why: str = Field(max_length=300, description="which provided fact this comes from")
    tool: Literal["content", "images", "scheduler", "occasions"]
    content_kind: Literal["post", "ad", "reel"] | None = None
    topic: str | None = Field(default=None, max_length=120, description="topic for a content or image action")


class CompetitorAnalysisOut(Strict):
    swot: SwotOut
    recommendations: list[RecommendationOut] = Field(default_factory=list, max_length=3)
    limited_data: bool = Field(description="true when the provided information is too thin for firm conclusions")
    note: str = Field(default="", max_length=300, description="one sentence on what information is missing, if any")


# ---------- MINTA Assistant (Phase 3d-2) ----------


class AssistantCardOut(Strict):
    """The card under the answer. Chart numbers are never written by the model: it only picks a source."""

    kind: Literal["none", "chart", "post", "image", "tool"] = "none"
    chart: Literal["sales_by_product", "sales_by_month", "sales_by_weekday"] | None = None
    caption: str | None = Field(default=None, max_length=1200, description="for kind post: the full post text")
    topic: str | None = Field(default=None, max_length=120, description="for kind post or image")
    tool: Literal["analyst", "scheduler", "competitors", "occasions", "brand", "content", "images"] | None = None


class AssistantReplyOut(Strict):
    text: str = Field(max_length=1500, description="the answer, short and practical")
    card: AssistantCardOut = Field(default_factory=AssistantCardOut)
    follow_ups: list[str] = Field(
        default_factory=list, max_length=3, description="short next questions the owner could ask"
    )
    missing_data: bool = Field(default=False, description="true when the context does not have what the question needs")


class AutopilotPostOut(Strict):
    text: str = Field(description="the post caption, ready to publish, no hashtags")
    topic: str = Field(max_length=80, description="2 to 5 words naming the subject")


class AutopilotPlanOut(Strict):
    posts: list[AutopilotPostOut] = Field(min_length=1, max_length=14)


class OccasionCampaignOut(Strict):
    greeting: str = Field(description="the greeting post for the day")
    offer_title: str = Field(default="", max_length=80)
    offer_details: str = Field(default="", max_length=400)
    announcement: str = Field(default="", description="post announcing the offer before the day; empty without offer")
    headline: str = Field(max_length=60, description="2 to 5 words for the image")
    image_prompt: str = Field(max_length=300, description="English picture description, no text in it")


class ChatbotReplyOut(Strict):
    intent: Literal["greeting", "question", "order", "complaint", "other"]
    answered: bool = Field(description="true only when the reply comes from the business info given")
    source: Literal["hours", "location", "menu", "faq", "greeting", "none"] = "none"
    reply: str = Field(default="", max_length=900, description="empty when answered is false")


class SupportReplyOut(Strict):
    answered: bool = Field(description="true only when the reply comes from the MINTA facts given")
    reply: str = Field(default="", max_length=900, description="empty when answered is false")


# ---------- Style learning from previous posts ----------

Font = Literal[tuple(sorted(ALLOWED_FONTS))]  # type: ignore[valid-type]  (only fonts the app ships)
Mood = Literal["warm", "cozy", "fresh", "energetic", "calm", "luxurious", "playful", "minimal"]


class CaptionOcrOut(Strict):
    readable: bool = Field(description="false when the image has no readable caption text")
    text: str = Field(default="", max_length=3000, description="the caption exactly as written, line breaks kept")
    confidence: float = Field(ge=0, le=1)


class LayoutOut(Strict):
    text_position: Literal["top", "center", "bottom", "none", "mixed"]
    alignment: Literal["start", "center", "end", "mixed"]
    text_weight: Literal["light", "regular", "bold", "heavy"]
    text_style: Literal["plain", "outlined", "shadow", "boxed", "handwritten"]
    text_color: str | None = Field(default=None, pattern=HEX, description="the usual headline color, if any")
    band_shape: Literal["none", "straight", "rounded", "diagonal", "wave"]
    logo_position: Literal["top_start", "top_end", "bottom_start", "bottom_end", "center", "none"]
    logo_size: Literal["small", "medium", "large", "none"]
    margins: Literal["tight", "normal", "wide"]


class PhotoStyleOut(Strict):
    lighting: Literal["bright", "soft", "natural", "dim", "dramatic", "studio"]
    angle: Literal["top_down", "eye_level", "close_up", "wide", "angled", "mixed"]
    saturation: Literal["muted", "natural", "vivid"]
    contrast: Literal["low", "medium", "high"]
    background: Literal["plain", "textured", "lifestyle", "outdoor", "studio", "graphic"]
    mood: list[Mood] = Field(min_length=1, max_length=3)
    subject: Literal["product", "food", "drink", "people", "place", "graphic", "text_only", "mixed"]
    description: str = Field(max_length=240, description="one English sentence describing the usual pictures")
    light_direction: Literal["left", "right", "top", "front", "back", "mixed"] = "mixed"
    warmth: Literal["warm", "neutral", "cool"] = "neutral"
    surfaces: list[Literal["wood", "marble", "stone", "fabric", "paper", "metal", "plain", "none"]] = Field(
        default_factory=list, max_length=3
    )
    props: list[Literal["cups", "plates", "cutlery", "napkins", "leaves", "flowers", "beans", "ingredients",
                        "packaging", "none"]] = Field(default_factory=list, max_length=4)  # fmt: skip


class WritingStyleOut(Strict):
    language: Literal["egyptian", "msa", "english", "mixed"]
    formality: Literal["casual", "friendly", "formal"]
    sentence_length: Literal["short", "medium", "long"]
    emoji_use: Literal["none", "few", "many"]
    hashtag_habit: Literal["none", "few", "many"]
    hashtag_position: Literal["end", "inline", "none"]
    cta_style: Literal["none", "soft", "direct", "question"]
    example_phrasings: list[str] = Field(
        default_factory=list, max_length=5, description="short typical phrases (6 words at most), never a caption"
    )


class Slot(Strict):
    """A box normalized 0..1 on the artwork. Plain numbers without bounds: the code clamps them (bounds and
    fixed-length arrays make the schema too complex for some providers)."""

    x: float
    y: float
    w: float
    h: float


class TextSlotOut(Strict):
    role: Literal["headline", "price", "tagline"]
    box: Slot
    align: Literal["start", "center", "end"]
    size_ratio: float = Field(description="letter height / artwork height")
    weight: Literal["regular", "bold", "heavy"]


class AdTemplateOut(Strict):
    """How one old ad is built (one per image, in the same order)."""

    product_box: Slot | None = Field(default=None, description="where the product sits; null when there is none")
    product_rotation: float = 0
    shadow: Literal["none", "soft", "contact", "hard"]
    background_type: Literal["solid", "gradient", "pattern", "photographic"]
    text_slots: list[TextSlotOut] = Field(default_factory=list, max_length=3)
    logo_box: Slot | None = None
    frame: Literal["none", "border", "rounded_border", "corner_shapes", "circle_behind_product", "brush_stroke"]
    margins: Literal["tight", "normal", "wide"]
    confidence: float


class StyleTemplatesOut(Strict):
    templates: list[AdTemplateOut]


class StyleAnalysisOut(Strict):
    layout: LayoutOut
    layout_confidence: float = Field(ge=0, le=1)
    photo_style: PhotoStyleOut
    photo_style_confidence: float = Field(ge=0, le=1)
    nearest_font: Font
    nearest_font_confidence: float = Field(ge=0, le=1)
    writing_style: WritingStyleOut
    writing_style_confidence: float = Field(ge=0, le=1)


class StyleSampleOut(Strict):
    caption: str = Field(max_length=1200)
    headline: str = Field(max_length=60, description="2 to 5 words for the image")
    image_prompt: str = Field(max_length=300, description="English picture description, no text, letters or logos")


class DesignRecipeOut(Strict):
    prompt: str = Field(max_length=1000)
    elements: list[str] = Field(default_factory=list, max_length=12)
    layout_idea: str = Field(max_length=200)
    mood: str = Field(max_length=60)
    confidence: float


class DesignBreakdownOut(Strict):
    designs: list[DesignRecipeOut]


class CutoutReviewOut(Strict):
    ok: bool
    issues: list[Literal["extra_object", "missing_part", "rough_edge", "background_left"]] = Field(default_factory=list)
    product_box: Slot | None = None
    note: str = Field(default="", max_length=200)


class DesignIdeaOut(Strict):
    idea: Literal["badge", "night", "split", "diagonal", "spotlight", "band", "frame", "corner"]
    mood: Literal["bright", "dark", "pale"]
    surface: Literal["wood", "stone", "studio"]
    pattern: bool
    twist: str = Field(max_length=160)


class DesignIdeasOut(Strict):
    layouts: list[DesignIdeaOut] = Field(max_length=4)


SCHEMAS: dict[str, type[BaseModel]] = {
    "smoke": SmokeOut,
    "brand_kit_build": BrandBuildOut,
    "brand_kit_extract": BrandExtractOut,
    "content_post": PostsOut,
    "content_ad": AdsOut,
    "content_reel": ReelsOut,
    "reel_video_prompt": ReelVideoPromptOut,
    "reel_video_texts": ReelVideoTextsOut,
    "content_hashtags": HashtagSetsOut,
    "hashtag_suggest": HashtagSuggestOut,
    "content_ideas": IdeasOut,
    "image_headline": ImageHeadlineOut,
    "data_column_map": ColumnMapOut,
    "data_summary": DataSummaryOut,
    "data_question": DataAnswerOut,
    "doc_findings": DocFindingsOut,
    "competitor_profile": CompetitorProfileOut,
    "competitor_analysis": CompetitorAnalysisOut,
    "assistant": AssistantReplyOut,
    "autopilot_post": AutopilotPlanOut,
    "occasion_campaign": OccasionCampaignOut,
    "chatbot_reply": ChatbotReplyOut,
    "chatbot_test": ChatbotReplyOut,
    "support_reply": SupportReplyOut,
    "caption_ocr": CaptionOcrOut,
    "style_analysis": StyleAnalysisOut,
    "style_templates": StyleTemplatesOut,
    "design_breakdown": DesignBreakdownOut,
    "cutout_review": CutoutReviewOut,
    "design_ideas": DesignIdeasOut,
    "style_sample": StyleSampleOut,
}
