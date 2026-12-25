"use server";

import db, { ensureFinancialTables, ensurePurchaseAndExpenseColumns } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";

function revalidateFinancialReports() {
  revalidatePath("/expenses");
  revalidatePath("/financial-statements");
  revalidatePath("/capital-funding");
  revalidatePath("/reports");
  revalidatePath("/profit-analysis");
  revalidatePath("/dashboard");
}

function normalizeExpenseRow(e: any) {
  const amount = Math.max(0, Number(e.amount) || 0);
  const amountPaid =
    e.amountPaid !== null && e.amountPaid !== undefined
      ? Math.min(amount, Math.max(0, Number(e.amountPaid) || 0))
      : e.paymentStatus === "Credit" || e.paymentStatus === "Unpaid"
      ? 0
      : amount;
  const balanceDue = Math.max(0, Math.round((amount - amountPaid) * 100) / 100);
  const paymentStatus =
    balanceDue <= 0.01 ? "Paid" : amountPaid > 0 ? "Partial" : "Credit";

  return {
    ...e,
    amount,
    amountPaid,
    balanceDue,
    paymentStatus,
    paymentMethod: e.paymentMethod || "Transfer",
    vendor: e.vendor || "",
    dueDate: e.dueDate || null,
  };
}

function resolveExpensePayment(
  totalAmount: number,
  requestedStatus: string | undefined,
  amountPaidInput: string | undefined
) {
  let resolvedAmountPaid = totalAmount;
  if (requestedStatus === "Credit" || requestedStatus === "Unpaid") {
    resolvedAmountPaid = 0;
  } else if (requestedStatus === "Partial") {
    const parsed = parseFloat(amountPaidInput || "0") || 0;
    resolvedAmountPaid = Math.min(totalAmount, Math.max(0, Math.round(parsed * 100) / 100));
  } else {
    resolvedAmountPaid = totalAmount;
  }
  const balance = Math.max(0, Math.round((totalAmount - resolvedAmountPaid) * 100) / 100);
  const paymentStatus = balance <= 0.01 ? "Paid" : resolvedAmountPaid > 0 ? "Partial" : "Credit";
  return { resolvedAmountPaid, paymentStatus };
}

export async function getExpensesAction() {
  try {
    await ensurePurchaseAndExpenseColumns();
    const rawExpenses = (await db.prepare("SELECT * FROM Expense ORDER BY date DESC").all()) as any[];
    return { success: true, expenses: rawExpenses.map(normalizeExpenseRow) };
  } catch (error) {
    return { error: "Failed to fetch expenses" };
  }
}

