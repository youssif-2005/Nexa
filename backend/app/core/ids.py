import secrets


def new_id(prefix: str) -> str:
    """Prefixed random id, e.g. usr_k3J9xQ2mP0aB (safe in URLs, not guessable)."""
    return f"{prefix}_{secrets.token_urlsafe(9).replace('-', 'x').replace('_', 'z')}"
