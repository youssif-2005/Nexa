"""Command: `uv run python -m app.admin_add you@example.com "Your name"` (the first site admin)."""


def main() -> None:
    """Make the first site admin (or a new password link for one): prints a one-time link to set the password.

    Usage: uv run python -m app.admin_add you@example.com "Your name"
    """
    import sys

    if len(sys.argv) < 2 or "@" not in sys.argv[1]:
        print('Usage: uv run python -m app.admin_add you@example.com "Your name"')
        return
    from app.cli import migrate

    migrate()
    from sqlalchemy import select

    from app.db.session import get_db
    from app.models import Admin
    from app.services import admin_auth

    email = sys.argv[1].strip().lower()
    name = (sys.argv[2].strip() if len(sys.argv) > 2 else "") or email.split("@")[0]
    gen = get_db()
    db = next(gen)
    try:
        admin = db.scalar(select(Admin).where(Admin.email == email)) or admin_auth.create(db, name, email)
        if admin.disabled_at is not None:
            print("This admin is disabled. Another admin can turn the account back on from the panel.")
            return
        link = admin_auth.invite_link(db, admin)
        db.commit()
        print("Open this link once within 48 hours and choose your password (do not share it):")
        print(link)
    finally:
        gen.close()


if __name__ == "__main__":
    main()
