"""Which column is which (date, product, quantity, price, revenue, ...), from Arabic and English headers,
checked against the values. The model is asked only when this is unsure, and only sees column profiles
(names and computed numbers), never cell values."""

from dataclasses import dataclass, field

from app.analyst.parse import Sheet
from app.analyst.values import clean_text, normalize_header, to_date, to_number

ROLES = ("order_id", "date", "quantity", "price", "revenue", "product", "customer", "category")

# Checked in this order; the first role whose words appear in the header wins.
SYNONYMS: dict[str, list[str]] = {
    "order_id": ["رقم الطلب", "رقم الفاتوره", "رقم الاوردر", "الفاتوره", "فاتوره", "order id", "order no",
                 "order number", "invoice", "receipt", "order #"],
    "date": ["التاريخ", "تاريخ", "اليوم", "date", "day", "created", "time", "وقت"],
    "quantity": ["الكميه", "كميه", "العدد", "عدد", "qty", "quantity", "units", "pcs", "count"],
    "price": ["سعر الوحده", "سعر القطعه", "السعر", "سعر", "unit price", "price"],
    "revenue": ["الاجمالي", "اجمالي", "المبلغ", "القيمه", "الايراد", "ايراد", "المبيعات", "مبيعات", "الصافي", "total",
                "amount", "revenue", "sales", "net", "subtotal"],
    "product": ["اسم المنتج", "المنتج", "منتج", "الصنف", "صنف", "الاصناف", "المشروب", "الوجبه", "البند", "item",
                "product", "menu item", "sku", "description", "الخدمه"],
    "customer": ["اسم العميل", "العميل", "عميل", "customer", "client"],
    "category": ["الفئه", "فئه", "القسم", "التصنيف", "النوع", "category", "type", "group"],
}  # fmt: skip
NUMERIC_ROLES = {"quantity", "price", "revenue"}
TOTAL_WORDS = {"الاجمالي", "اجمالي", "المجموع", "مجموع", "الاجمالي الكلي", "total", "grand total", "sum"}


@dataclass
class ColumnProfile:
    index: int
    name: str
    filled: int
    numeric_ratio: float
    date_ratio: float
    distinct: int
    min: float | None = None
    max: float | None = None
    mean: float | None = None

    def for_model(self) -> dict:
        """Computed numbers only, never the cell values."""
        return {
            "index": self.index, "name": self.name, "filled": self.filled,
            "numeric_share": round(self.numeric_ratio, 2), "date_share": round(self.date_ratio, 2),
            "distinct_values": self.distinct, "min": self.min, "max": self.max, "mean": self.mean,
        }  # fmt: skip


@dataclass
class Detection:
    roles: dict[str, int] = field(default_factory=dict)
    unsure: bool = False
    profiles: list[ColumnProfile] = field(default_factory=list)

    @property
    def is_sales(self) -> bool:
        r = self.roles
        return "product" in r and ("revenue" in r or ("quantity" in r and "price" in r))


def profile(sheet: Sheet) -> list[ColumnProfile]:
    out = []
    for i, name in enumerate(sheet.headers):
        vals = [r[i] for r in sheet.rows if clean_text(r[i])]
        nums = [n for n in (to_number(v) for v in vals) if n is not None]
        dates = sum(1 for v in vals if to_date(v) is not None and to_number(v) is None or _is_dt(v))
        n = len(vals) or 1
        p = ColumnProfile(i, name, len(vals), len(nums) / n, dates / n, len({clean_text(v) for v in vals}))
        if nums:
            p.min, p.max, p.mean = round(min(nums), 2), round(max(nums), 2), round(sum(nums) / len(nums), 2)
        out.append(p)
    return out


def _is_dt(v) -> bool:
    from datetime import date

    return isinstance(v, date)


def _match(header: str) -> str | None:
    h = normalize_header(header)
    if not h:
        return None
    for role in ROLES:
        for word in SYNONYMS[role]:
            w = normalize_header(word)
            if h == w or f" {w} " in f" {h} ":
                return role
    return None


def detect(sheet: Sheet) -> Detection:
    profiles = profile(sheet)
    roles: dict[str, int] = {}
    unknown = 0
    for p in profiles:
        role = _match(p.name)
        if role is None:
            unknown += 1
            continue
        if role in roles:
            continue
        if role in NUMERIC_ROLES and p.numeric_ratio < 0.6:
            continue
        if role == "date" and p.date_ratio < 0.6:
            continue
        roles[role] = p.index
    # A column full of dates is the date even with an odd header.
    if "date" not in roles:
        best = max(profiles, key=lambda p: p.date_ratio, default=None)
        if best and best.date_ratio >= 0.8 and best.index not in roles.values():
            roles["date"] = best.index
    det = Detection(roles=roles, profiles=profiles)
    # Unsure: it does not look like sales yet, and some headers meant nothing to us.
    det.unsure = not det.is_sales and unknown > 0
    return det


def apply_model_map(det: Detection, mapping: dict[str, int | None]) -> Detection:
    """Take the model's suggestions only where the values agree with them."""
    by_index = {p.index: p for p in det.profiles}
    for role, idx in mapping.items():
        if role not in ROLES or idx is None or idx not in by_index or role in det.roles:
            continue
        if idx in det.roles.values():
            continue
        p = by_index[idx]
        if role in NUMERIC_ROLES and p.numeric_ratio < 0.6:
            continue
        if role == "date" and p.date_ratio < 0.6:
            continue
        det.roles[role] = idx
    det.unsure = False
    return det


def is_total_row(text: str) -> bool:
    return normalize_header(text) in {normalize_header(w) for w in TOTAL_WORDS}
