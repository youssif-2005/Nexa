"""Provider adapters. Each one turns (system, user text, images, output schema) into JSON text.

The rest of the backend never imports a provider SDK; only this file does. Keys come from settings
and are never logged: errors are reduced to a short `kind` before they leave this module.
"""

import base64
import json
import logging
from dataclasses import dataclass, field

from pydantic import BaseModel

from app.ai.config import ModelSpec
from app.core.config import get_settings

log = logging.getLogger("nexa.ai")

RETRYABLE = {"timeout", "rate_limited", "provider_error", "connection"}


class ProviderError(Exception):
    """kind: timeout | rate_limited | provider_error | connection | quota | auth | bad_request | refusal."""

    def __init__(self, kind: str, retry_after: float | None = None, request_id: str | None = None):
        super().__init__(kind)
        self.kind = kind
        self.retry_after = retry_after
        self.request_id = request_id

    @property
    def retryable(self) -> bool:
        return self.kind in RETRYABLE


@dataclass
class ImageInput:
    data: bytes
    media_type: str  # image/png | image/jpeg | image/webp | image/gif


@dataclass
class ProviderRequest:
    task: str
    system: str
    user: str
    schema: type[BaseModel]
    images: list[ImageInput] = field(default_factory=list)
    effort: str | None = None
    inputs: dict = field(default_factory=dict)  # only the fake provider reads these


@dataclass
class ProviderResult:
    text: str
    input_tokens: int = 0
    output_tokens: int = 0
    request_id: str | None = None
    model: str | None = None  # the model the provider says answered (may differ after a server-side fallback)


# ---------------------------------------------------------------- fake


