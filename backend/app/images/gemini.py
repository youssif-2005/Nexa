"""gemini_image: base pictures from the Google Gemini API (experimental, decision P4X-GEMINI-IMAGE).

- Model id and key come from GEMINI_IMAGE_MODEL and GEMINI_IMAGE_API_KEY (a separate variable from the text
  key, even when it holds the same value). The key is never logged or put in an error.
- Paid tier (gemini-3.1-flash-image has no free tier): the price per image comes from registry.yaml and is
  logged in ai_calls.cost_usd and counted toward the caps. On a free-tier model Google may use the inputs, so
  demo prompts only there.
- The picture must have no text (the prompt ends with NO_TEXT_SUFFIX); the overlay adds the words in code.
- The aspect ratio is asked for natively; if the model refuses that setting (or ignores it) the caller crops
  the result to the exact size (fit_to_ratio), so any close ratio works.
- No silent fallback: a failure is an error with a clear Arabic message, and the run is refunded.
"""

import io
import logging

from PIL import Image

from app.core.config import get_settings
from app.core.errors import AppError
from app.images.providers import ImageJob, ImageOut

log = logging.getLogger("nexa.images")

# Aspect ratios the Gemini image models accept; anything else gets the closest one and is cropped.
SUPPORTED = {"1:1": 1.0, "2:3": 2 / 3, "3:2": 1.5, "3:4": 0.75, "4:3": 4 / 3, "4:5": 0.8, "5:4": 1.25,
             "9:16": 9 / 16, "16:9": 16 / 9, "21:9": 21 / 9}  # fmt: skip
BLOCK_REASONS = ("SAFETY", "PROHIBITED", "BLOCKLIST", "IMAGE_SAFETY", "RECITATION", "SPII", "OTHER")


def price_per_image() -> float:
    """From registry.yaml (price_per_image_usd for the configured model)."""
    from app.ai import config as aicfg

    entry = (aicfg._raw()[0].get("image_models") or {}).get("gemini_image") or {}
    return float(entry.get("price_per_image_usd") or 0)


def closest_ratio(width: int, height: int) -> str:
    target = width / height
    return min(SUPPORTED, key=lambda k: abs(SUPPORTED[k] - target))


def _fail(code: str, status: int, detail: str) -> AppError:
    return AppError(code, status, {"lastError": detail})


class GeminiImageProvider:
    name = "gemini_image"

    def __init__(self) -> None:
        s = get_settings()
        if not s.gemini_image_api_key or not s.gemini_image_model:
            raise _fail("image_not_configured", 503, "GEMINI_IMAGE_API_KEY or GEMINI_IMAGE_MODEL is empty")
        from google import genai

        self.model = s.gemini_image_model
        self.timeout_ms = int(s.gemini_image_timeout_s * 1000)
        self.client = genai.Client(api_key=s.gemini_image_api_key)

    def _call(self, prompt: str, ratio: str | None):
        from google.genai import types

        config = types.GenerateContentConfig(
            response_modalities=["TEXT", "IMAGE"],
            image_config=types.ImageConfig(aspect_ratio=ratio) if ratio else None,
            http_options=types.HttpOptions(timeout=self.timeout_ms),
        )
        return self.client.models.generate_content(model=self.model, contents=prompt, config=config)

    def generate(self, job: ImageJob) -> ImageOut:
        from google.genai import errors

        ratio = closest_ratio(job.width, job.height)
        try:
            try:
                resp = self._call(job.prompt, ratio)
            except errors.ClientError as e:
                # Some models do not take image_config: ask without it and crop in code.
                if getattr(e, "code", 0) == 400 and "aspect" in str(getattr(e, "message", "") or "").lower():
                    resp = self._call(job.prompt, None)
                else:
                    raise
        except errors.ClientError as e:
            code = getattr(e, "code", 400)
            if code == 429:
                raise _fail("image_quota", 429, "quota") from None
            if code in (401, 403):
                status = str(getattr(e, "status", "") or "")[:30]  # e.g. PERMISSION_DENIED (an enum, never the key)
                raise _fail("image_not_configured", 503, f"auth_{code}_{status}".rstrip("_")) from None
            if code == 404:
                raise _fail("image_not_configured", 503, "model_not_found") from None
            text = str(getattr(e, "message", "") or "").upper()
            if any(r in text for r in BLOCK_REASONS):
                raise _fail("image_blocked", 422, "blocked") from None
            raise _fail("image_unavailable", 502, f"client_error_{code}") from None
        except errors.ServerError as e:
            raise _fail("image_unavailable", 503, f"server_error_{getattr(e, 'code', 500)}") from None
        except errors.APIError:
            raise _fail("image_unavailable", 503, "api_error") from None
        except AppError:
            raise
        except Exception as e:  # network errors and timeouts from the HTTP layer
            name = type(e).__name__.lower()
            raise _fail("image_unavailable", 503, "timeout" if "timeout" in name else "connection") from None
        model = getattr(resp, "model_version", None) or self.model
        return ImageOut(png=self._png(resp), model=model, cost_usd=price_per_image())

    @staticmethod
    def _png(resp) -> bytes:
        feedback = getattr(resp, "prompt_feedback", None)
        if feedback is not None and getattr(feedback, "block_reason", None):
            raise _fail("image_blocked", 422, f"prompt_blocked:{feedback.block_reason}")
        finish = ""
        for cand in resp.candidates or []:
            finish = str(getattr(cand, "finish_reason", "") or "")
            for part in (cand.content.parts if cand.content else None) or []:
                blob = getattr(part, "inline_data", None)
                if blob is not None and blob.data and (blob.mime_type or "").startswith("image/"):
                    data = blob.data
                    if isinstance(data, str):  # base64 text in some SDK versions
                        import base64

                        data = base64.b64decode(data)
                    try:
                        img = Image.open(io.BytesIO(data))
                        img.load()
                    except Exception:  # noqa: BLE001
                        raise _fail("image_unavailable", 502, "bad_image_bytes") from None
                    buf = io.BytesIO()
                    img.convert("RGB").save(buf, "PNG")  # the raw picture, normalized to PNG
                    return buf.getvalue()
        if any(r in finish.upper() for r in BLOCK_REASONS):
            raise _fail("image_blocked", 422, f"finish:{finish}")
        raise _fail("image_unavailable", 502, f"no_image:{finish or 'empty'}")
