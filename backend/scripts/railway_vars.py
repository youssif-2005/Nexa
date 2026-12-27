"""Writes railway.local (git-ignored): the variables to paste in Railway's Raw Editor. Prints names, never values.

Usage, in backend/: uv run --no-sync python scripts/railway_vars.py
"""

import base64
import os
import secrets
from pathlib import Path

from dotenv import dotenv_values

BACKEND = Path(__file__).resolve().parents[1]
COPIED = ("GEMINI_API_KEY", "GEMINI_TEXT_MODEL", "GEMINI_FALLBACK_MODEL", "IMAGE_PROVIDER", "CLOUDFLARE_ACCOUNT_ID",
          "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_IMAGE_MODEL", "AI_GLOBAL_USD_CAP_MONTH")  # fmt: skip


def main() -> None:
    env = dotenv_values(BACKEND / ".env")
    out = {
        # New keys for the hosted copy: a leak on one side does not open the other.
        "JWT_SECRET": secrets.token_urlsafe(48),
        "TELEGRAM_TOKEN_ENCRYPTION_KEY": base64.urlsafe_b64encode(os.urandom(32)).decode(),
        "AI_PROFILE": "dev",
        "AI_FREE_TIER_IN_PRODUCTION": "true",
        "CLIENT_IP_HEADER": "x-real-ip",
        **{k: env[k] for k in COPIED if env.get(k)},
    }
    path = BACKEND.parent / "railway.local"
    if path.exists():
        raise SystemExit(f"{path} exists already: delete it first if you want new keys.")
    path.write_text("".join(f"{k}={v}\n" for k, v in out.items()), encoding="utf-8")
    print(f"Wrote {path} with: {', '.join(out)}")
    missing = [k for k in COPIED if not env.get(k)]
    if missing:
        print("Empty in .env, left out:", ", ".join(missing))


if __name__ == "__main__":
    main()
