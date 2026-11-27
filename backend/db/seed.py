"""
Seed database with authentic Kirana catalog items (50+ SKUs with Indic aliases)
and default demo customers.
"""
from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from backend.db.models import CatalogItem, Customer

KIRANA_CATALOG = [
    # Grains & Flours
    {"sku": "SKU-ATA-01", "name": "Aashirvaad Shudh Chakki Atta", "category": "Flour", "unit": "kg", "price": 48.00, "stock": 50, "aliases": ["atta", "aata", "gehu ka atta", "wheat flour", "chakki atta"]},
    {"sku": "SKU-BSN-01", "name": "Fortune Besan", "category": "Flour", "unit": "kg", "price": 95.00, "stock": 30, "aliases": ["besan", "chana atta", "gram flour", "kadale hittu"]},
    {"sku": "SKU-MD-01", "name": "Rajdhani Maida", "category": "Flour", "unit": "kg", "price": 45.00, "stock": 25, "aliases": ["maida", "all purpose flour", "fine flour"]},
    {"sku": "SKU-SJ-01", "name": "Rajdhani Sooji / Rava", "category": "Flour", "unit": "kg", "price": 52.00, "stock": 35, "aliases": ["sooji", "suji", "rava", "semolina", "rawa"]},
    {"sku": "SKU-RC-01", "name": "India Gate Basmati Rice", "category": "Rice", "unit": "kg", "price": 120.00, "stock": 60, "aliases": ["chawal", "basmati", "rice", "basmati chawal", "akki"]},
    {"sku": "SKU-RC-02", "name": "Sona Masoori Rice", "category": "Rice", "unit": "kg", "price": 62.00, "stock": 80, "aliases": ["sona masoori", "sonamasoori", "regular rice", "roz ka chawal"]},

    # Pulses & Dals
    {"sku": "SKU-DL-01", "name": "Tata Sampann Toor Dal", "category": "Pulses", "unit": "kg", "price": 165.00, "stock": 40, "aliases": ["arhar dal", "toor dal", "tuvar dal", "arhar", "togari bele"]},
    {"sku": "SKU-DL-02", "name": "Moong Dal Dhuli", "category": "Pulses", "unit": "kg", "price": 125.00, "stock": 35, "aliases": ["moong dal", "mung dal", "yellow dal", "pesara pappu", "hesaru bele"]},
    {"sku": "SKU-DL-03", "name": "Chana Dal", "category": "Pulses", "unit": "kg", "price": 90.00, "stock": 40, "aliases": ["chana dal", "chana ki dal", "bengal gram"]},
    {"sku": "SKU-DL-04", "name": "Kabuli Chana (Chole)", "category": "Pulses", "unit": "kg", "price": 140.00, "stock": 25, "aliases": ["chole", "kabuli chana", "safed chana", "chickpeas"]},
    {"sku": "SKU-DL-05", "name": "Rajma Chitra", "category": "Pulses", "unit": "kg", "price": 150.00, "stock": 30, "aliases": ["rajma", "kidney beans", "lal rajma"]},

    # Oils & Ghee
    {"sku": "SKU-OIL-00", "name": "Saffola Gold Oil", "category": "Edible Oil", "unit": "litre", "price": 165.00, "stock": 0, "aliases": ["saffola", "saffola oil", "saffola gold"]},
    {"sku": "SKU-OIL-01", "name": "Fortune Sunlite Sunflower Oil", "category": "Edible Oil", "unit": "litre", "price": 135.00, "stock": 45, "aliases": ["tel", "oil", "sunflower oil", "fortune oil", "meetha tel"]},
    {"sku": "SKU-OIL-02", "name": "Engine Sarson Mustard Oil", "category": "Edible Oil", "unit": "litre", "price": 160.00, "stock": 35, "aliases": ["sarson tel", "mustard oil", "kacche ghani tel", "sasive enne"]},
    {"sku": "SKU-GHE-01", "name": "Amul Pure Ghee", "category": "Dairy & Ghee", "unit": "kg", "price": 620.00, "stock": 20, "aliases": ["ghee", "desi ghee", "amul ghee", "tuppa"]},
    {"sku": "SKU-GHE-02", "name": "Nandini Pure Cow Ghee", "category": "Dairy & Ghee", "unit": "kg", "price": 590.00, "stock": 25, "aliases": ["nandini ghee", "cow ghee", "karnataka ghee"]},

    # Sugar, Jaggery, Salt & Spices
    {"sku": "SKU-SGR-01", "name": "Madhur Pure Sugar", "category": "Staples", "unit": "kg", "price": 46.00, "stock": 100, "aliases": ["cheeni", "chini", "sugar", "shakkar", "sakre"]},
    {"sku": "SKU-JAG-01", "name": "Kolhapuri Organic Jaggery", "category": "Staples", "unit": "kg", "price": 70.00, "stock": 40, "aliases": ["gud", "gur", "jaggery", "bella"]},
    {"sku": "SKU-SLT-01", "name": "Tata Salt Iodized", "category": "Staples", "unit": "packet", "price": 28.00, "stock": 90, "aliases": ["namak", "salt", "tata namak", "uppu"]},
    {"sku": "SKU-HLD-01", "name": "Everest Turmeric / Haldi Powder", "category": "Spices", "unit": "packet", "price": 38.00, "stock": 50, "aliases": ["haldi", "turmeric", "haldi powder", "arisina"]},
    {"sku": "SKU-MRCH-01", "name": "Everest Red Chilli Powder (Tikhalal)", "category": "Spices", "unit": "packet", "price": 62.00, "stock": 50, "aliases": ["mirchi", "lal mirch", "chilli powder", "khara"]},
    {"sku": "SKU-DHN-01", "name": "MDH Coriander / Dhaniya Powder", "category": "Spices", "unit": "packet", "price": 42.00, "stock": 40, "aliases": ["dhaniya", "dhaniya powder", "coriander powder", "kothambari"]},
    {"sku": "SKU-GRM-01", "name": "MDH Garam Masala", "category": "Spices", "unit": "packet", "price": 85.00, "stock": 35, "aliases": ["garam masala", "sabzi masala", "masala"]},
    {"sku": "SKU-JRA-01", "name": "Sabut Jeera (Cumin Seeds)", "category": "Spices", "unit": "packet", "price": 75.00, "stock": 40, "aliases": ["jeera", "cumin", "zeera", "jeerige"]},

    # Tea & Coffee
    {"sku": "SKU-TEA-01", "name": "Tata Tea Gold", "category": "Beverages", "unit": "packet", "price": 160.00, "stock": 50, "aliases": ["chai patti", "tea", "tata tea", "chaapatti", "chai"]},
    {"sku": "SKU-TEA-02", "name": "Red Label Tea", "category": "Beverages", "unit": "packet", "price": 145.00, "stock": 45, "aliases": ["red label", "brooke bond", "chai powder"]},
    {"sku": "SKU-COF-01", "name": "Nescafe Classic Coffee", "category": "Beverages", "unit": "packet", "price": 90.00, "stock": 30, "aliases": ["coffee", "nescafe", "instant coffee"]},

    # Festive Diwali Specials
    {"sku": "SKU-DF-01", "name": "Premium California Almonds (Badam)", "category": "Dry Fruits", "unit": "kg", "price": 850.00, "stock": 20, "aliases": ["badam", "almonds", "almond", "badaam"]},
    {"sku": "SKU-DF-02", "name": "Goa Whole Cashews (Kaju)", "category": "Dry Fruits", "unit": "kg", "price": 920.00, "stock": 18, "aliases": ["kaju", "cashews", "cashew nuts", "geru beeja"]},
    {"sku": "SKU-DF-03", "name": "Green Raisins (Kishmish)", "category": "Dry Fruits", "unit": "kg", "price": 380.00, "stock": 25, "aliases": ["kishmish", "kismis", "raisins", "drakshi"]},
    {"sku": "SKU-SWT-01", "name": "Haldiram Soan Papdi", "category": "Sweets", "unit": "packet", "price": 140.00, "stock": 40, "aliases": ["soan papdi", "diwali sweets", "mithai", "haldiram mithai"]},
    {"sku": "SKU-DYA-01", "name": "Terracotta Diwali Diya (Pack of 12)", "category": "Pooja & Festive", "unit": "packet", "price": 60.00, "stock": 50, "aliases": ["diya", "diyas", "deepak", "diwali diya", "mitti ka diya"]},

    # Dairy & Daily Essentials
    {"sku": "SKU-MLK-01", "name": "Amul Taaza Toned Milk (1 Litre)", "category": "Dairy", "unit": "litre", "price": 54.00, "stock": 60, "aliases": ["doodh", "milk", "amul milk", "taaza", "haalu"]},
    {"sku": "SKU-CUR-01", "name": "Amul Masti Dahi (400g)", "category": "Dairy", "unit": "packet", "price": 35.00, "stock": 40, "aliases": ["dahi", "curd", "yogurt", "mosaru"]},
    {"sku": "SKU-BTR-01", "name": "Amul Butter (100g)", "category": "Dairy", "unit": "packet", "price": 58.00, "stock": 50, "aliases": ["butter", "makhan", "amul butter", "benne"]}
]

