"""Loads registry.yaml and routing.yaml and decides which models a task may use."""

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

from app.core.config import Settings, get_settings

AI_DIR = Path(__file__).resolve().parent
DEV_PROFILE_CHAIN = ["gemini_dev", "gemini_dev_fallback", "haiku"]


@dataclass(frozen=True)
class ModelSpec:
    key: str
    provider: str  # anthropic | gemini | fake
    model_id: str
    price_input_per_mtok: float
    price_output_per_mtok: float
    max_tokens: int
    timeout_s: float
    dev_only: bool = False
    refusal_fallback: bool = False

    def cost_usd(self, input_tokens: int, output_tokens: int) -> float:
        return (input_tokens * self.price_input_per_mtok + output_tokens * self.price_output_per_mtok) / 1_000_000


@dataclass(frozen=True)
class TaskSpec:
    name: str
    prompt: str
    version: str
    models: tuple[str, ...]
    credits: int
    effort: str | None = None
    private: bool = False  # sees the owner's own photos: never sent to a free tier that may use inputs (gemini_dev)
    free_until_paid: bool = False  # the free tier answers only while no paid model has a key, whatever the profile

    @property
    def prompt_version(self) -> str:
        return f"{self.prompt}/{self.version}"


@lru_cache
def _raw() -> tuple[dict, dict]:
    registry = yaml.safe_load((AI_DIR / "registry.yaml").read_text(encoding="utf-8"))
    routing = yaml.safe_load((AI_DIR / "routing.yaml").read_text(encoding="utf-8"))
    return registry, routing


def reload() -> None:
    _raw.cache_clear()


def model_spec(key: str, s: Settings | None = None) -> ModelSpec:
    s = s or get_settings()
    m = _raw()[0]["models"][key]
    model_id = m.get("model_id") or getattr(s, m["model_id_setting"], "")
    return ModelSpec(
        key=key,
        provider=m["provider"],
        model_id=model_id,
        price_input_per_mtok=float(m.get("price_input_per_mtok", 0)),
        price_output_per_mtok=float(m.get("price_output_per_mtok", 0)),
        max_tokens=int(m.get("max_tokens", 2000)),
        timeout_s=float(m.get("timeout_s", 30)),
        dev_only=bool(m.get("dev_only", False)),
        refusal_fallback=bool(m.get("refusal_fallback", False)),
    )


def task_spec(name: str) -> TaskSpec:
    t = _raw()[1]["tasks"].get(name)
    if t is None:
        raise KeyError(f"unknown AI task: {name}")
    return TaskSpec(
        name=name,
        prompt=t["prompt"],
        version=t["version"],
        models=tuple(t["models"]),
        credits=int(t.get("credits", 0)),
        effort=t.get("effort"),
        private=bool(t.get("private", False)),
        free_until_paid=bool(t.get("free_until_paid", False)),
    )


def credit_prices() -> dict[str, int]:
    _, routing = _raw()
    prices = {name: int(t.get("credits", 0)) for name, t in routing["tasks"].items() if name != "smoke"}
    prices.update({name: int(t.get("credits", 0)) for name, t in (routing.get("image_tasks") or {}).items()})
    return prices


def is_usable(spec: ModelSpec, s: Settings) -> bool:
    """A model can be called only if its provider has a key and a model id (and dev-only models stay off prod)."""
    if spec.dev_only and s.is_production and not s.ai_free_tier_in_production:
        return False
    if spec.provider == "fake":
        return True
    if not spec.model_id:
        return False
    if spec.provider == "anthropic":
        return bool(s.anthropic_api_key)
    if spec.provider == "gemini":
        return bool(s.gemini_api_key)
    return False


def resolve_chain(task: str, s: Settings | None = None) -> list[ModelSpec]:
    """The ordered list of models to try for a task, after profile, override and available keys."""
    s = s or get_settings()
    t = task_spec(task)
    if s.ai_provider_override == "fake":
        return [model_spec("fake", s)]
    keys = DEV_PROFILE_CHAIN if s.ai_profile == "dev" and not t.free_until_paid else list(t.models)
    if t.private:
        keys = [k for k in (t.models if s.ai_profile == "dev" else keys) if not k.startswith("gemini_dev")]
    chain = [m for m in (model_spec(k, s) for k in keys) if is_usable(m, s)]
    if t.free_until_paid:
        chain = [m for m in chain if not m.key.startswith("gemini_dev")] or chain
    return chain or [model_spec("fake", s)]


def has_real_model(task: str, s: Settings | None = None) -> bool:
    """False when the task would fall back to the fake provider (no usable key): callers then stay code-only
    instead of saving placeholder answers about the owner's real photos."""
    s = s or get_settings()
    if s.ai_provider_override == "fake":  # tests and offline demos: the fake answers are the point
        return True
    return any(m.provider != "fake" for m in resolve_chain(task, s))
