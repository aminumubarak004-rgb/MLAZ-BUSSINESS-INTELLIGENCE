"use server";

import db, { ensurePurchaseAndExpenseColumns } from "@/lib/db";
import { randomUUID } from "crypto";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";

function normalizeRawMaterialRow(m: any) {
  const quantity = Math.max(0, Number(m.quantity) || 0);
  const costPerUnit = Math.max(0, Number(m.costPerUnit) || 0);
  const totalCost = Math.round(quantity * costPerUnit * 100) / 100;
  const amountPaid =
    m.amountPaid !== null && m.amountPaid !== undefined
      ? Math.min(totalCost, Math.max(0, Number(m.amountPaid) || 0))
      : m.paymentStatus === "Credit" || m.paymentStatus === "Unpaid"
      ? 0
      : totalCost;
  const balanceDue = Math.max(0, Math.round((totalCost - amountPaid) * 100) / 100);
  const paymentStatus =
    balanceDue <= 0.01 ? "Paid" : amountPaid > 0 ? "Partial" : "Credit";

  return {
    ...m,
    quantity,
    costPerUnit,
    totalCost,
    amountPaid,
    balanceDue,
    paymentStatus,
    paymentMethod: m.paymentMethod || "Transfer",
    dueDate: m.dueDate || null,
    reference: m.reference || "",
  };
}

export async function getRawMaterialsAction() {
  try {
    await ensurePurchaseAndExpenseColumns();
    const rawMaterials = await db.prepare('SELECT * FROM RawMaterial ORDER BY date DESC, name ASC').all() as any[];
    return { success: true, materials: rawMaterials.map(normalizeRawMaterialRow) };
  } catch (error) {
    return { error: "Failed to fetch raw materials" };
  }
}

export async function getProductionRunsAction() {
  try {
    const rawRuns = await db.prepare('SELECT * FROM ProductionRun ORDER BY productionDate DESC').all() as any[];
    return { success: true, runs: rawRuns.map(r => ({ ...r })) };
  } catch (error) {
    return { error: "Failed to fetch production runs" };
  }
}

function resolvePurchasePayment(
  totalCost: number,
  requestedStatus: string | undefined,
  amountPaidInput: string | undefined
) {
  let resolvedAmountPaid = totalCost;
  if (requestedStatus === "Credit" || requestedStatus === "Unpaid") {
    resolvedAmountPaid = 0;
  } else if (requestedStatus === "Partial") {
    const parsed = parseFloat(amountPaidInput || "0") || 0;
    resolvedAmountPaid = Math.min(totalCost, Math.max(0, Math.round(parsed * 100) / 100));
  } else {
    resolvedAmountPaid = totalCost;
  }
  const balance = Math.max(0, Math.round((totalCost - resolvedAmountPaid) * 100) / 100);
  const paymentStatus = balance <= 0.01 ? "Paid" : resolvedAmountPaid > 0 ? "Partial" : "Credit";
  return { resolvedAmountPaid, paymentStatus };
}

export async function createRawMaterialAction(formData: FormData) {
  const name = formData.get("name")?.toString();
  const unit = formData.get("unit")?.toString() || "unit";
  const quantity = Math.max(0, parseFloat(formData.get("quantity")?.toString() || "0") || 0);
  const costPerUnit = Math.max(0, parseFloat(formData.get("costPerUnit")?.toString() || "0") || 0);
  const reorderLevel = Math.max(0, parseFloat(formData.get("reorderLevel")?.toString() || "0") || 0);
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  await ensurePurchaseAndExpenseColumns();

  const supplier = formData.get("supplier")?.toString() || "";
  const dateStr = formData.get("date")?.toString();
  const createdAt = dateStr ? new Date(dateStr).toISOString() : new Date().toISOString();
  const requestedPaymentStatus = formData.get("paymentStatus")?.toString();
  const amountPaidInput = formData.get("amountPaid")?.toString();
  const paymentMethod = formData.get("paymentMethod")?.toString() || "Transfer";
  const dueDateStr = formData.get("dueDate")?.toString();
  const dueDate = dueDateStr ? new Date(dueDateStr).toISOString() : null;
  const reference = formData.get("reference")?.toString()?.trim() || "";

  if (!name) return { error: "Name is required" };

  const totalCost = Math.round(quantity * costPerUnit * 100) / 100;
  const { resolvedAmountPaid, paymentStatus } = resolvePurchasePayment(totalCost, requestedPaymentStatus, amountPaidInput);
  const status = quantity <= reorderLevel ? (quantity === 0 ? "Out of Stock" : "Low Stock") : "In Stock";

  try {
    const id = `RM-${randomUUID().slice(0, 8).toUpperCase()}`;
    await db.prepare(
      'INSERT INTO RawMaterial (id, name, unit, quantity, costPerUnit, reorderLevel, supplier, paymentStatus, amountPaid, paymentMethod, dueDate, reference, status, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      name,
      unit,
      quantity,
      costPerUnit,
      reorderLevel,
      supplier,
      paymentStatus,
      resolvedAmountPaid,
      paymentMethod,
      dueDate,
      reference,
      status,
      createdAt
    );
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error: any) {
    console.error(error);
    return { error: "Failed to create raw material: " + error.message };
  }
}

