"""cloudflare: base pictures from Cloudflare Workers AI (experimental, decision P4X-CLOUDFLARE-IMAGE).

POST {CLOUDFLARE_API_BASE}/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/run/{CLOUDFLARE_IMAGE_MODEL}
with `Authorization: Bearer {CLOUDFLARE_API_TOKEN}`. The token is never logged, never put in an error, and
httpx request logging is kept at WARNING (it would not contain the token anyway: it is a header).

- Cost: estimated from the neurons the response reports, at the paid rate in registry.yaml (marked
  unverified; the first 10,000 neurons a day are free, so the bill can be lower).
  Free-tier terms may change: demo prompts only.
- The picture must have no text (the prompt ends with NO_TEXT_SUFFIX); the overlay adds the words in code.
- Sizes: we ask for the closest size the model can make (longest side 1024, multiples of 64); the caller
  resizes and crops to the exact target (post 1080x1080, story 1080x1920, cover 1920x1080). Models that do not
  take width/height (FLUX.1 schnell makes squares) are asked again with the prompt only, then cropped.
- Requests: JSON for most models; multipart/form-data for the FLUX.2 family (their input schema is
  `{"multipart": {...}}`, even for a prompt alone). CLOUDFLARE_IMAGE_INPUT=auto picks by model id, and a JSON
  request the API refuses as "multipart" is sent again as a form.
- Responses: a binary image (image/png, image/jpeg) or JSON `{"result": {"image": "<base64>"}}`.
- No silent fallback: a failure is an error with a clear Arabic message, and the run is refunded.
"""

import base64
import io
import json
import logging

import httpx
from PIL import Image

from app.core.config import get_settings
from app.core.errors import AppError
from app.images.providers import ImageJob, ImageOut

for _name in ("httpx", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)

MAX_SIDE = 1024
STEP = 64
SAFETY_WORDS = ("nsfw", "safety", "unsafe", "not safe", "content policy", "flagged", "inappropriate")
QUOTA_WORDS = ("allocation", "quota", "neurons", "rate limit", "too many requests", "capacity exceeded")
SIZE_WORDS = ("width", "height", "additional properties", "additionalproperties", "schema", "num_steps")

_transport: httpx.BaseTransport | None = None


def set_transport(transport: httpx.BaseTransport | None) -> None:
    """Tests route calls to a fake Workers AI server."""
    global _transport
    _transport = transport


def closest_size(width: int, height: int) -> tuple[int, int]:
    """Same aspect ratio, longest side MAX_SIDE, both sides multiples of STEP."""
    scale = MAX_SIDE / max(width, height)
    return (max(STEP, round(width * scale / STEP) * STEP), max(STEP, round(height * scale / STEP) * STEP))


def _price_entry() -> dict:
    from app.ai import config as aicfg

    return (aicfg._raw()[0].get("image_models") or {}).get("cloudflare") or {}


def price_per_image() -> float:
    return float(_price_entry().get("price_per_image_usd") or 0)


def estimated_cost(neurons: float | None) -> float:
    """Estimated USD at the paid rate (registry.yaml, unverified), so ai_calls can be compared with the bill.
    The daily free allocation is not subtracted here: the bill shows what was really charged.
    """
    if neurons is None:
        return price_per_image()
    return round(neurons / 1000 * float(_price_entry().get("price_per_1000_neurons_usd") or 0), 9)


def _fail(code: str, status: int, detail: str) -> AppError:
    return AppError(code, status, {"lastError": detail[:60]})


def _messages(r: httpx.Response) -> str:
    try:
        body = r.json()
    except ValueError:
        return r.text[:300]
    errs = body.get("errors") or []
    return " ".join(str(e.get("message", "")) if isinstance(e, dict) else str(e) for e in errs)[:300] or str(body)[:300]


def _neurons(r: httpx.Response, body: dict | None) -> float | None:
    for key, value in r.headers.items():
        if "neuron" in key.lower():
            try:
                return float(value)
            except ValueError:
                pass
    if body:
        for holder in (body.get("result") if isinstance(body.get("result"), dict) else {}, body):
            usage = holder.get("usage") if isinstance(holder, dict) else None
            if isinstance(usage, dict):
                for k, v in usage.items():
                    if "neuron" in k.lower() and isinstance(v, int | float):
                        return float(v)
    return None


def _small_png(data: bytes, limit: int = 511) -> bytes:
    """References must be under 512x512 for the FLUX.2 models on Workers AI."""
    img = Image.open(io.BytesIO(data))
    img.load()
    if max(img.size) > limit:
        img.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


