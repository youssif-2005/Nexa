"""What a standard reel video shows: short words written from the idea, and the product's own clean pictures.

Pictures, best first: scenes already made for this product in MINTA (without words on them), then its cutouts, and
the original photo only when there is no cutout, because an original can hold other things (a screenshot, a hand).
"""

import json
import re
import zlib

import numpy as np
from PIL import Image
from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.core.brand_config import STYLE_PALETTES
from app.core.errors import AppError
from app.db.scoped import get_scoped, scoped
from app.images import blend, kinds
from app.images.product_ad import _drop_islands
from app.models import File, GeneratedImageRow, Product, ReelVideo
from app.services import images, products
from app.services.brand import get_business
from app.services.files import storage_path
from app.videos.motion import ENDING_UNITS, OPENING_UNITS, UNIT, Line, Media, MotionJob, Plan, clean

MAX_SCENES, MAX_CUTOUTS = 3, 2
SIDE = 1600
MIDDLE = (0.12, 0.3, 0.76, 0.6)  # where a product usually is, when it cannot be found
WORDS = {  # what the ending says when nothing better is known
    "egyptian": {"cta": "ابعتلنا رسالة", "hint": "اكتب في التعليقات"},
    "msa": {"cta": "تواصل معنا", "hint": "اكتب في التعليقات"},
    "english": {"cta": "Message us", "hint": "Comment"},
}


def build(db: Session, row: ReelVideo, brand: dict) -> MotionJob:
    product = products.product_row(db, row.workspace_id, row.product_id) if row.product_id else None
    business = get_business(db, row.workspace_id) or {}
    kind = kinds.infer(business.get("type"), product.category, product.name).name if product else None
    media = _media(db, row.workspace_id, product) if product else ()
    return MotionJob(
        seconds=row.seconds,
        plan=_plan(db, row, brand, business, product, hot_ok=kind == "food"),
        media=media,
        colors={k: (brand.get("colors") or {}).get(k) or v for k, v in STYLE_PALETTES["minimal"].items()},
        brand_name=clean(brand.get("brand_name") or business.get("name") or ""),
        logo=images._logo(db, row.workspace_id, brand),
        font=(brand.get("fonts") or {}).get("heading"),
        seed=zlib.crc32(row.id.encode()),  # each new try gets another opening and another order of backgrounds
    )


# ---------- pictures ----------


def _open(db: Session, wid: str, file_id: str, mode: str) -> np.ndarray | None:
    f = get_scoped(db, File, wid, file_id)
    path = storage_path(f.storage_key)
    if not path.exists():
        return None
    if mode == "RGB":
        return products.load_rgb(path, SIDE)
    with Image.open(path) as im:
        im = im.convert("RGBA")
        im.thumbnail((SIDE, SIDE))
        return np.asarray(im).copy()


def _media(db: Session, wid: str, product: Product) -> tuple[Media, ...]:
    cutouts, originals = [], []
    for photo in products._photos(db, wid, product.id):
        if photo.cutout_status == "ready" and photo.cutout_file_id and not photo.use_original:
            rgba = _open(db, wid, photo.cutout_file_id, "RGBA")
            if rgba is None or (rgba[..., 3] > 128).mean() < 0.01:
                continue
            rgba = _drop_islands(rgba)
            ys, xs = np.nonzero(rgba[..., 3] > 12)
            h, w = rgba.shape[:2]
            box = (xs.min() / w, ys.min() / h, (xs.max() - xs.min() + 1) / w, (ys.max() - ys.min() + 1) / h)
            cutouts.append(Media(rgba, tuple(float(v) for v in box), photo.angle == "top"))
        elif len(originals) < MAX_CUTOUTS:
            rgb = _open(db, wid, photo.original_file_id, "RGB")
            if rgb is not None:
                originals.append(Media(rgb, MIDDLE))
    scenes = _scenes(db, wid, product.id, cutouts[0].image if cutouts else None)
    cutouts = cutouts[:MAX_CUTOUTS]
    return (*scenes, *(cutouts or ([] if scenes else originals)))


def _scenes(db: Session, wid: str, product_id: str, cutout: np.ndarray | None) -> list[Media]:
    """Pictures the owner already made for this product, as they were before the words and the logo."""
    rows = db.scalars(
        scoped(GeneratedImageRow, wid)
        .where(GeneratedImageRow.source == "ai_product")
        .order_by(GeneratedImageRow.created_at.desc())
        .limit(60)
    ).all()
    found = []
    for r in rows:
        req = r.request or {}
        quality = req.get("quality") or {}
        # "real": the model drew another product and the real one was put over it later, so this picture is wrong.
        if (
            req.get("productId") != product_id
            or req.get("style") != "ai_scene"
            or quality.get("productSource") == "real"
        ):
            continue
        if r.base_file_id == r.final_file_id or "product_changed" in (quality.get("flags") or []):
            continue
        rgb = _open(db, wid, r.base_file_id, "RGB")
        if rgb is None:
            continue
        found.append(Media(rgb, _find(cutout, rgb)))
        if len(found) == MAX_SCENES:
            break
    return found


