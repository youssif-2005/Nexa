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
    else:
        raise KeyError(f"no fake output for task {task}")
    return schema.model_validate(out).model_dump()
