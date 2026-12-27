"""Builds the bundled sample sales sheet (fictional cafe "بن وحكاية"). Run: uv run python scripts/build_sample_sales.py

Deliberately messy, like real owner sheets: a title row, Arabic headers, a few dates typed as text,
Arabic digits, prices written with "ج.م", missing cells, blank rows, formula cells and a totals row.
All data is made up (seeded random)."""

import random
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook

OUT = Path(__file__).resolve().parent.parent / "app" / "assets" / "samples" / "ben-w-hekaya-sales.xlsx"
PRODUCTS = [  # name, price, weight
    ("سبانش لاتيه", 75, 9), ("قهوة تركي", 35, 8), ("كابتشينو", 60, 7), ("شاي بالنعناع", 25, 6),
    ("موكا مثلجة", 80, 5), ("كرواسون زبدة", 45, 5), ("تشيز كيك", 85, 3), ("ليمون نعناع", 40, 4),
    ("هوت شوكليت", 65, 3), ("بسبوسة", 30, 2),
]  # fmt: skip
PAY = ["كاش", "فيزا", "إنستاباي"]
AR = str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩")


def main() -> None:
    rnd = random.Random(42)  # noqa: S311  sample data, not security
    wb = Workbook()
    ws = wb.active
    ws.title = "المبيعات"
    ws.append(["مبيعات بن وحكاية: يونيو إلى نوفمبر 2026"])
    ws.append([])
    ws.append(["رقم الفاتورة", "التاريخ", "الصنف", "الكمية", "سعر الوحدة", "الإجمالي", "طريقة الدفع", "ملاحظات"])
    invoice = 1000
    day = date(2026, 6, 1)
    while day <= date(2026, 11, 30):
        growth = 1 + (day - date(2026, 6, 1)).days / 400
        busy = 1.6 if day.weekday() in (3, 4) else 1.0  # Thursday and Friday
        for _ in range(int(rnd.randint(9, 15) * growth * busy)):
            invoice += 1
            for _ in range(rnd.choice([1, 1, 1, 2])):
                name, price, _w = rnd.choices(PRODUCTS, weights=[p[2] for p in PRODUCTS])[0]
                qty = rnd.choice([1, 1, 1, 2, 2, 3])
                row = ws.max_row + 1
                d: object = day
                q: object = qty
                p: object = price
                total: object = qty * price
                r = rnd.random()
                if r < 0.03:
                    d = day.strftime("%d/%m/%Y")  # date typed as text
                elif r < 0.05:
                    q = str(qty).translate(AR)  # Arabic digits
                elif r < 0.07:
                    p = f"{price} ج.م"  # price written with currency
                elif r < 0.09:
                    total = f"=D{row}*E{row}"  # formula, never evaluated by MINTA
                elif r < 0.10:
                    total = None  # missing total (computed from quantity x price)
                elif r < 0.105:
                    q = None  # missing quantity
                ws.append([f"INV-{invoice}", d, name, q, p, total, rnd.choice(PAY), None])
        if rnd.random() < 0.03:
            ws.append([])  # stray blank row
        day += timedelta(days=1)
    ws.append([None, None, "الإجمالي", None, None, f"=SUM(F4:F{ws.max_row})", None, None])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {ws.max_row} rows)")


if __name__ == "__main__":
    main()
