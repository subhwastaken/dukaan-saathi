"""
Catalog management endpoints for Kirana SKUs and Indic aliases.
"""
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel

from backend.db.session import get_db
from backend.db.models import CatalogItem

router = APIRouter(prefix="/api/catalog", tags=["Catalog"])

class CatalogItemCreate(BaseModel):
    sku_code: str
    name: str
    category: str = "General"
    unit: str
    unit_price: float
    stock_qty: float = 100.0
    aliases: List[str] = []

@router.get("")
async def list_catalog(category: Optional[str] = None, session: AsyncSession = Depends(get_db)):
    stmt = select(CatalogItem)
    if category:
        stmt = stmt.where(CatalogItem.category == category)
    res = await session.execute(stmt)
    items = res.scalars().all()
    return [
        {
            "id": i.id,
            "sku_code": i.sku_code,
            "name": i.name,
            "category": i.category,
            "unit": i.unit,
            "unit_price": float(i.unit_price),
            "stock_qty": float(i.stock_qty),
            "aliases": i.aliases_json
        }
        for i in items
    ]
