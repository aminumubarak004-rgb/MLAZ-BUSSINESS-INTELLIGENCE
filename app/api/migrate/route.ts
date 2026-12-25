import { NextResponse } from 'next/server';
import db from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const results: any[] = [];
  
  // 1. Add date to RawMaterial
  try {
    await db.prepare('ALTER TABLE RawMaterial ADD COLUMN date DATETIME').run();
    results.push({ table: 'RawMaterial', column: 'date', status: 'Added' });
    // Backfill existing records with a current timestamp so they aren't null
    await db.prepare("UPDATE RawMaterial SET date = CURRENT_TIMESTAMP WHERE date IS NULL").run();
    results.push({ table: 'RawMaterial', column: 'date', status: 'Backfilled' });
  } catch (e: any) {
    results.push({ table: 'RawMaterial', column: 'date', status: 'Failed or already exists', error: e.message });
  }

  // 1b. Add type to Expense
  try {
    await db.prepare('ALTER TABLE Expense ADD COLUMN type TEXT DEFAULT "Operating"').run();
    results.push({ table: 'Expense', column: 'type', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'Expense', column: 'type', status: 'Failed or already exists', error: e.message });
  }

  // 2. Add costPrice to ProductVariant
  try {
    await db.prepare('ALTER TABLE ProductVariant ADD COLUMN costPrice REAL DEFAULT 0').run();
    results.push({ table: 'ProductVariant', column: 'costPrice', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'ProductVariant', column: 'costPrice', status: 'Failed or already exists', error: e.message });
  }

  // 3. Add variantId to ProductionRun
  try {
    await db.prepare('ALTER TABLE ProductionRun ADD COLUMN variantId TEXT').run();
    results.push({ table: 'ProductionRun', column: 'variantId', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'ProductionRun', column: 'variantId', status: 'Failed or already exists', error: e.message });
  }

  // 4. Add product details to Order
  const orderCols = ['productName TEXT', 'variantId TEXT', 'size TEXT', 'color TEXT', 'quantity INTEGER DEFAULT 1'];
  for (const col of orderCols) {
    try {
      await db.prepare(`ALTER TABLE "Order" ADD COLUMN ${col}`).run();
      results.push({ table: 'Order', column: col, status: 'Added' });
    } catch (e: any) {
      results.push({ table: 'Order', column: col, status: 'Failed or already exists', error: e.message });
    }
  }

  // Also initialize full schema, financial tables, and product/sales/order/purchase/expense columns
  try {
    const { initDb, ensureFinancialTables, ensureProductColumns, ensureSalesAndOrderColumns, ensurePurchaseAndExpenseColumns } = await import('@/lib/db');
    await initDb();
    await ensureFinancialTables();
    await ensureProductColumns();
    await ensureSalesAndOrderColumns();
    await ensurePurchaseAndExpenseColumns();
    results.push({ task: 'initDb, ensureFinancialTables, ensureProductColumns, ensureSalesAndOrderColumns & ensurePurchaseAndExpenseColumns', status: 'Success' });

    const countRow = await db.prepare('SELECT COUNT(*) as cnt FROM Product').get() as any;
    if (!countRow || Number(countRow.cnt) === 0) {
      const { seedActiveCatalogInDb } = await import('@/lib/catalog-seed');
      const seeded = await seedActiveCatalogInDb();
      results.push({ task: 'seedActiveCatalogInDb', status: 'Seeded empty Product catalog', ...seeded });
    }

    const saleCountRow = await db.prepare('SELECT COUNT(*) as cnt FROM Sale').get() as any;
    if (!saleCountRow || Number(saleCountRow.cnt) === 0) {
      const { seedHistoricalSalesInDb } = await import('@/lib/historical-sales-seed');
      const seededSales = await seedHistoricalSalesInDb();
      results.push({ task: 'seedHistoricalSalesInDb', status: 'Seeded Jan–Nov 2026 historical sales', ...seededSales });
    }
  } catch (e: any) {
    results.push({ task: 'initDb, ensureFinancialTables & ensureProductColumns', status: 'Failed', error: e.message });
  }

  try {
    await db.prepare("ALTER TABLE FixedAsset ADD COLUMN disposalPaymentStatus TEXT DEFAULT 'Cash'").run();
    results.push({ table: 'FixedAsset', column: 'disposalPaymentStatus', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'FixedAsset', column: 'disposalPaymentStatus', status: 'Failed or already exists', error: e.message });
  }

  // 5. Add discount to Sale and Order, and status to Product
  try {
    await db.prepare('ALTER TABLE Product ADD COLUMN status TEXT DEFAULT "Active"').run();
    results.push({ table: 'Product', column: 'status', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'Product', column: 'status', status: 'Failed or already exists', error: e.message });
  }
  
  try {
    await db.prepare('ALTER TABLE Sale ADD COLUMN discount REAL DEFAULT 0').run();
    results.push({ table: 'Sale', column: 'discount', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'Sale', column: 'discount', status: 'Failed or already exists', error: e.message });
  }
  try {
    await db.prepare('ALTER TABLE "Order" ADD COLUMN discount REAL DEFAULT 0').run();
    results.push({ table: 'Order', column: 'discount', status: 'Added' });
  } catch (e: any) {
    results.push({ table: 'Order', column: 'discount', status: 'Failed or already exists', error: e.message });
  }

  // 5b. Sync Customer totalSpent
  try {
    // Ensure totalSpent is not null
    await db.prepare('UPDATE Customer SET totalSpent = 0 WHERE totalSpent IS NULL').run();
    
    const customers = await db.prepare('SELECT * FROM Customer').all() as any[];
    for (const c of customers) {
      const salesRes = await db.prepare('SELECT SUM(amount) as total FROM Sale WHERE customerName = ?').get(c.name) as any;
      const sum = salesRes?.total || 0;
      await db.prepare('UPDATE Customer SET totalSpent = ? WHERE id = ?').run(sum, c.id);
    }
    results.push({ task: 'syncCustomers', status: 'Success' });
  } catch (e: any) {
    results.push({ task: 'syncCustomers', status: 'Failed', error: e.message });
  }

  // 6. Recalculate Sales COGS and Profit based on current ProductVariant costPrice (skip historical imports with verified COGS)
  try {
    const sales = await db.prepare("SELECT * FROM Sale WHERE COALESCE(userId, '') != 'historical-import'").all() as any[];
    for (const sale of sales) {
      // First try to find by exact variantId
      let variant = null;
      if (sale.variantId) {
        variant = await db.prepare("SELECT costPrice FROM ProductVariant WHERE id = ?").get(sale.variantId) as any;
      }
      
      // If not found (because updateProduct deletes and recreates variants), try to find by productName, size, and color
      if (!variant) {
        const product = await db.prepare("SELECT id FROM Product WHERE name = ?").get(sale.productName) as any;
        if (product) {
           variant = await db.prepare("SELECT costPrice FROM ProductVariant WHERE productId = ? AND size = ? AND color = ?").get(product.id, sale.size || '', sale.color || '') as any;
           
           // If STILL not found, just grab any variant for that product as a last resort
           if (!variant) {
             variant = await db.prepare("SELECT costPrice FROM ProductVariant WHERE productId = ?").get(product.id) as any;
           }
        }
      }

      if (variant && Number(variant.costPrice) > 0) {
        const unitCost = variant.costPrice || 0;
        const totalCostPrice = unitCost * sale.quantity;
        const profit = sale.amount - totalCostPrice;
        await db.prepare("UPDATE Sale SET costPrice = ?, profit = ? WHERE id = ?").run(totalCostPrice, profit, sale.id);
      }
    }
    results.push({ table: 'Sale', column: 'costPrice, profit', status: 'Recalculated based on current variants' });
  } catch (e: any) {
    results.push({ table: 'Sale', column: 'costPrice, profit', status: 'Recalculation failed', error: e.message });
  }

  return NextResponse.json({ success: true, results });
}
