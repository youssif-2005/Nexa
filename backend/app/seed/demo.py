"""Demo account for the presentation: the cafe "بن وحكاية", owner Kareem, Business plan.

Phase 1 seeds the account, Brand Kit and Business Profile. Phase 5 adds sample sales, posts and occasions.
The password comes from DEMO_USER_PASSWORD in .env (never hardcoded). Safe to run more than once.
"""

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password, utcnow
from app.db.session import get_db
from app.models import User
from app.schemas import BrandKitIn, BusinessProfileIn
from app.services.accounts import create_account
from app.services.brand import save_brand_kit, save_business

BRAND = {
    "brand_name": "بن وحكاية",
    "business_type": "cafe",
    "colors": {"primary": "#6B3E26", "secondary": "#F3E6D8", "accent": "#C8873A"},
    "fonts": {"heading": "Readex Pro", "body": "IBM Plex Sans Arabic"},
    "tone": "youthful",
    "language": "egyptian",
    "style": "warm, cozy, student-friendly",
    "logo_url": "generated:badge",
}

BUSINESS = {
    "name": "بن وحكاية",
    "type": "cafe",
    "description": "كافيه قهوة مختصة ومشروبات باردة قريب من الجامعة",
    "city": "القاهرة",
    "offering": "products",
    "audience": {"ageRange": [18, 26], "interests": ["قهوة", "مذاكرة", "خروجات"], "area": "حول الجامعة"},
    "goal": "sales",
    "monthlyBudget": 3000,
    "competitors": ["كافيه الركن", "بينز آند بوكس"],
}


def seed_demo() -> str:
    s = get_settings()
    if not s.demo_user_password:
        return "Skipped: set DEMO_USER_PASSWORD in backend/.env first."
    db = next(get_db())
    try:
        email = s.demo_user_email.lower()
        if db.scalar(select(User).where(User.email == email)):
            return f"Demo account already exists: {email}"
        user, ws = create_account(
            db, name="كريم", email=email, password_hash=hash_password(s.demo_user_password), phone=None, plan="business"
        )
        save_brand_kit(db, ws.id, BrandKitIn(**BRAND), user.id, source="manual")
        save_business(db, ws.id, BusinessProfileIn(**BUSINESS))
        ws.name = BRAND["brand_name"]
        ws.onboarding_completed_at = utcnow()
        db.commit()
        return f"Demo account created: {email} (Business plan). Password: the DEMO_USER_PASSWORD value in .env."
    finally:
        db.close()
