"""Product library: real products and their real photos, with background removal."""

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, editor
from app.db.session import get_db
from app.schemas import CamelModel
from app.services import product_ads, products
from app.services.product_ads import ProductAdIn
from app.services.products import ProductIn, RecutIn, RefineIn

router = APIRouter(prefix="/products", tags=["products"], dependencies=[Depends(csrf_guard)])


def _lang(request: Request) -> str:
    return "en" if request.headers.get("accept-language", "").lower().startswith("en") else "ar"


class PhotoPatch(CamelModel):
    angle: str | None = Field(default=None, max_length=12)
    use_original: bool | None = None


@router.get("")
def list_products(request: Request, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return products.list_products(db, ctx.wid, _lang(request))


@router.post("", status_code=201)
def create(body: ProductIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.create(db, ctx, body)


@router.get("/{pid}")
def get(pid: str, request: Request, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    return products.product_out(db, products.product_row(db, ctx.wid, pid), _lang(request))


@router.put("/{pid}")
def update(pid: str, body: ProductIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.update(db, ctx, pid, body)


@router.delete("/{pid}")
def delete(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    products.delete(db, ctx, pid)
    return {"ok": True}


@router.post("/{pid}/restore")
def restore(pid: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.restore(db, ctx, pid)


@router.post("/{pid}/photos", status_code=201)
async def add_photo(pid: str, request: Request, file: UploadFile = File(...), angle: str = Form("other"),
                    ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):  # fmt: skip
    return await products.add_photo(db, ctx, pid, file, angle, _lang(request))


@router.patch("/photos/{photo_id}")
def update_photo(photo_id: str, body: PhotoPatch, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.update_photo(db, ctx, photo_id, body.angle, body.use_original)


@router.delete("/photos/{photo_id}")
def delete_photo(photo_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    products.delete_photo(db, ctx, photo_id)
    return {"ok": True}


@router.post("/photos/{photo_id}/restore")
def restore_photo(photo_id: str, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.restore_photo(db, ctx, photo_id)


@router.post("/photos/{photo_id}/cutout")
def recut(photo_id: str, body: RecutIn | None = None, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.recut(db, ctx, photo_id, body.box if body else None)


@router.post("/photos/{photo_id}/refine")
def refine(photo_id: str, body: RefineIn, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    return products.refine(db, ctx, photo_id, body)


@router.post("/{pid}/ads")
def make_ads(pid: str, body: ProductAdIn, request: Request, ctx: Ctx = Depends(editor), db: Session = Depends(get_db)):
    """4 ad variants with the real product photo in the owner's style (0 credits, 1 if a plate was generated)."""
    return product_ads.generate(db, ctx, pid, body, _lang(request))
