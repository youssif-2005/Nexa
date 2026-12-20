"""Turning messy cell values into numbers and dates (Arabic digits, currency text, Excel serials, d/m/y)."""

import math
import re
from datetime import date, datetime, timedelta

ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫٬", "01234567890123456789.,")
CURRENCY = re.compile(r"(ج\.?\s?م\.?|جنيه(ات)?|جم|egp|le|l\.e\.?|£|\$|usd)", re.IGNORECASE)
NUMBER = re.compile(r"^-?\d+(\.\d+)?$")
THOUSANDS = re.compile(r"^-?\d{1,3}(,\d{3})+(\.\d+)?$")
EXCEL_EPOCH = datetime(1899, 12, 30)

AR_MONTHS = {
    "يناير": 1, "فبراير": 2, "مارس": 3, "ابريل": 4, "أبريل": 4, "إبريل": 4, "مايو": 5, "يونيو": 6, "يونيه": 6,
    "يوليو": 7, "يوليه": 7, "اغسطس": 8, "أغسطس": 8, "سبتمبر": 9, "اكتوبر": 10, "أكتوبر": 10, "نوفمبر": 11,
    "ديسمبر": 12,
}  # fmt: skip
EN_MONTHS = {m: i + 1 for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}  # fmt: skip


def clean_text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and math.isnan(v):
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def to_number(v) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, int | float):
        return None if isinstance(v, float) and (math.isnan(v) or math.isinf(v)) else float(v)
    if isinstance(v, datetime | date):
        return None
    s = clean_text(v).translate(ARABIC_DIGITS)
    if not s:
        return None
    neg = s.startswith("(") and s.endswith(")")
    s = CURRENCY.sub("", s.strip("()")).replace(" ", "").replace("\u200f", "").replace("\u200e", "")
    if "," in s and "." in s:
        s = s.replace(",", "")
    elif THOUSANDS.match(s):
        s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    if not NUMBER.match(s):
        return None
    n = float(s)
    return -n if neg else n


_DATE_PATTERNS = [
    (re.compile(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})"), ("y", "m", "d")),
    (re.compile(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})"), ("d", "m", "y")),
    (re.compile(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$"), ("d", "m", "yy")),
]


def to_date(v) -> date | None:
    """Excel dates and serials, ISO, day-first d/m/y (Egypt), Arabic digits and month names."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, int | float):
        if 20000 <= v <= 80000:  # Excel serial day (1954 to 2119)
            return (EXCEL_EPOCH + timedelta(days=float(v))).date()
        return None
    s = clean_text(v).translate(ARABIC_DIGITS)
    if not s:
        return None
    for rx, order in _DATE_PATTERNS:
        m = rx.match(s)
        if m:
            parts = dict(zip(order, (int(x) for x in m.groups()), strict=True))
            y = parts.get("y") or 2000 + parts["yy"]
            try:
                return date(y, parts["m"], parts["d"])
            except ValueError:
                # Maybe month-first (US style) when the day is over 12.
                try:
                    return date(y, parts["d"], parts["m"])
                except ValueError:
                    return None
    # "3 نوفمبر 2026", "Nov 3, 2026", "نوفمبر 2026"
    low = s.lower().replace(",", " ")
    month = next((n for name, n in AR_MONTHS.items() if name in s), None)
    if month is None:
        month = next((n for name, n in EN_MONTHS.items() if re.search(rf"\b{name}[a-z]*\b", low)), None)
    if month:
        nums = [int(x) for x in re.findall(r"\d+", low)]
        year = next((n for n in nums if 1990 <= n <= 2100), None)
        day = next((n for n in nums if 1 <= n <= 31 and n != year), 1)
        if year:
            try:
                return date(year, month, day)
            except ValueError:
                return None
    return None


def normalize_header(h: str) -> str:
    """Lowercase, no diacritics/tatweel, one alef/yeh/teh-marbuta form, punctuation to spaces."""
    s = clean_text(h).lower()
    s = re.sub(r"[\u064B-\u0652\u0640]", "", s)
    s = re.sub("[أإآ]", "ا", s).replace("ة", "ه").replace("ى", "ي")
    s = re.sub(r"[_\-/\\.:()\[\]#]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()