export async function createExpenseAction(formData: FormData) {
  const name = formData.get("name")?.toString()?.trim();
  const type = formData.get("type")?.toString() || "Operating";
  const category = formData.get("category")?.toString() || "Other";
  const amount = parseFloat(formData.get("amount")?.toString() || "0");
  const description = formData.get("description")?.toString() || "";
  const vendor = formData.get("vendor")?.toString()?.trim() || "";
  const requestedPaymentStatus = formData.get("paymentStatus")?.toString();
  const amountPaidInput = formData.get("amountPaid")?.toString();
  const paymentMethod = formData.get("paymentMethod")?.toString() || "Transfer";
  const dueDateStr = formData.get("dueDate")?.toString();
  const dueDate = dueDateStr ? new Date(dueDateStr).toISOString() : null;
  const dateStr = formData.get("date")?.toString();
  const expenseDate = dateStr ? new Date(dateStr).toISOString() : new Date().toISOString();

  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { error: "Forbidden: Access denied" };
  }

  await ensurePurchaseAndExpenseColumns();

  if (!name || amount <= 0) {
    return { error: "Name and valid positive amount are required" };
  }

  // If user chose Loan Principal Repayment or Delivery Escrow Payout from Expenses UI, route straight to FinancialEntry
  if (
    type === "LONG_TERM_LOAN_REPAYMENT" ||
    type === "SHORT_TERM_LOAN_REPAYMENT" ||
    type === "DELIVERY_ESCROW_PAID"
  ) {
    try {
      await ensureFinancialTables();
      const finId = `FIN-${randomUUID().slice(0, 8).toUpperCase()}`;
      const section = type === "LONG_TERM_LOAN_REPAYMENT" ? "NON_CURRENT_LIABILITY" : "CURRENT_LIABILITY";
      await db
        .prepare(
          `INSERT INTO FinancialEntry (id, entryType, section, title, amount, date, reference, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          finId,
          type,
          section,
          name,
          amount,
          expenseDate,
          vendor ? `Paid to ${vendor}` : "Recorded via Expenses",
          description
        );

      revalidateFinancialReports();
      return {
        success: true,
        routedToLoanLedger: type !== "DELIVERY_ESCROW_PAID",
        routedToEscrowLedger: type === "DELIVERY_ESCROW_PAID",
        id: finId,
      };
    } catch (error) {
      return { error: "Failed to post balance sheet entry to financial ledger" };
    }
  }

  if (!category) {
    return { error: "Category is required" };
  }

  const { resolvedAmountPaid, paymentStatus } = resolveExpensePayment(amount, requestedPaymentStatus, amountPaidInput);
  const expenseId = `EXP-${randomUUID().slice(0, 8).toUpperCase()}`;

  try {
    await db
      .prepare(
        `INSERT INTO Expense (
          id, name, type, category, amount, paymentStatus, amountPaid, paymentMethod, vendor, dueDate, description, date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        expenseId,
        name,
        type,
        category,
        amount,
        paymentStatus,
        resolvedAmountPaid,
        paymentMethod,
        vendor,
        dueDate,
        description,
        expenseDate
      );
    revalidateFinancialReports();
    return { success: true, expenseId };
  } catch (error) {
    return { error: "Failed to create expense" };
  }
}

export async function deleteExpenseAction(id: string) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { error: "Forbidden: Access denied" };
  }

  try {
    await db.prepare("DELETE FROM Expense WHERE id = ?").run(id);
    revalidateFinancialReports();
    return { success: true };
  } catch (error) {
    return { error: "Failed to delete expense" };
  }
}