def _find(cutout: np.ndarray | None, rgb: np.ndarray) -> tuple[float, float, float, float]:
    if cutout is None:
        return MIDDLE
    h, w = rgb.shape[:2]
    guess = (int(w * 0.12), int(h * 0.4), int(w * 0.76), int(h * 0.5))
    try:
        loc = blend.locate(cutout, Image.fromarray(rgb), guess)
    except Exception:  # a picture nothing can be found in still works with the usual place
        return MIDDLE
    x, y, bw, bh = loc.box
    # Found by color: only the product's strongest color was seen, so the plate or the edges around it are added.
    more = 0.0 if loc.method == "features" else 0.18
    x0, x1 = max(0.0, (x - bw * more) / w), min(1.0, (x + bw * (1 + more)) / w)
    y0, y1 = max(0.0, (y - bh * more) / h), min(1.0, (y + bh * (1 + more)) / h)
    box = (x0, y0, x1 - x0, y1 - y0)
    return box if 0.25 <= box[2] <= 0.98 and 0.15 <= box[3] <= 0.95 else MIDDLE


# ---------- words ----------


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+", clean(text)))


# Quality claims a model likes to add by itself. Each is shown only when the owner's own words have it too.
CLAIMS = ("طاز", "طازج", "بيتي", "طبيعي", "عضوي", "اصلي", "افضل", "احسن", "ارخص", "مضمون", "ضمان", "مجان", "خصم", "عرض",
          "fresh", "homemade", "natural", "organic", "original", "authentic", "best", "cheapest", "guarantee", "free",
          "discount", "offer")  # fmt: skip


def _plain(text: str) -> str:
    return re.sub("[أإآ]", "ا", text).lower()


def _claims(text: str) -> set[str]:
    return {c for c in CLAIMS if re.search(rf"(?<!\w)(?:و|ب)?(?:ال)?{c}", _plain(text))}


def _plan(db: Session, row: ReelVideo, brand: dict, business: dict, product: Product | None, hot_ok: bool) -> Plan:
    script = {"caption": "", "cta": "", "language": "egyptian", **row.script}
    default = WORDS.get(script["language"], WORDS["egyptian"])
    room = max(0, round(row.seconds / UNIT) - OPENING_UNITS - ENDING_UNITS)
    facts = {}
    if product:
        facts = {k: v for k, v in (("description", product.description), ("price_egp", product.price)) if v}
    title = clean(script["title"]) or clean(brand.get("brand_name") or "")
    try:
        out = run_text(
            db, task="reel_video_texts", workspace_id=row.workspace_id, user_id=row.created_by,
            inputs={"script": script, "seconds": row.seconds, "points": {0: 1, 4: 3}.get(room, 5),
                    "product": product.name if product else None,
                    "product_facts": json.dumps(facts, ensure_ascii=False) if facts else "",
                    "brand": brand or None, "business": business, "language": script["language"]},
        ).data  # fmt: skip
    except AppError as e:
        if e.code not in ("ai_unavailable", "ai_refused"):
            raise
        points = (Line(clean(product.name)),) if product else ()
        return Plan(Line(title), points, Line(clean(script["cta"]) or default["cta"]))

    # A number nobody wrote (a price, a discount, a time) never reaches the screen.
    source = json.dumps([row.script, facts, business, product.name if product else ""], ensure_ascii=False)
    known, said = _numbers(source), _claims(source)

    def line(x) -> Line | None:
        text = clean(x.text)
        return Line(text, clean(x.strong)) if text and _numbers(text) <= known and _claims(text) <= said else None

    word = clean(out.comment_word)
    asked = clean(f"{script['caption']} {script['title']} {script['cta']}")
    word = word if word and " " not in word and word in asked else ""
    cta = line(out.cta) or Line(default["cta"])
    if word and word in cta.text:  # the comment box already says it
        cta = Line("")
    return Plan(
        hook=line(out.hook) or Line(title),
        points=tuple(p for p in map(line, out.points) if p),
        cta=cta,
        comment_word=word,
        comment_hint=default["hint"],
        mood=out.music,
        steam=bool(out.steam and hot_ok),
    )