class CloudflareImageProvider:
    name = "cloudflare"

    def __init__(self) -> None:
        s = get_settings()
        if not s.cloudflare_account_id or not s.cloudflare_api_token or not s.cloudflare_image_model:
            raise _fail("image_not_configured", 503, "CLOUDFLARE_ACCOUNT_ID, _API_TOKEN or _IMAGE_MODEL is empty")
        self.model = s.cloudflare_image_model.strip().lstrip("/")
        self.url = f"{s.cloudflare_api_base.rstrip('/')}/accounts/{s.cloudflare_account_id.strip()}/ai/run/{self.model}"
        self._token = s.cloudflare_api_token.strip()
        self.timeout = s.cloudflare_image_timeout_s
        mode = (s.cloudflare_image_input or "auto").lower()
        self.multipart = mode == "multipart" or (mode == "auto" and "flux-2" in self.model.lower())
        # FLUX.2 models take up to 4 reference pictures (input_image_0..3, each under 512x512).
        self.supports_refs = "flux-2" in self.model.lower()

    def __repr__(self) -> str:  # never print the token
        return f"CloudflareImageProvider(model={self.model!r})"

    def _post(self, body: dict, refs: tuple[bytes, ...] = ()) -> httpx.Response:
        headers = {"Authorization": f"Bearer {self._token}"}
        try:
            with httpx.Client(transport=_transport, timeout=self.timeout) as client:
                if self.multipart:
                    # Form fields as multipart parts (files= with no filename forces multipart/form-data).
                    form = {k: (None, str(v)) for k, v in body.items()}
                    for i, data in enumerate(refs[:4]):
                        form[f"input_image_{i}"] = (f"ref{i}.png", _small_png(data), "image/png")
                    return client.post(self.url, files=form, headers=headers)
                return client.post(self.url, json=body, headers=headers)
        except httpx.TimeoutException:
            raise _fail("image_unavailable", 503, "timeout") from None
        except httpx.HTTPError:
            raise _fail("image_unavailable", 503, "connection") from None

    def generate(self, job: ImageJob) -> ImageOut:
        w, h = closest_size(job.width, job.height)
        sized = {"prompt": job.prompt, "width": w, "height": h, "seed": job.seed}
        refs = job.refs if self.supports_refs else ()
        if job.refs and not refs:
            raise _fail("image_not_configured", 503, "model_without_references")
        r = self._post(sized, refs)
        if r.status_code == 400 and not self.multipart and "multipart" in _messages(r).lower():
            self.multipart = True  # this model takes form data: remember it for the rest of the run
            r = self._post(sized)
        if r.status_code == 400 and any(word in _messages(r).lower() for word in SIZE_WORDS):
            r = self._post({"prompt": job.prompt, "seed": job.seed}, refs)  # model without size options: crop in code
        self._raise_for(r)
        png, body = self._image(r)
        neurons = _neurons(r, body)
        return ImageOut(png=png, model=self.model, cost_usd=estimated_cost(neurons), neurons=neurons)

    @staticmethod
    def _raise_for(r: httpx.Response) -> None:
        if r.status_code < 400:
            return
        text = _messages(r).lower()
        if r.status_code == 429 or any(w in text for w in QUOTA_WORDS):
            raise _fail("image_quota", 429, f"quota_{r.status_code}")
        if any(w in text for w in SAFETY_WORDS):
            raise _fail("image_blocked", 422, f"blocked_{r.status_code}")
        if r.status_code in (401, 403):
            raise _fail("image_not_configured", 503, f"auth_{r.status_code}")
        if r.status_code == 404 or "no such model" in text or "not found" in text:
            raise _fail("image_not_configured", 503, "model_not_found")
        if r.status_code >= 500:
            raise _fail("image_unavailable", 503, f"server_{r.status_code}")
        raise _fail("image_unavailable", 502, f"client_{r.status_code}")

    @staticmethod
    def _image(r: httpx.Response) -> tuple[bytes, dict | None]:
        ctype = r.headers.get("content-type", "").lower()
        body: dict | None = None
        if ctype.startswith("image/"):
            data = r.content
        else:
            try:
                body = r.json()
            except (ValueError, json.JSONDecodeError):
                raise _fail("image_unavailable", 502, "not_an_image") from None
            if body.get("success") is False:
                text = _messages(r).lower()
                if any(w in text for w in SAFETY_WORDS):
                    raise _fail("image_blocked", 422, "blocked")
                raise _fail("image_unavailable", 502, "success_false")
            result = body.get("result")
            b64 = result.get("image") if isinstance(result, dict) else result if isinstance(result, str) else None
            if not b64:
                raise _fail("image_unavailable", 502, "no_image")
            if b64.startswith("data:"):
                b64 = b64.split(",", 1)[-1]
            try:
                data = base64.b64decode(b64)
            except ValueError:
                raise _fail("image_unavailable", 502, "bad_base64") from None
        try:
            img = Image.open(io.BytesIO(data))
            img.load()
        except Exception:  # noqa: BLE001
            raise _fail("image_unavailable", 502, "bad_image_bytes") from None
        buf = io.BytesIO()
        img.convert("RGB").save(buf, "PNG")  # the raw picture, normalized to PNG
        return buf.getvalue(), body
