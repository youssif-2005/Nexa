"""All numbers are computed here, in code. The model later only writes sentences about them."""

from collections import Counter, defaultdict
from datetime import date

from app.analyst.detect import Detection, is_total_row
from app.analyst.parse import Document, Sheet
from app.analyst.values import clean_text, to_date, to_number

WEEKDAY_SUN0 = lambda d: (d.weekday() + 1) % 7  # noqa: E731  Python Monday=0 -> frontend Sunday=0

STEADY = 0.01  # a month within 1% of the one before is steady


def sales(sheet: Sheet, det: Detection) -> tuple[dict, dict]:
    """(FileAnalysis fields for the screen, the facts the model may see)."""
    r = det.roles
    rows = []
    skipped = 0
    for row in sheet.rows:
        product = clean_text(row[r["product"]])
        qty = to_number(row[r["quantity"]]) if "quantity" in r else None
        price = to_number(row[r["price"]]) if "price" in r else None
        revenue = to_number(row[r["revenue"]]) if "revenue" in r else None
        if revenue is None and qty is not None and price is not None:
            revenue = qty * price
        if not product or is_total_row(product) or revenue is None or revenue < 0:
            skipped += 1
            continue
        d = to_date(row[r["date"]]) if "date" in r else None
        order = clean_text(row[r["order_id"]]) if "order_id" in r else None
        rows.append((product, qty if qty is not None and qty >= 0 else 1.0, revenue, d, order))
    if not rows:
        return {}, {}

    total = sum(x[2] for x in rows)
    orders = len({x[4] for x in rows if x[4]}) if "order_id" in r else len(rows)
    orders = orders or len(rows)
    by_p: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for p, q, rev, _, _ in rows:
        by_p[p][0] += q
        by_p[p][1] += rev
    ranked = sorted(by_p.items(), key=lambda kv: kv[1][1], reverse=True)

    dated = [x for x in rows if x[3] is not None]
    by_month: dict[str, float] = defaultdict(float)
    by_day: Counter = Counter()
    day_orders: dict[int, set] = defaultdict(set)
    for _p, q, rev, d, order in dated:
        by_month[f"{d.year:04d}-{d.month:02d}"] += rev
        if order:
            day_orders[WEEKDAY_SUN0(d)].add(order)
        else:
            by_day[WEEKDAY_SUN0(d)] += q  # no order numbers: units sold, not how many rows the sheet has
    for day, ids in day_orders.items():
        by_day[day] += len(ids)
    months = sorted(by_month.items())[-6:]
    growth = 0.0
    if len(months) >= 2 and months[-2][1] > 0:
        growth = (months[-1][1] - months[-2][1]) / months[-2][1]
    last_month = months[-1][0] if months else ""
    period = None
    if dated:
        period = {"from": min(x[3] for x in dated).isoformat(), "to": max(x[3] for x in dated).isoformat()}

    by_product = [
        {"product": p, "units": round(v[0], 2), "revenue": round(v[1], 2), "month": last_month} for p, v in ranked[:20]
    ]
    top, low = ranked[0], ranked[-1]
    weekdays = [{"day": d, "orders": round(by_day.get(d, 0))} for d in range(7)] if by_day else []
    best_day = max(weekdays, key=lambda w: w["orders"])["day"] if weekdays else None

    insights = [{"kind": "top_product", "tone": "positive", "params": {"product": top[0], "share": share(top, total)}}]
    if len(months) >= 2 and abs(growth) >= STEADY:  # "down 0%" is not worth the owner's attention
        if growth >= 0:
            insights.append({"kind": "growth", "tone": "positive", "params": {"growth": round(growth, 4)}})
        else:
            insights.append({"kind": "decline", "tone": "attention", "params": {"growth": round(-growth, 4)}})
    if best_day is not None:
        insights.append({"kind": "best_day", "tone": "positive", "params": {"day": best_day}})
    if len(ranked) > 1:
        insights.append(
            {"kind": "low_product", "tone": "attention", "params": {"product": low[0], "share": share(low, total)}}
        )

    screen = {
        "kind": "sales",
        "rows": len(rows),
        "skippedRows": skipped,
        "period": period,
        "metrics": {
            "revenue": round(total, 2), "orders": orders, "avgOrder": round(total / orders) if orders else 0,
            "topProduct": top[0], "growth": round(growth, 4),
        },
        "byProduct": by_product,
        "byMonth": [{"month": m, "revenue": round(v, 2)} for m, v in months],
        "byWeekday": weekdays,
        "insights": insights,
    }  # fmt: skip
    facts = {
        "kind": "sales", "currency": "EGP", "rows_used": len(rows), "rows_skipped": skipped, "period": period,
        "revenue_total": round(total, 2), "orders": orders, "avg_order": screen["metrics"]["avgOrder"],
        "products_count": len(ranked),
        "top_products": [{"name": p, "revenue": round(v[1], 2), "share": share((p, v), total)} for p, v in ranked[:5]],
        "lowest_product": {"name": low[0], "revenue": round(low[1][1], 2), "share": share(low, total)},
        "revenue_by_month": [{"month": m, "revenue": round(v, 2)} for m, v in months],
        "growth_last_month": round(growth, 4) if len(months) >= 2 else None,
        "busiest_weekday_sun0": best_day,
    }  # fmt: skip
    return screen, facts


def share(item, total: float) -> float:
    return round(item[1][1] / total, 4) if total else 0.0


def table(sheet: Sheet, det: Detection) -> tuple[dict, dict]:
    """Generic stats for any other sheet: per column type, filled/missing, numbers or most common values."""
    cols = []
    for p in det.profiles:
        vals = [row[p.index] for row in sheet.rows]
        filled = [v for v in vals if clean_text(v)]
        col: dict = {"name": p.name, "filled": len(filled), "missing": len(vals) - len(filled)}
        if p.numeric_ratio >= 0.8 and p.date_ratio < 0.5:
            nums = [n for n in (to_number(v) for v in filled) if n is not None]
            col.update(type="number", sum=round(sum(nums), 2), mean=p.mean, min=p.min, max=p.max)
        elif p.date_ratio >= 0.8:
            ds = sorted(d for d in (to_date(v) for v in filled) if isinstance(d, date))
            col.update(type="date", **({"from": ds[0].isoformat(), "to": ds[-1].isoformat()} if ds else {}))
        else:
            top = Counter(clean_text(v) for v in filled).most_common(5)
            col.update(type="text", distinct=p.distinct, top=[{"value": v[:80], "count": c} for v, c in top])
        cols.append(col)
    screen = {"kind": "table", "rows": len(sheet.rows), "sheet": sheet.name, "table": {"columns": cols}, "insights": []}
    facts = {"kind": "table", "rows": len(sheet.rows), "columns": cols}
    return screen, facts


def document(doc: Document) -> tuple[dict, dict]:
    words = sum(len(p.split()) for p in doc.paragraphs)
    screen = {
        "kind": "document",
        "rows": len(doc.paragraphs),
        "document": {"pages": max(1, round(words / 300)), "responses": len(doc.paragraphs)},
        "insights": [],
    }
    facts = {"kind": "document", "paragraphs": len(doc.paragraphs), "words": words, "tables": doc.tables,
             "headings": doc.headings[:20]}  # fmt: skip
    return screen, facts
