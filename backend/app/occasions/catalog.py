"""Smart Occasions catalog (Phase 4d, decision P4D-OCCASIONS): which occasions exist and how their dates are made.

Date rules:
- fixed:   a Gregorian month and day (New Year, Coptic Christmas Jan 7, national days, world days).
- hijri:   a Hijri month and day, converted with hijridate (Umm al-Qura). Egypt follows its own moon sighting,
           so these dates are approximate (can move by a day): the owner sees "approximate", and the
           occasion_overrides table holds the confirmed date once it is announced.
           A Gregorian year can hold zero, one or two of the same Hijri date (the Hijri year is ~11 days shorter).
- easter:  Orthodox Easter (Julian computus, shown in the Gregorian calendar) plus an offset in days.
           Sham Ennessim is the Monday after, offset 1.
- nth_weekday: the nth given weekday of a month (n = -1 is the last one), e.g. White Friday.

Nothing here talks to the database except `dates_for`, which applies the override table.
"""

import calendar
from dataclasses import dataclass, field
from datetime import date, timedelta

from hijridate import Hijri
from sqlalchemy import select
from sqlalchemy.orm import Session

ALL = ("cafe", "restaurant", "pharmacy", "online_store", "services", "other")
SENSITIVE_TYPES = {"religious", "national"}


@dataclass(frozen=True)
class Occasion:
    key: str  # also the frontend id, and occasions.<key> in its translations
    type: str  # religious | national | social | commercial | global | business
    rule: str  # fixed | hijri | easter | nth_weekday
    args: tuple
    business_types: tuple = ALL
    offer: str = "normal"  # none | soft | normal (before the business-type adjustment)
    approximate: bool = False
    name_ar: str = ""
    name_en: str = ""
    notes: dict = field(default_factory=dict)

    @property
    def sensitive(self) -> bool:
        """Religious and national occasions always need the owner's approval."""
        return self.type in SENSITIVE_TYPES


CATALOG: list[Occasion] = [
    Occasion("newYear", "global", "fixed", (1, 1), name_ar="رأس السنة", name_en="New Year"),
    Occasion("copticChristmas", "religious", "fixed", (1, 7), offer="none", name_ar="عيد الميلاد المجيد",
             name_en="Coptic Christmas"),
    Occasion("jan25", "national", "fixed", (1, 25), offer="none", name_ar="عيد الشرطة وذكرى 25 يناير",
             name_en="Police Day / January 25"),
    Occasion("ramadan", "religious", "hijri", (9, 1), offer="soft", approximate=True, name_ar="رمضان",
             name_en="Ramadan"),
    Occasion("valentines", "social", "fixed", (2, 14), business_types=("cafe", "restaurant", "online_store", "other"),
             name_ar="عيد الحب", name_en="Valentine's Day"),
    Occasion("womensDay", "social", "fixed", (3, 8), name_ar="يوم المرأة العالمي", name_en="International Women's Day"),
    Occasion("eidFitr", "religious", "hijri", (10, 1), offer="soft", approximate=True, name_ar="عيد الفطر",
             name_en="Eid al-Fitr"),
    Occasion("mothersDay", "social", "fixed", (3, 21), name_ar="عيد الأم", name_en="Mother's Day"),
    Occasion("shamNessim", "national", "easter", (1,), offer="soft", name_ar="شم النسيم", name_en="Sham Ennessim"),
    Occasion("eidAdha", "religious", "hijri", (12, 10), offer="soft", approximate=True, name_ar="عيد الأضحى",
             name_en="Eid al-Adha"),
    Occasion("hijriNewYear", "religious", "hijri", (1, 1), offer="none", approximate=True,
             name_ar="رأس السنة الهجرية", name_en="Hijri New Year"),
    Occasion("july23", "national", "fixed", (7, 23), offer="none", name_ar="ذكرى ثورة 23 يوليو",
             name_en="July 23 Revolution Day"),
    Occasion("mawlid", "religious", "hijri", (3, 12), offer="none", approximate=True, name_ar="المولد النبوي",
             name_en="Mawlid al-Nabi"),
    Occasion("backToSchool", "commercial", "nth_weekday", (9, 5, 3), approximate=True,
             business_types=("cafe", "online_store", "services", "other"), name_ar="رجوع المدارس",
             name_en="Back to school"),  # 3rd Saturday of September: the ministry announces the exact day
    Occasion("pharmacistDay", "business", "fixed", (9, 25), business_types=("pharmacy",), offer="none",
             name_ar="يوم الصيدلي العالمي", name_en="World Pharmacists Day"),
    Occasion("coffeeDay", "business", "fixed", (10, 1), business_types=("cafe",), name_ar="يوم القهوة العالمي",
             name_en="International Coffee Day"),
    Occasion("teachersDay", "social", "fixed", (10, 5), name_ar="يوم المعلم", name_en="Teachers' Day"),
    Occasion("oct6", "national", "fixed", (10, 6), offer="none", name_ar="نصر أكتوبر", name_en="October Victory Day"),
    Occasion("foodDay", "business", "fixed", (10, 16), business_types=("restaurant",), name_ar="يوم الأغذية العالمي",
             name_en="World Food Day"),
    Occasion("whiteFriday", "commercial", "nth_weekday", (11, 4, -1), name_ar="الجمعة البيضاء",
             name_en="White Friday"),  # last Friday of November
]  # fmt: skip
BY_KEY = {o.key: o for o in CATALOG}