export async function updateExpenseAction(id: string, formData: FormData) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { error: "Forbidden: Access denied" };
  }

  await ensurePurchaseAndExpenseColumns();

  const name = formData.get("name")?.toString()?.trim();
  const type = formData.get("type")?.toString() || "Operating";
  const category = formData.get("category")?.toString();
  const amount = parseFloat(formData.get("amount")?.toString() || "0");
  const description = formData.get("description")?.toString() || "";
  const vendor = formData.get("vendor")?.toString()?.trim() || "";
  const requestedPaymentStatus = formData.get("paymentStatus")?.toString();
  const amountPaidInput = formData.get("amountPaid")?.toString();
  const paymentMethod = formData.get("paymentMethod")?.toString() || "Transfer";
  const dueDateStr = formData.get("dueDate")?.toString();
  const dueDate = dueDateStr ? new Date(dueDateStr).toISOString() : null;
  const dateStr = formData.get("date")?.toString();
  const expenseDate = dateStr ? new Date(dateStr).toISOString() : new Date().toISOString();

  if (!name || amount <= 0) {
    return { error: "Name and valid positive amount are required" };
  }

  if (
    type === "LONG_TERM_LOAN_REPAYMENT" ||
    type === "SHORT_TERM_LOAN_REPAYMENT" ||
    type === "DELIVERY_ESCROW_PAID"
  ) {
    try {
      await ensureFinancialTables();
      const finId = `FIN-${randomUUID().slice(0, 8).toUpperCase()}`;
      const section = type === "LONG_TERM_LOAN_REPAYMENT" ? "NON_CURRENT_LIABILITY" : "CURRENT_LIABILITY";
      await db
        .prepare(
          `INSERT INTO FinancialEntry (id, entryType, section, title, amount, date, reference, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(finId, type, section, name, amount, expenseDate, `Reclassified from ${id}`, description);
      await db.prepare("DELETE FROM Expense WHERE id = ?").run(id);
      revalidateFinancialReports();
      return {
        success: true,
        routedToLoanLedger: type !== "DELIVERY_ESCROW_PAID",
        routedToEscrowLedger: type === "DELIVERY_ESCROW_PAID",
        id: finId,
      };
    } catch (error) {
      return { error: "Failed to reclassify expense" };
    }
  }

  if (!category) {
    return { error: "Category is required" };
  }

  const { resolvedAmountPaid, paymentStatus } = resolveExpensePayment(amount, requestedPaymentStatus, amountPaidInput);

  try {
    await db
      .prepare(
        `UPDATE Expense SET name = ?, type = ?, category = ?, amount = ?, paymentStatus = ?, amountPaid = ?, paymentMethod = ?, vendor = ?, dueDate = ?, description = ?, date = ? WHERE id = ?`
      )
      .run(
        name,
        type,
        category,
        amount,
        paymentStatus,
        resolvedAmountPaid,
        paymentMethod,
        vendor,
        dueDate,
        description,
        expenseDate,
        id
      );
    revalidateFinancialReports();
    return { success: true };
  } catch (error) {
    return { error: "Failed to update expense" };
  }
}

export async function recordExpensePaymentAction(id: string, additionalAmount: number, paymentMethod?: string) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { success: false as const, error: "Forbidden: Access denied" };
  }

  await ensurePurchaseAndExpenseColumns();

  if (!additionalAmount || additionalAmount <= 0) {
    return { success: false as const, error: "Payment amount must be greater than ₦0." };
  }

  try {
    const existing = (await db.prepare("SELECT * FROM Expense WHERE id = ?").get(id)) as any;
    if (!existing) return { success: false as const, error: "Expense record not found." };

    const norm = normalizeExpenseRow(existing);
    const nextPaid = Math.min(norm.amount, Math.round((norm.amountPaid + additionalAmount) * 100) / 100);
    const balance = Math.max(0, Math.round((norm.amount - nextPaid) * 100) / 100);
    const nextStatus = balance <= 0.01 ? "Paid" : nextPaid > 0 ? "Partial" : "Credit";

    await db
      .prepare("UPDATE Expense SET amountPaid = ?, paymentStatus = ?, paymentMethod = ? WHERE id = ?")
      .run(nextPaid, nextStatus, paymentMethod || existing.paymentMethod || "Transfer", id);

    revalidateFinancialReports();
    return { success: true as const, amountPaid: nextPaid, balanceDue: balance, paymentStatus: nextStatus };
  } catch (error: any) {
    return { success: false as const, error: "Failed to record expense payment: " + (error?.message || "Unknown error") };
  }
}

export async function reclassifyExpenseAsLoanRepaymentAction(
  expenseId: string,
  entryType: "LONG_TERM_LOAN_REPAYMENT" | "SHORT_TERM_LOAN_REPAYMENT" = "LONG_TERM_LOAN_REPAYMENT"
) {
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "STORE_MANAGER")) {
    return { error: "Forbidden: Access denied" };
  }

  try {
    await ensureFinancialTables();
    const existing = (await db.prepare("SELECT * FROM Expense WHERE id = ?").get(expenseId)) as any;
    if (!existing) {
      return { error: "Expense record not found." };
    }

    const finId = `FIN-${randomUUID().slice(0, 8).toUpperCase()}`;
    const section = entryType === "SHORT_TERM_LOAN_REPAYMENT" ? "CURRENT_LIABILITY" : "NON_CURRENT_LIABILITY";

    await db
      .prepare(
        `INSERT INTO FinancialEntry (id, entryType, section, title, amount, date, reference, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        finId,
        entryType,
        section,
        String(existing.name || "Loan Principal Repayment"),
        Number(existing.amount) || 0,
        existing.date || new Date().toISOString(),
        `Reclassified from ${expenseId}`,
        String(existing.description || "Moved from Expenses to IAS 7 Loan Repayment ledger")
      );

    await db.prepare("DELETE FROM Expense WHERE id = ?").run(expenseId);
    revalidateFinancialReports();
    return { success: true, id: finId };
  } catch (error: any) {
    return { error: "Failed to reclassify expense: " + (error?.message || "Unknown error") };
  }
}
