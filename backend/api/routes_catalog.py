"""
Catalog management endpoints for Kirana SKUs and Indic aliases.
"""
from decimal import Decimal
import re
import uuid
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from pydantic import BaseModel

from backend.db.session import get_db
from backend.db.models import CatalogItem
from backend.api.routes_orders import require_merchant_auth

router = APIRouter(prefix="/api/catalog", tags=["Catalog"])


class CatalogItemCreate(BaseModel):
    name: str
    category: str = "General"
    unit: str = "packet"
    unit_price: float
    stock_qty: float = 10.0
    sku_code: Optional[str] = None
    aliases: List[str] = []


class CatalogItemUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    unit_price: Optional[float] = None
    stock_qty: Optional[float] = None
    aliases: Optional[List[str]] = None


def _serialize_item(i: CatalogItem) -> dict:
    return {
        "id": i.id,
        "sku_code": i.sku_code,
        "name": i.name,
        "category": i.category,
        "unit": i.unit,
        "unit_price": float(i.unit_price),
        "stock_qty": float(i.stock_qty),
        "aliases": i.aliases_json or [],
    }


def _auto_aliases(name: str) -> List[str]:
    words = [w.lower() for w in re.findall(r"[^\s,/()]+", name.strip()) if w]
    return list(dict.fromkeys(words))


@router.get("")
async def list_catalog(category: Optional[str] = None, session: AsyncSession = Depends(get_db)):
    stmt = select(CatalogItem).order_by(CatalogItem.id)
    if category:
        stmt = stmt.where(CatalogItem.category == category)
    res = await session.execute(stmt)
    return [_serialize_item(i) for i in res.scalars().all()]


@router.post("", dependencies=[Depends(require_merchant_auth)])
async def create_catalog_item(req: CatalogItemCreate, session: AsyncSession = Depends(get_db)):
    clean_name = req.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Item name is required")

    sku = (req.sku_code or "").strip() or f"SKU-{uuid.uuid4().hex[:6].upper()}"
    aliases = [a.strip().lower() for a in req.aliases if a and a.strip()] or _auto_aliases(clean_name)

    item = CatalogItem(
        sku_code=sku,
        name=clean_name,
        category=(req.category or "General").strip() or "General",
        unit=(req.unit or "packet").strip() or "packet",
        unit_price=Decimal(str(req.unit_price)),
        stock_qty=Decimal(str(req.stock_qty)),
        aliases_json=aliases,
    )
    session.add(item)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail=f"SKU '{sku}' already exists")
    await session.refresh(item)
    return _serialize_item(item)


@router.patch("/{item_id}", dependencies=[Depends(require_merchant_auth)])
async def update_catalog_item(
    item_id: int,
    req: CatalogItemUpdate,
    session: AsyncSession = Depends(get_db),
):
    item = (await session.execute(select(CatalogItem).where(CatalogItem.id == item_id))).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Catalog item not found")

    if req.name is not None:
        clean_name = req.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Item name cannot be empty")
        item.name = clean_name
    if req.category is not None:
        item.category = req.category.strip() or item.category
    if req.unit is not None:
        item.unit = req.unit.strip() or item.unit
    if req.unit_price is not None:
        item.unit_price = Decimal(str(req.unit_price))
    if req.stock_qty is not None:
        item.stock_qty = Decimal(str(req.stock_qty))
    if req.aliases is not None:
        item.aliases_json = [a.strip().lower() for a in req.aliases if a and a.strip()]

    await session.commit()
    await session.refresh(item)
    return _serialize_item(item)


@router.delete("/{item_id}", dependencies=[Depends(require_merchant_auth)])
async def delete_catalog_item(item_id: int, session: AsyncSession = Depends(get_db)):
    item = (await session.execute(select(CatalogItem).where(CatalogItem.id == item_id))).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Catalog item not found")

    await session.delete(item)
    await session.commit()
    return {"deleted": item_id}