export async function updateRawMaterialAction(id: string, formData: FormData) {
  const name = formData.get("name")?.toString();
  const unit = formData.get("unit")?.toString() || "unit";
  const quantity = Math.max(0, parseFloat(formData.get("quantity")?.toString() || "0") || 0);
  const costPerUnit = Math.max(0, parseFloat(formData.get("costPerUnit")?.toString() || "0") || 0);
  const reorderLevel = Math.max(0, parseFloat(formData.get("reorderLevel")?.toString() || "0") || 0);
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  await ensurePurchaseAndExpenseColumns();

  const supplier = formData.get("supplier")?.toString() || "";
  const dateStr = formData.get("date")?.toString();
  const createdAt = dateStr ? new Date(dateStr).toISOString() : new Date().toISOString();
  const requestedPaymentStatus = formData.get("paymentStatus")?.toString();
  const amountPaidInput = formData.get("amountPaid")?.toString();
  const paymentMethod = formData.get("paymentMethod")?.toString() || "Transfer";
  const dueDateStr = formData.get("dueDate")?.toString();
  const dueDate = dueDateStr ? new Date(dueDateStr).toISOString() : null;
  const reference = formData.get("reference")?.toString()?.trim() || "";

  if (!name) return { error: "Name is required" };

  const totalCost = Math.round(quantity * costPerUnit * 100) / 100;
  const { resolvedAmountPaid, paymentStatus } = resolvePurchasePayment(totalCost, requestedPaymentStatus, amountPaidInput);
  const status = quantity <= reorderLevel ? (quantity === 0 ? "Out of Stock" : "Low Stock") : "In Stock";

  try {
    await db.prepare(
      'UPDATE RawMaterial SET name = ?, unit = ?, quantity = ?, costPerUnit = ?, reorderLevel = ?, supplier = ?, paymentStatus = ?, amountPaid = ?, paymentMethod = ?, dueDate = ?, reference = ?, status = ?, date = ? WHERE id = ?'
    ).run(
      name,
      unit,
      quantity,
      costPerUnit,
      reorderLevel,
      supplier,
      paymentStatus,
      resolvedAmountPaid,
      paymentMethod,
      dueDate,
      reference,
      status,
      createdAt,
      id
    );
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error: any) {
    console.error(error);
    return { error: "Failed to update raw material: " + error.message };
  }
}

export async function recordRawMaterialPaymentAction(id: string, additionalAmount: number, paymentMethod?: string) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { success: false as const, error: "Forbidden: Access denied" };
  }
  await ensurePurchaseAndExpenseColumns();

  if (!additionalAmount || additionalAmount <= 0) {
    return { success: false as const, error: "Payment amount must be greater than ₦0." };
  }

  try {
    const existing = (await db.prepare("SELECT * FROM RawMaterial WHERE id = ?").get(id)) as any;
    if (!existing) return { success: false as const, error: "Purchase record not found" };

    const norm = normalizeRawMaterialRow(existing);
    const nextPaid = Math.min(norm.totalCost, Math.round((norm.amountPaid + additionalAmount) * 100) / 100);
    const balance = Math.max(0, Math.round((norm.totalCost - nextPaid) * 100) / 100);
    const nextStatus = balance <= 0.01 ? "Paid" : nextPaid > 0 ? "Partial" : "Credit";

    await db
      .prepare("UPDATE RawMaterial SET amountPaid = ?, paymentStatus = ?, paymentMethod = ? WHERE id = ?")
      .run(nextPaid, nextStatus, paymentMethod || existing.paymentMethod || "Transfer", id);

    revalidatePath("/", "layout");
    return { success: true as const, amountPaid: nextPaid, balanceDue: balance, paymentStatus: nextStatus };
  } catch (error: any) {
    console.error("recordRawMaterialPaymentAction error:", error);
    return { success: false as const, error: "Failed to settle supplier credit: " + (error?.message || "Unknown error") };
  }
}

