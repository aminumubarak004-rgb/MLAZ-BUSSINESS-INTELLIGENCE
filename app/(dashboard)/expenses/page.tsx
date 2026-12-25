"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Plus, Search, X, Edit, Trash2, ArrowRightLeft, Landmark, Banknote } from "lucide-react";
import { formatNaira, formatDate } from "@/lib/utils";
import {
  getExpensesAction,
  createExpenseAction,
  deleteExpenseAction,
  updateExpenseAction,
  recordExpensePaymentAction,
  reclassifyExpenseAsLoanRepaymentAction,
} from "@/lib/actions/expenses";

const expenseCategories = [
  "Delivery / Logistics (Courier)",
  "Transport",
  "Electricity",
  "Labour",
  "Materials",
  "Rent",
  "Marketing",
  "Maintenance",
  "Interest / Bank Charges",
  "Other",
];

function looksLikeLoanPayment(exp: any): boolean {
  const haystack = `${exp?.name || ""} ${exp?.description || ""} ${exp?.category || ""}`.toLowerCase();
  return (
    haystack.includes("loan") ||
    haystack.includes("repay") ||
    haystack.includes("boi") ||
    haystack.includes("borrowing")
  );
}

export default function ExpensesPage() {
  const [expenseList, setExpenseList] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [paymentFilter, setPaymentFilter] = useState<"All" | "Paid" | "Partial" | "Credit">("All");
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [selectedExpense, setSelectedExpense] = useState<any | null>(null);
  const [selectedType, setSelectedType] = useState<string>("Operating");
  const [selectedCategory, setSelectedCategory] = useState<string>("Other");
  const [expenseAmountInput, setExpenseAmountInput] = useState<number>(0);
  const [paymentStatusInput, setPaymentStatusInput] = useState<"Paid" | "Partial" | "Credit">("Paid");
  const [amountPaidInput, setAmountPaidInput] = useState<number>(0);
  const [paymentMethodInput, setPaymentMethodInput] = useState<string>("Transfer");
  const [dueDateInput, setDueDateInput] = useState<string>("");
  const [vendorInput, setVendorInput] = useState<string>("");
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settleAmountInput, setSettleAmountInput] = useState<number>(0);
  const [settleMethodInput, setSettleMethodInput] = useState<string>("Transfer");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  useEffect(() => {
    loadExpenses();
  }, []);

  const loadExpenses = async () => {
    const res = await getExpensesAction();
    if (res.success && res.expenses) setExpenseList(res.expenses);
  };

  const filtered = expenseList.filter((e) => {
    const matchText =
      (e.name || "").toLowerCase().includes(search.toLowerCase()) ||
      (e.vendor || "").toLowerCase().includes(search.toLowerCase()) ||
      (e.description || "").toLowerCase().includes(search.toLowerCase());
    const matchCat = categoryFilter === "All" || e.category === categoryFilter;
    const matchPay = paymentFilter === "All" || (e.paymentStatus || "Paid") === paymentFilter;
    return matchText && matchCat && matchPay;
  });

  const totalFiltered = filtered.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const totalPaidFiltered = filtered.reduce((acc, curr) => acc + (Number(curr.amountPaid) || 0), 0);
  const totalAccruedPayable = expenseList.reduce((acc, curr) => acc + (Number(curr.balanceDue) || 0), 0);

  const formResolvedPaid =
    paymentStatusInput === "Paid"
      ? expenseAmountInput
      : paymentStatusInput === "Credit"
      ? 0
      : Math.min(expenseAmountInput, Math.max(0, Number(amountPaidInput) || 0));
  const formBalanceDue = Math.max(0, Math.round((expenseAmountInput - formResolvedPaid) * 100) / 100);

  const handleOpenAdd = () => {
    setModalMode("add");
    setSelectedExpense(null);
    setSelectedType("Operating");
    setSelectedCategory("Delivery / Logistics (Courier)");
    setExpenseAmountInput(0);
    setPaymentStatusInput("Paid");
    setAmountPaidInput(0);
    setPaymentMethodInput("Transfer");
    setDueDateInput("");
    setVendorInput("");
    setShowModal(true);
  };

  const handleOpenEdit = (exp: any) => {
    setModalMode("edit");
    setSelectedExpense(exp);
    setSelectedType(exp?.type || "Operating");
    setSelectedCategory(exp?.category || "Other");
    setExpenseAmountInput(Number(exp?.amount) || 0);
    setPaymentStatusInput(
      exp?.paymentStatus === "Partial" || exp?.paymentStatus === "Credit" ? exp.paymentStatus : "Paid"
    );
    setAmountPaidInput(Number(exp?.amountPaid) || 0);
    setPaymentMethodInput(exp?.paymentMethod || "Transfer");
    setDueDateInput(exp?.dueDate ? new Date(exp.dueDate).toISOString().split("T")[0] : "");
    setVendorInput(exp?.vendor || "");
    setShowModal(true);
  };

  const handleOpenSettle = (exp: any) => {
    setSelectedExpense(exp);
    setSettleAmountInput(Number(exp.balanceDue) || 0);
    setSettleMethodInput(exp.paymentMethod || "Transfer");
    setShowSettleModal(true);
  };

  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this expense?")) {
      const res = await deleteExpenseAction(id);
      if (res.success) loadExpenses();
      else alert(res.error || "Failed to delete expense");
    }
  };

  const handleMoveToLoanLedger = async (exp: any) => {
    if (
      !confirm(
        `Move "${exp.name}" (${formatNaira(exp.amount)}) from Expenses to Loan Principal Repayment (IAS 7 Financing & Balance Sheet Borrowings)?`
      )
    ) {
      return;
    }
    const res = await reclassifyExpenseAsLoanRepaymentAction(exp.id, "LONG_TERM_LOAN_REPAYMENT");
    if (res.success) {
      setStatusBanner(
        `Moved "${exp.name}" to Investments, Grants & Capital -> Loan Principal Repayment. It now reduces Borrowings on the Balance Sheet & shows in Cash Flows + Note 9.`
      );
      await loadExpenses();
    } else {
      alert(res.error || "Failed to reclassify expense");
    }
  };

  const handleSubmitExpense = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);
    const formData = new FormData(e.currentTarget);
    formData.set("category", selectedCategory);
    formData.set("paymentStatus", paymentStatusInput);
    formData.set("amountPaid", String(formResolvedPaid));
    formData.set("paymentMethod", paymentMethodInput);
    if (dueDateInput) formData.set("dueDate", dueDateInput);
    if (vendorInput) formData.set("vendor", vendorInput);

    let res: any;
    if (modalMode === "add") {
      res = await createExpenseAction(formData);
    } else {
      res = await updateExpenseAction(selectedExpense.id, formData);
    }

    if (res.success) {
      setShowModal(false);
      if (res.routedToLoanLedger) {
        setStatusBanner(
          "Loan Principal Repayment posted to Financial Statements (reduces Borrowings on Balance Sheet, Financing Cash Outflow & Note 9)."
        );
      } else if (res.routedToEscrowLedger) {
        setStatusBanner(
          "3rd-Party Delivery Escrow Payout posted cleanly against Customer Delivery Escrow Payable (IAS 1.32 — no P&L distortion)."
        );
      } else {
        setStatusBanner(null);
      }
      await loadExpenses();
    } else {
      alert(res.error);
    }
    setIsSubmitting(false);
  };

  const handleRecordExpensePayment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedExpense) return;
    setIsSubmitting(true);
    const res = await recordExpensePaymentAction(selectedExpense.id, settleAmountInput, settleMethodInput);
    if (res.success) {
      setShowSettleModal(false);
      await loadExpenses();
    } else {
      alert(res.error);
    }
    setIsSubmitting(false);
  };

  return (
    <div style={{ animation: "fade-in 0.3s ease-out" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 20,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 className="page-title">Expenses &amp; Dispatch Costs</h1>
          <p className="page-subtitle">
            Track cash &amp; credit operating costs, dispatch rider expenses (IAS 1.32), factory overheads &amp; loan interest
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/capital-funding" className="btn-outline">
            <Landmark size={15} /> Loan Repayments &amp; Escrow
          </Link>
          <button className="btn-accent" onClick={handleOpenAdd}>
            <Plus size={16} /> Record Expense
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className="card"
          style={{
            padding: "12px 16px",
            marginBottom: 16,
            borderLeft: "4px solid var(--color-success)",
            background: "var(--color-surface-warm)",
            fontSize: 13,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span>{statusBanner}</span>
          <Link href="/financial-statements" className="btn-outline btn-sm">
            View Statements
          </Link>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 20 }}>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>
            Total Expenses Incurred (P&amp;L — IAS 1.27)
          </div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--color-error)" }}>
            {formatNaira(totalFiltered)}
          </div>
        </div>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>
            Cash Paid Out
          </div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--color-success)" }}>
            {formatNaira(totalPaidFiltered)}
          </div>
        </div>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>
            Unpaid / Credit Expense Payables (SOFP)
          </div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: totalAccruedPayable > 0 ? "var(--color-warning)" : "var(--color-text-muted)" }}>
            {formatNaira(totalAccruedPayable)}
          </div>
        </div>
      </div>

      <div
        className="card"
        style={{
          padding: "14px 16px",
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <div className="search-input-wrap" style={{ flex: 1, minWidth: 200 }}>
          <Search size={14} />
          <input
            className="input"
            placeholder="Search expenses, vendor, or rider..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="select" style={{ width: 220 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="All">All Categories</option>
          {expenseCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 165 }} value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as any)}>
          <option value="All">All Terms</option>
          <option value="Paid">Cash / Paid</option>
          <option value="Partial">Part-Payment</option>
          <option value="Credit">On Credit (Accrued)</option>
        </select>
      </div>

      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th>Expense / Vendor</th>
              <th>Type</th>
              <th>Category</th>
              <th>Total Amount</th>
              <th>Paid / Accrued Due</th>
              <th>Status</th>
              <th>Date</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: "40px", color: "var(--color-text-muted)" }}>
                  No expenses found.
                </td>
              </tr>
            ) : (
              filtered.map((exp) => (
                <tr key={exp.id}>
                  <td>
                    <div style={{ fontWeight: 600, color: "var(--color-text-primary)" }}>{exp.name}</div>
                    <div style={{ fontSize: "12px", color: "var(--color-text-muted)" }}>
                      {exp.vendor ? `Vendor/Rider: ${exp.vendor} • ` : ""}
                      {exp.description || "—"}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        exp.type === "Factory Overhead"
                          ? "badge-warning"
                          : exp.type === "Finance Cost"
                          ? "badge-error"
                          : "badge-neutral"
                      }`}
                    >
                      {exp.type || "Operating"}
                    </span>
                  </td>
                  <td>
                    <span className="badge-muted">{exp.category}</span>
                  </td>
                  <td style={{ fontWeight: 700, color: "var(--color-text-primary)" }}>{formatNaira(exp.amount)}</td>
                  <td>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--color-success)" }}>Paid: {formatNaira(exp.amountPaid)}</div>
                    {exp.balanceDue > 0 && (
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--color-warning)" }}>
                        Accrued Due: {formatNaira(exp.balanceDue)}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${exp.paymentStatus === "Paid" ? "badge-success" : exp.paymentStatus === "Partial" ? "badge-warning" : "badge-error"}`}>
                      {exp.paymentStatus || "Paid"}
                    </span>
                  </td>
                  <td style={{ color: "var(--color-text-muted)", fontSize: "12px" }}>{formatDate(exp.date)}</td>
                  <td>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>
                      {exp.balanceDue > 0 && (
                        <button
                          className="btn-outline btn-sm"
                          style={{ fontSize: 11, padding: "4px 8px", color: "var(--color-success)" }}
                          onClick={() => handleOpenSettle(exp)}
                          title="Settle Credit Expense Payable"
                        >
                          <Banknote size={13} /> Pay Credit
                        </button>
                      )}
                      {looksLikeLoanPayment(exp) && exp.type !== "Finance Cost" && (
                        <button
                          className="btn-outline btn-sm"
                          style={{ fontSize: 11, padding: "4px 8px" }}
                          onClick={() => handleMoveToLoanLedger(exp)}
                          title="Move principal payment out of Operating Expenses into IAS 7 Loan Repayment ledger"
                        >
                          <ArrowRightLeft size={12} /> Move to Loan Repayment
                        </button>
                      )}
                      <button className="btn-ghost btn-sm" onClick={() => handleOpenEdit(exp)} title="Edit Expense">
                        <Edit size={14} />
                      </button>
                      <button
                        className="btn-ghost btn-sm"
                        onClick={() => handleDelete(exp.id)}
                        title="Delete Expense"
                        style={{ color: "var(--color-error)" }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div className="card" style={{ width: 520, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", padding: 24, background: "var(--color-surface-card)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ fontWeight: 700, fontSize: 18 }}>
                {modalMode === "add" ? "Record Expense / Logistics Cost" : "Edit Expense"}
              </h3>
              <button className="btn-ghost" onClick={() => setShowModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSubmitExpense} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <label className="label">Expense Title</label>
                <input
                  name="name"
                  className="input"
                  defaultValue={selectedExpense?.name || ""}
                  placeholder="GIG Logistics Dispatch / Generator Fuel / Shop Rent"
                  required
                />
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label className="label">Accounting Type</label>
                  <select
                    name="type"
                    className="select"
                    value={selectedType}
                    onChange={(e) => setSelectedType(e.target.value)}
                  >
                    <option value="Operating">Operating / Selling Expense (P&amp;L)</option>
                    <option value="Factory Overhead">Factory Overhead (COGS)</option>
                    <option value="Finance Cost">Finance Cost (Loan Interest &mdash; P&amp;L)</option>
                    <option value="DELIVERY_ESCROW_PAID">
                      3rd-Party Delivery Escrow Payout (IAS 1.32 Liability)
                    </option>
                    <option value="LONG_TERM_LOAN_REPAYMENT">
                      Loan Principal Repayment (Long-Term &mdash; Balance Sheet/Cash Flow)
                    </option>
                    <option value="SHORT_TERM_LOAN_REPAYMENT">
                      Loan Principal Repayment (Short-Term &mdash; Balance Sheet/Cash Flow)
                    </option>
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label className="label">Category</label>
                  <select
                    name="category"
                    className="select"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                  >
                    {expenseCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {(selectedType === "LONG_TERM_LOAN_REPAYMENT" ||
                selectedType === "SHORT_TERM_LOAN_REPAYMENT") && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: 6,
                    background: "var(--color-surface-warm)",
                    fontSize: 12,
                    color: "var(--color-text-secondary)",
                  }}
                >
                  <strong>IAS 7 Loan Principal Treatment:</strong> This will reduce your{" "}
                  {selectedType === "SHORT_TERM_LOAN_REPAYMENT" ? "Short-Term Borrowings" : "Long-Term Borrowings"} on
                  the Balance Sheet and appear under Financing Cash Outflows &amp; Note 9 (not as an operating expense).
                </div>
              )}
              {selectedType === "DELIVERY_ESCROW_PAID" && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: 6,
                    background: "var(--color-surface-warm)",
                    fontSize: 12,
                    color: "var(--color-text-secondary)",
                  }}
                >
                  <strong>IAS 1.32 Pass-Through Agency Payout:</strong> Use this ONLY when remitting delivery money previously collected under <em>&quot;Agency Escrow&quot;</em> mode to a third-party dispatch rider. For delivery fees recognised as Income, record rider cost as normal <em>Operating Expense &rarr; Delivery / Logistics</em>.
                </div>
              )}

              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label className="label">Total Expense Amount (₦)</label>
                  <input
                    name="amount"
                    className="input"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={expenseAmountInput || ""}
                    onChange={(e) => setExpenseAmountInput(parseFloat(e.target.value) || 0)}
                    placeholder="5000"
                    required
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label className="label">Vendor / Dispatch Rider</label>
                  <input
                    className="input"
                    placeholder="DHL / GIG / Rider Name"
                    value={vendorInput}
                    onChange={(e) => setVendorInput(e.target.value)}
                  />
                </div>
              </div>

              {selectedType !== "LONG_TERM_LOAN_REPAYMENT" &&
                selectedType !== "SHORT_TERM_LOAN_REPAYMENT" &&
                selectedType !== "DELIVERY_ESCROW_PAID" && (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <div>
                        <label className="label">Settlement Terms (IAS 1.27 Accrual)</label>
                        <select
                          className="select"
                          value={paymentStatusInput}
                          onChange={(e) => setPaymentStatusInput(e.target.value as any)}
                        >
                          <option value="Paid">Cash / Paid in Full</option>
                          <option value="Partial">Part-Payment</option>
                          <option value="Credit">On Credit (Accrued Expense Payable)</option>
                        </select>
                      </div>
                      <div>
                        <label className="label">Payment Method</label>
                        <select
                          className="select"
                          value={paymentMethodInput}
                          onChange={(e) => setPaymentMethodInput(e.target.value)}
                        >
                          <option value="Transfer">Bank Transfer</option>
                          <option value="Cash">Cash</option>
                          <option value="POS">POS</option>
                        </select>
                      </div>
                    </div>

                    {paymentStatusInput === "Partial" && (
                      <div>
                        <label className="label">Amount Paid Now (₦)</label>
                        <input
                          type="number"
                          min="0"
                          max={expenseAmountInput}
                          step="0.01"
                          className="input"
                          value={amountPaidInput}
                          onChange={(e) => setAmountPaidInput(parseFloat(e.target.value) || 0)}
                        />
                      </div>
                    )}
                  </>
                )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label className="label">Expense Date</label>
                  <input
                    name="date"
                    className="input"
                    type="date"
                    defaultValue={
                      selectedExpense?.date
                        ? new Date(selectedExpense.date).toISOString().split("T")[0]
                        : new Date().toISOString().split("T")[0]
                    }
                  />
                </div>
                {(paymentStatusInput === "Credit" || paymentStatusInput === "Partial") && (
                  <div>
                    <label className="label">Payment Due Date</label>
                    <input
                      type="date"
                      className="input"
                      value={dueDateInput}
                      onChange={(e) => setDueDateInput(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="label">Description / Note</label>
                <input
                  name="description"
                  className="input"
                  defaultValue={selectedExpense?.description || ""}
                  placeholder="Dispatch waybill / Monthly utility / Courier receipt"
                />
              </div>

              {selectedType !== "LONG_TERM_LOAN_REPAYMENT" &&
                selectedType !== "SHORT_TERM_LOAN_REPAYMENT" &&
                selectedType !== "DELIVERY_ESCROW_PAID" && (
                  <div style={{ background: "var(--color-surface-warm)", padding: "10px 12px", borderRadius: 8, fontSize: 12.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>Dr Expense / COGS (P&amp;L Incurred):</span>
                      <strong>{formatNaira(expenseAmountInput)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                      <span style={{ color: "var(--color-success)" }}>Cr Cash / Bank Paid: {formatNaira(formResolvedPaid)}</span>
                      <span style={{ color: formBalanceDue > 0 ? "var(--color-warning)" : "var(--color-text-muted)", fontWeight: 700 }}>
                        Cr Accrued Payables: {formatNaira(formBalanceDue)}
                      </span>
                    </div>
                  </div>
                )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn-outline" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-accent" disabled={isSubmitting}>
                  {isSubmitting ? "Saving..." : "Save Entry"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showSettleModal && selectedExpense && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div className="card" style={{ width: 420, maxWidth: "100%", padding: 24, background: "var(--color-surface-card)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ fontWeight: 700, fontSize: 17 }}>Settle Credit Expense Payable</h3>
              <button className="btn-ghost" onClick={() => setShowSettleModal(false)}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: 12.5, color: "var(--color-text-secondary)", marginBottom: 14 }}>
              {selectedExpense.name} — Accrued payable balance: <strong>{formatNaira(selectedExpense.balanceDue)}</strong>
            </p>
            <form onSubmit={handleRecordExpensePayment} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <label className="label">Payment Amount (₦)</label>
                <input
                  type="number"
                  min="0.01"
                  max={selectedExpense.balanceDue}
                  step="0.01"
                  className="input"
                  value={settleAmountInput}
                  onChange={(e) => setSettleAmountInput(parseFloat(e.target.value) || 0)}
                  required
                />
              </div>
              <div>
                <label className="label">Payment Method</label>
                <select className="select" value={settleMethodInput} onChange={(e) => setSettleMethodInput(e.target.value)}>
                  <option value="Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="POS">POS</option>
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn-outline" onClick={() => setShowSettleModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-accent" disabled={isSubmitting}>
                  {isSubmitting ? "Posting..." : "Confirm Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