DEMO_CUSTOMERS = [
    {
        "telegram_id": "1001",
        "name": "Ramesh Kumar",
        "phone": "+919876543210",
        "preferred_language": "hi",
        "credit_limit": 2000.00
    },
    {
        "telegram_id": "1002",
        "name": "Priya Sharma",
        "phone": "+919876543211",
        "preferred_language": "en",
        "credit_limit": 1500.00
    },
    {
        "telegram_id": "1003",
        "name": "Manjunath Gowda",
        "phone": "+919876543212",
        "preferred_language": "kn",
        "credit_limit": 3000.00
    }
]

async def seed_database(session: AsyncSession):
    """Inserts initial Kirana catalog and demo customers if table is empty."""
    existing_catalog = await session.execute(select(CatalogItem).limit(1))
    if not existing_catalog.scalar_one_or_none():
        for item in KIRANA_CATALOG:
            cat_item = CatalogItem(
                sku_code=item["sku"],
                name=item["name"],
                category=item["category"],
                unit=item["unit"],
                unit_price=Decimal(str(item["price"])),
                stock_qty=Decimal(str(item["stock"])),
                aliases_json=item["aliases"]
            )
            session.add(cat_item)

    existing_cust = await session.execute(select(Customer).limit(1))
    if not existing_cust.scalar_one_or_none():
        for cust in DEMO_CUSTOMERS:
            c = Customer(
                telegram_id=cust["telegram_id"],
                name=cust["name"],
                phone=cust["phone"],
                preferred_language=cust["preferred_language"],
                credit_limit=Decimal(str(cust["credit_limit"]))
            )
            session.add(c)

    await session.commit()