# ---------- date rules ----------


def orthodox_easter(year: int) -> date:
    """Orthodox Easter Sunday in the Gregorian calendar (Meeus' Julian algorithm + the 13-day shift, 1900-2099)."""
    a, b, c = year % 4, year % 7, year % 19
    d = (19 * c + 15) % 30
    e = (2 * a + 4 * b - d + 34) % 7
    month, day = divmod(d + e + 114, 31)
    return date(year, month, day + 1) + timedelta(days=13)


def nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """weekday: Monday 0 .. Sunday 6. n = 1.. for the nth, -1 for the last one."""
    days = [d for d in range(1, calendar.monthrange(year, month)[1] + 1) if date(year, month, d).weekday() == weekday]
    return date(year, month, days[n - 1] if n > 0 else days[n])


def hijri_in_year(year: int, h_month: int, h_day: int) -> list[date]:
    """Every Gregorian date in `year` that is the given Hijri month/day (zero, one or two of them)."""
    out = []
    approx = int((year - 622) * 33 / 32)  # Hijri years run ~33 to every 32 Gregorian years
    for hy in range(approx - 1, approx + 3):
        try:
            g = Hijri(hy, h_month, h_day).to_gregorian()
        except (ValueError, OverflowError):
            continue  # outside hijridate's range
        if g.year == year:
            out.append(date(g.year, g.month, g.day))
    return sorted(out)


def computed(occasion: Occasion, year: int) -> list[date]:
    if occasion.rule == "fixed":
        return [date(year, *occasion.args)]
    if occasion.rule == "hijri":
        return hijri_in_year(year, *occasion.args)
    if occasion.rule == "easter":
        return [orthodox_easter(year) + timedelta(days=occasion.args[0])]
    if occasion.rule == "nth_weekday":
        return [nth_weekday(year, *occasion.args)]
    raise ValueError(occasion.rule)


@dataclass(frozen=True)
class Dated:
    occasion: Occasion
    date: date
    year: int  # the occurrence's key year (the Gregorian year of its date)
    approximate: bool


def dates_for(db: Session | None, years: list[int]) -> list[Dated]:
    """All occurrences in the given Gregorian years, with confirmed dates from occasion_overrides applied."""
    overrides: dict[tuple[str, int], date] = {}
    if db is not None:
        from app.models import OccasionOverride

        rows = db.scalars(select(OccasionOverride).where(OccasionOverride.year.in_(years))).all()
        overrides = {(r.occasion_key, r.year): r.on_date for r in rows}
    out: list[Dated] = []
    for year in years:
        for o in CATALOG:
            found = computed(o, year)
            fixed = overrides.get((o.key, year))
            if fixed is not None:  # a confirmed date replaces the computed one for that year
                out.append(Dated(o, fixed, year, False))
                continue
            for i, d in enumerate(found):
                # A second occurrence in the same Gregorian year (Hijri dates) gets its own campaign year key.
                out.append(Dated(o, d, year if i == 0 else year * 10 + 1, o.approximate))
    return sorted(out, key=lambda x: x.date)


def relevant(occasion: Occasion, business_type: str | None) -> bool:
    return (business_type or "other") in occasion.business_types


def offer_level(occasion: Occasion, business_type: str | None) -> str:
    """none | soft | normal. Pharmacies and health businesses never get aggressive promotions."""
    level = occasion.offer
    if (business_type or "") == "pharmacy":
        level = {"normal": "soft", "soft": "none"}.get(level, "none")
    return level
