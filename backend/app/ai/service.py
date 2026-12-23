"""The one entry point every tool uses: `run_text(db, task=..., workspace_id=..., inputs=...)`.

checks (kill switch, USD caps) -> reserve credits -> render prompt -> try each model in the chain
(retries after 1s and 3s on transient errors, one repair on invalid JSON) -> log every attempt in ai_calls ->
commit credits and USD on success, or refund and raise `ai_unavailable`.
"""

import json
import logging
import random
import time
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from jinja2 import Environment, FileSystemLoader, StrictUndefined
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.ai.providers import ImageInput, ProviderError, ProviderRequest, get_provider
from app.ai.schemas import SCHEMAS
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import AiCall
from app.services import credits

log = logging.getLogger("nexa.ai")

_env = Environment(
    loader=FileSystemLoader(str(aicfg.AI_DIR / "prompts")),
    undefined=StrictUndefined,
    autoescape=False,  # noqa: S701  (plain-text prompts, never rendered as HTML)
    keep_trailing_newline=True,
)

REPAIR_NOTE = (
    "\n\nYour previous reply did not match the JSON schema ({error}). "
    "Reply again with only valid JSON that matches the schema."
)


@dataclass
class AiResult:
    data: BaseModel
    model: str
    provider: str
    cost_usd: float
    credits: int
    call_id: str | None = None


def render(task: aicfg.TaskSpec, inputs: dict) -> tuple[str, str]:
    ctx = {
        "brand": inputs.get("brand"),
        "business": inputs.get("business"),
        "language": inputs.get("language", "egyptian"),
        "writing_style": inputs.get("writing_style"),
        "today": datetime.now(ZoneInfo("Africa/Cairo")).date().isoformat(),
    }
    system = _env.get_template("_shared/brand_system.md.j2").render(**ctx)
    user = _env.get_template(f"{task.prompt}/{task.version}.md.j2").render(**{**ctx, **inputs})
    return system, user


def _log_call(db: Session, *, workspace_id, user_id, task, spec, attempt, started, ok, error=None, result=None):
    row = AiCall(
        id=new_id("aic"),
        workspace_id=workspace_id,
        user_id=user_id,
        task=task.name,
        provider=spec.provider,
        model=(result.model if result and isinstance(result.model, str) and result.model else spec.model_id)[:80],
        prompt_version=task.prompt_version,
        attempt=attempt,
        input_tokens=result.input_tokens if result else 0,
        output_tokens=result.output_tokens if result else 0,
        cost_usd=spec.cost_usd(result.input_tokens, result.output_tokens) if result else 0,
        latency_ms=int((time.monotonic() - started) * 1000),
        ok=ok,
        error_code=error,
        request_id=(result.request_id if result else None),
    )
    db.add(row)
    db.commit()
    if row.cost_usd:
        credits.add_usd(db, workspace_id, row.cost_usd)
    return row


def retry_delays() -> list[float]:
    """Delays before each retry of the same model, e.g. [1, 3]: two retries, then the next model."""
    s = get_settings()
    return [float(x) * s.ai_retry_backoff_s for x in s.ai_retry_delays.split(",") if x.strip()]


def _sleep_before_retry(err: ProviderError, delay: float) -> None:
    if delay <= 0:
        return
    wait = delay * (1 + random.random() * 0.2)  # noqa: S311  (small jitter)
    if err.retry_after is not None:
        wait = max(wait, err.retry_after)
    time.sleep(min(wait, 5.0))


def run_text(
    db: Session,
    *,
    task: str,
    workspace_id: str,
    user_id: str | None,
    inputs: dict,
    images: list[ImageInput] | None = None,
    charge: bool = True,
) -> AiResult:
    """charge=False: the call is already paid for (e.g. regenerating one card of a run); USD caps still apply."""
    s = get_settings()
    spec_task = aicfg.task_spec(task)
    schema = SCHEMAS[task]
    if not s.ai_enabled:
        raise AppError("ai_unavailable", 503, {"reason": "disabled"})
    credits.check_caps(db, workspace_id)
    price = spec_task.credits if charge else 0
    reserve_id = credits.reserve(db, workspace_id, price, task)
    try:
        system, user = render(spec_task, inputs)
        chain = aicfg.resolve_chain(task, s)

        def record(spec, attempt, started, ok, error=None, result=None):
            return _log_call(
                db, workspace_id=workspace_id, user_id=user_id, task=spec_task, spec=spec,
                attempt=attempt, started=started, ok=ok, error=error, result=result,
            )  # fmt: skip

        attempt = 0
        last_error = "none"
        for spec in chain:
            provider = get_provider(spec.provider)
            prompt_user, retries, repaired = user, 0, False
            delays = retry_delays()
            while True:
                attempt += 1
                started = time.monotonic()
                req = ProviderRequest(
                    task=task, system=system, user=prompt_user, schema=schema,
                    images=images or [], effort=spec_task.effort, inputs=inputs,
                )  # fmt: skip
                try:
                    result = provider.generate(spec, req)
                except ProviderError as err:
                    last_error = err.kind
                    record(spec, attempt, started, False, err.kind)
                    log.warning("ai task=%s model=%s attempt=%d failed: %s", task, spec.key, attempt, err.kind)
                    if err.kind == "refusal":
                        raise AppError("ai_refused", 422) from None
                    if err.retryable and retries < len(delays):
                        _sleep_before_retry(err, delays[retries])
                        retries += 1
                        continue
                    break  # next model
                try:
                    data = schema.model_validate(json.loads(result.text))
                except (json.JSONDecodeError, ValidationError) as e:
                    last_error = "invalid_output"
                    record(spec, attempt, started, False, "invalid_output", result)
                    if not repaired:
                        repaired = True
                        reason = "not JSON" if isinstance(e, json.JSONDecodeError) else f"{e.error_count()} errors"
                        prompt_user = user + REPAIR_NOTE.format(error=reason)
                        continue
                    break  # next model
                row = record(spec, attempt, started, True, result=result)
                log.info("ai task=%s answered by model=%s (%s) attempt=%d", task, row.model, spec.key, attempt)
                credits.commit(db, workspace_id, reserve_id, row.id)
                return AiResult(
                    data=data, model=row.model, provider=spec.provider,
                    cost_usd=row.cost_usd, credits=price, call_id=row.id,
                )  # fmt: skip
        raise AppError("ai_unavailable", 503, {"lastError": last_error})
    except BaseException:
        credits.refund(db, workspace_id, reserve_id)
        raise