class FakeProvider:
    """Deterministic, schema-valid outputs. Tests can script failures per model id:
    `FakeProvider.script["fake-a"] = ["timeout", "ok"]` (consumed in order; "invalid" returns bad JSON)."""

    script: dict[str, list[str]] = {}

    def generate(self, spec: ModelSpec, req: ProviderRequest) -> ProviderResult:
        from app.ai.fake_outputs import fake_output

        steps = self.script.get(spec.model_id)
        step = steps.pop(0) if steps else "ok"
        if step == "invalid":
            return ProviderResult(text="not json", input_tokens=100, output_tokens=5)
        if step != "ok":
            raise ProviderError(step)
        out = fake_output(req.task, req.inputs, req.schema)
        text = json.dumps(out, ensure_ascii=False)
        # Rough token numbers so cost math and caps can be tested.
        return ProviderResult(text=text, input_tokens=len(req.system + req.user) // 3, output_tokens=len(text) // 3)


# ---------------------------------------------------------------- anthropic


class AnthropicProvider:
    def __init__(self) -> None:
        import anthropic

        self._sdk = anthropic
        # The SDK retries by itself; we retry once and then fall back, so keep its own retries off.
        self.client = anthropic.Anthropic(api_key=get_settings().anthropic_api_key, max_retries=0)

    def generate(self, spec: ModelSpec, req: ProviderRequest) -> ProviderResult:
        a = self._sdk
        content: list[dict] = [
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": img.media_type,
                    "data": base64.standard_b64encode(img.data).decode(),
                },
            }
            for img in req.images
        ]
        content.append({"type": "text", "text": req.user})
        output_config: dict = {"format": {"type": "json_schema", "schema": a.transform_schema(req.schema)}}
        if req.effort:
            output_config["effort"] = req.effort
        kwargs = dict(
            model=spec.model_id,
            max_tokens=spec.max_tokens,
            system=[{"type": "text", "text": req.system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": content}],
            output_config=output_config,
            timeout=spec.timeout_s,
        )
        try:
            if spec.refusal_fallback:
                # On a safety decline the API re-runs the request on a suitable model in the same call.
                msg = self.client.beta.messages.create(
                    betas=["server-side-fallback-2026-07-01"], fallbacks="default", **kwargs
                )
            else:
                msg = self.client.messages.create(**kwargs)
        except a.APITimeoutError as e:
            raise ProviderError("timeout") from e
        except a.RateLimitError as e:
            raise ProviderError("rate_limited", _retry_after(e), _rid(e)) from e
        except a.AuthenticationError as e:
            raise ProviderError("auth", request_id=_rid(e)) from e
        except a.PermissionDeniedError as e:
            raise ProviderError("auth", request_id=_rid(e)) from e
        except a.BadRequestError as e:
            text = str(getattr(e, "message", "")).lower()
            kind = "quota" if "credit balance" in text else "bad_request"
            raise ProviderError(kind, request_id=_rid(e)) from e
        except a.APIStatusError as e:
            kind = "quota" if e.status_code == 402 else "provider_error"
            raise ProviderError(kind, _retry_after(e), _rid(e)) from e
        except a.APIConnectionError as e:
            raise ProviderError("connection") from e
        rid = getattr(msg, "_request_id", None)
        usage = msg.usage
        tokens_in = (usage.input_tokens or 0) + (getattr(usage, "cache_read_input_tokens", 0) or 0)
        tokens_out = usage.output_tokens or 0
        if msg.stop_reason == "refusal":
            raise ProviderError("refusal", request_id=rid)
        text = "".join(b.text for b in msg.content if b.type == "text")
        return ProviderResult(
            text=text, input_tokens=tokens_in, output_tokens=tokens_out, request_id=rid,
            model=getattr(msg, "model", None),
        )  # fmt: skip


def _rid(e) -> str | None:
    return getattr(e, "request_id", None)


def _retry_after(e) -> float | None:
    try:
        v = e.response.headers.get("retry-after")
        return float(v) if v else None
    except Exception:  # noqa: BLE001
        return None


# ---------------------------------------------------------------- gemini


class GeminiProvider:
    """Google AI Studio free tier, for local development with fake demo data only:
    Google may use free-tier inputs to improve its products."""

    def __init__(self) -> None:
        from google import genai

        self.client = genai.Client(api_key=get_settings().gemini_api_key)

    def generate(self, spec: ModelSpec, req: ProviderRequest) -> ProviderResult:
        from google.genai import errors, types

        parts = [types.Part.from_bytes(data=img.data, mime_type=img.media_type) for img in req.images]
        parts.append(types.Part.from_text(text=req.user))
        config = types.GenerateContentConfig(
            system_instruction=req.system,
            max_output_tokens=spec.max_tokens,
            response_mime_type="application/json",
            response_json_schema=req.schema.model_json_schema(),
            http_options=types.HttpOptions(timeout=int(spec.timeout_s * 1000)),
        )
        try:
            resp = self.client.models.generate_content(model=spec.model_id, contents=parts, config=config)
        except errors.ClientError as e:
            code = getattr(e, "code", 400)
            kind = {429: "rate_limited", 401: "auth", 403: "auth", 404: "bad_request"}.get(code, "bad_request")
            raise ProviderError(kind) from e
        except errors.ServerError as e:
            raise ProviderError("provider_error") from e
        except errors.APIError as e:
            raise ProviderError("provider_error") from e
        except Exception as e:  # network errors and timeouts from the HTTP layer
            name = type(e).__name__.lower()
            raise ProviderError("timeout" if "timeout" in name else "connection") from e
        usage = resp.usage_metadata
        tokens_in = (usage.prompt_token_count or 0) if usage else 0
        tokens_out = ((usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0)) if usage else 0
        text = resp.text or ""
        if not text:
            reason = str(resp.candidates[0].finish_reason) if resp.candidates else ""
            raise ProviderError("refusal" if "SAFETY" in reason else "provider_error")
        return ProviderResult(
            text=text, input_tokens=tokens_in, output_tokens=tokens_out, model=getattr(resp, "model_version", None)
        )


# ---------------------------------------------------------------- registry

_instances: dict[str, object] = {}


def get_provider(name: str):
    if name == "fake":
        return FakeProvider()
    if name not in _instances:
        _instances[name] = {"anthropic": AnthropicProvider, "gemini": GeminiProvider}[name]()
    return _instances[name]


def reset_providers() -> None:
    _instances.clear()