export async function deleteRawMaterialAction(id: string) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  try {
    await db.prepare('DELETE FROM RawMaterial WHERE id = ?').run(id);
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    return { error: "Failed to delete raw material" };
  }
}

export async function createProductionRunAction(formData: FormData) {
  const productName = formData.get("productName")?.toString();
  const variantId = formData.get("variantId")?.toString();
  const size = formData.get("size")?.toString() || "";
  const color = formData.get("color")?.toString() || "";
  const qtyProduced = parseInt(formData.get("qtyProduced")?.toString() || "0", 10);
  const labourCost = parseFloat(formData.get("labourCost")?.toString() || "0");
  const materialCost = parseFloat(formData.get("materialCost")?.toString() || "0");
  const otherCosts = parseFloat(formData.get("otherCosts")?.toString() || "0");
  const status = formData.get("status")?.toString() || "In Progress";
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  const notes = formData.get("notes")?.toString() || "";
  const dateStr = formData.get("date")?.toString();
  const productionDate = dateStr ? new Date(dateStr).toISOString() : new Date().toISOString();

  if (!productName || !variantId || qtyProduced <= 0) return { error: "Product variant and valid quantity required" };

  const totalCost = labourCost + materialCost + otherCosts;

  try {
    const id = `PRD-${randomUUID().slice(0, 8).toUpperCase()}`;
    
    await db.prepare('INSERT INTO ProductionRun (id, productName, variantId, qtyProduced, labourCost, materialCost, otherCosts, totalCost, status, notes, productionDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, productName, variantId, qtyProduced, labourCost, materialCost, otherCosts, totalCost, status, notes, productionDate);

    // If completed, add to inventory and update variant cost
    if (status === "Completed") {
       const costPerPair = totalCost / qtyProduced;
       await db.prepare('UPDATE ProductVariant SET stock = stock + ?, costPrice = ? WHERE id = ?').run(qtyProduced, costPerPair, variantId);
       
       const movId = `IM-${randomUUID().slice(0, 8).toUpperCase()}`;
       await db.prepare('INSERT INTO InventoryMovement (id, productName, variantId, size, color, quantity, type, reference, note, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
         .run(movId, productName, variantId, size, color, qtyProduced, 'Production', id, notes, productionDate);
    }

    return { success: true };
  } catch (error) {
    return { error: "Failed to create production run" };
  }
}

export async function updateProductionRunAction(id: string, formData: FormData) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  const status = formData.get("status")?.toString() || "In Progress";
  
  try {
    const existing = await db.prepare('SELECT * FROM ProductionRun WHERE id = ?').get(id) as any;
    if (!existing) return { error: "Production run not found" };

    await db.prepare('UPDATE ProductionRun SET status = ? WHERE id = ?').run(status, id);

    // If it is newly marked as Completed, update inventory and variant cost
    if (existing.status !== "Completed" && status === "Completed") {
      if (existing.variantId) {
        const costPerPair = existing.totalCost / existing.qtyProduced;
        await db.prepare('UPDATE ProductVariant SET stock = stock + ?, costPrice = ? WHERE id = ?').run(existing.qtyProduced, costPerPair, existing.variantId);
        
        const movId = `IM-${randomUUID().slice(0, 8).toUpperCase()}`;
        await db.prepare('INSERT INTO InventoryMovement (id, productName, variantId, quantity, type, reference, note, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(movId, existing.productName, existing.variantId, existing.qtyProduced, 'Production', id, "Completed via status update", existing.productionDate);
      }
    }

    return { success: true };
  } catch (error) {
    return { error: "Failed to update production run" };
  }
}

export async function deleteProductionRunAction(id: string) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) return { error: "Forbidden: Access denied" };

  try {
    await db.prepare('DELETE FROM ProductionRun WHERE id = ?').run(id);
    return { success: true };
  } catch (error) {
    return { error: "Failed to delete production run" };
  }
}
