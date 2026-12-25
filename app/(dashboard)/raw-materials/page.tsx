"use client";

import { useState, useEffect } from "react";
import { Plus, Search, Edit, X, Trash2, Banknote } from "lucide-react";
import { formatNaira, formatDate } from "@/lib/utils";
import {
  getRawMaterialsAction,
  createRawMaterialAction,
  updateRawMaterialAction,
  recordRawMaterialPaymentAction,
  deleteRawMaterialAction,
} from "@/lib/actions/production";

export default function RawMaterialsPage() {
  const [materials, setMaterials] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<"All" | "Paid" | "Partial" | "Credit">("All");
  const [modalType, setModalType] = useState<"add" | "edit" | null>(null);
  const [selectedMat, setSelectedMat] = useState<any | null>(null);
  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmountInput, setPayAmountInput] = useState(0);
  const [payMethodInput, setPayMethodInput] = useState("Transfer");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formState, setFormState] = useState({
    quantity: 0,
    costPerUnit: 0,
    paymentStatus: "Paid" as "Paid" | "Partial" | "Credit",
    amountPaid: 0,
    paymentMethod: "Transfer",
    dueDate: "",
    reference: "",
  });

  useEffect(() => {
    loadMaterials();
  }, []);

  const loadMaterials = async () => {
    const res = await getRawMaterialsAction();
    if (res.success && res.materials) setMaterials(res.materials);
  };

  const filtered = materials.filter((r) => {
    const matchText =
      (r.name || "").toLowerCase().includes(search.toLowerCase()) ||
      (r.supplier || "").toLowerCase().includes(search.toLowerCase()) ||
      (r.reference || "").toLowerCase().includes(search.toLowerCase());
    const matchPay = paymentFilter === "All" || (r.paymentStatus || "Paid") === paymentFilter;
    return matchText && matchPay;
  });

  const totalPurchases = materials.reduce((acc, curr) => acc + (Number(curr.totalCost) ?? curr.quantity * curr.costPerUnit), 0);
  const totalPaid = materials.reduce((acc, curr) => acc + (Number(curr.amountPaid) || 0), 0);
  const totalCreditPayable = materials.reduce((acc, curr) => acc + (Number(curr.balanceDue) || 0), 0);

  const formTotalCost = Math.max(0, (Number(formState.quantity) || 0) * (Number(formState.costPerUnit) || 0));
  const formResolvedPaid =
    formState.paymentStatus === "Paid"
      ? formTotalCost
      : formState.paymentStatus === "Credit"
      ? 0
      : Math.min(formTotalCost, Math.max(0, Number(formState.amountPaid) || 0));
  const formBalanceDue = Math.max(0, Math.round((formTotalCost - formResolvedPaid) * 100) / 100);

  const handleOpenAdd = () => {
    setSelectedMat(null);
    setFormState({
      quantity: 0,
      costPerUnit: 0,
      paymentStatus: "Paid",
      amountPaid: 0,
      paymentMethod: "Transfer",
      dueDate: "",
      reference: "",
    });
    setModalType("add");
  };

  const handleOpenEdit = (mat: any) => {
    setSelectedMat(mat);
    setFormState({
      quantity: Number(mat.quantity) || 0,
      costPerUnit: Number(mat.costPerUnit) || 0,
      paymentStatus: (mat.paymentStatus === "Partial" || mat.paymentStatus === "Credit" ? mat.paymentStatus : "Paid"),
      amountPaid: Number(mat.amountPaid) || 0,
      paymentMethod: mat.paymentMethod || "Transfer",
      dueDate: mat.dueDate ? new Date(mat.dueDate).toISOString().split("T")[0] : "",
      reference: mat.reference || "",
    });
    setModalType("edit");
  };

  const handleOpenSettle = (mat: any) => {
    setSelectedMat(mat);
    setPayAmountInput(Number(mat.balanceDue) || 0);
    setPayMethodInput(mat.paymentMethod || "Transfer");
    setShowPayModal(true);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);
    const formData = new FormData(e.currentTarget);
    formData.set("paymentStatus", formState.paymentStatus);
    formData.set("amountPaid", String(formResolvedPaid));
    formData.set("paymentMethod", formState.paymentMethod);
    if (formState.dueDate) formData.set("dueDate", formState.dueDate);
    if (formState.reference) formData.set("reference", formState.reference);

    let res: any;
    if (modalType === "add") {
      res = await createRawMaterialAction(formData);
    } else {
      res = await updateRawMaterialAction(selectedMat.id, formData);
    }

    if (res.success) {
      setModalType(null);
      await loadMaterials();
    } else {
      alert(res.error);
    }
    setIsSubmitting(false);
  };

  const handleRecordSupplierPayment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedMat) return;
    setIsSubmitting(true);
    const res = await recordRawMaterialPaymentAction(selectedMat.id, payAmountInput, payMethodInput);
    if (res.success) {
      setShowPayModal(false);
      await loadMaterials();
    } else {
      alert(res.error);
    }
    setIsSubmitting(false);
  };

  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this raw material purchase?")) {
      const res = await deleteRawMaterialAction(id);
      if (res.success) loadMaterials();
      else alert(res.error || "Failed to delete raw material");
    }
  };

  return (
    <div style={{ animation: "fade-in 0.3s ease-out" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 className="page-title">Raw Materials &amp; Purchases</h1>
          <p className="page-subtitle">Record cash &amp; credit material purchases (IAS 2 Inventory &amp; Trade Payables)</p>
        </div>
        <button className="btn-accent" onClick={handleOpenAdd}>
          <Plus size={16} /> Record Material Purchase
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 20 }}>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>Total Purchases (IAS 2 Stock)</div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--color-text-primary)" }}>{formatNaira(totalPurchases)}</div>
        </div>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>Cash Paid to Suppliers</div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--color-success)" }}>{formatNaira(totalPaid)}</div>
        </div>
        <div className="card" style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "11.5px", color: "var(--color-text-muted)", textTransform: "uppercase", fontWeight: 600, marginBottom: 4 }}>Supplier Credit Payable (SOFP)</div>
          <div style={{ fontSize: "24px", fontWeight: 800, color: totalCreditPayable > 0 ? "var(--color-warning)" : "var(--color-text-muted)" }}>
            {formatNaira(totalCreditPayable)}
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: "14px 16px", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <div className="search-input-wrap" style={{ flex: 1, minWidth: 200 }}>
          <Search size={14} />
          <input className="input" placeholder="Search materials, supplier, or invoice ref..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="select" style={{ width: 170 }} value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as any)}>
          <option value="All">All Terms</option>
          <option value="Paid">Cash / Paid</option>
          <option value="Partial">Part-Payment</option>
          <option value="Credit">On Credit</option>
        </select>
      </div>

      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th>Material Name</th>
              <th>Stock</th>
              <th>Unit Cost</th>
              <th>Total Purchase</th>
              <th>Paid / Credit Due</th>
              <th>Supplier</th>
              <th>Date</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: "center", padding: "40px", color: "var(--color-text-muted)" }}>No materials found.</td></tr>
            ) : (
              filtered.map((mat) => (
                <tr key={mat.id}>
                  <td>
                    <div style={{ fontWeight: 600, color: "var(--color-text-primary)" }}>{mat.name}</div>
                    {mat.reference && <div style={{ fontSize: 11, color: "var(--color-text-muted)" }}>Ref: {mat.reference}</div>}
                  </td>
                  <td style={{ fontWeight: 700 }}>{mat.quantity} {mat.unit}</td>
                  <td style={{ fontWeight: 600 }}>{formatNaira(mat.costPerUnit)}</td>
                  <td style={{ fontWeight: 700 }}>{formatNaira(mat.totalCost ?? mat.quantity * mat.costPerUnit)}</td>
                  <td>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--color-success)" }}>Paid: {formatNaira(mat.amountPaid)}</div>
                    {mat.balanceDue > 0 && (
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--color-warning)" }}>
                        Credit Due: {formatNaira(mat.balanceDue)}
                      </div>
                    )}
                  </td>
                  <td style={{ color: "var(--color-text-secondary)" }}>{mat.supplier || "—"}</td>
                  <td style={{ color: "var(--color-text-muted)", fontSize: "12px" }}>{mat.date ? formatDate(mat.date) : ""}</td>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                      <span className={`badge ${mat.paymentStatus === "Paid" ? "badge-success" : mat.paymentStatus === "Partial" ? "badge-warning" : "badge-error"}`}>
                        {mat.paymentStatus || "Paid"}
                      </span>
                      <span className={`badge ${mat.status === "In Stock" ? "badge-muted" : mat.status === "Low Stock" ? "badge-warning" : "badge-error"}`}>
                        {mat.status}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      {mat.balanceDue > 0 && (
                        <button
                          className="btn-outline btn-sm"
                          style={{ fontSize: 11, padding: "4px 8px", color: "var(--color-success)" }}
                          onClick={() => handleOpenSettle(mat)}
                          title="Settle Supplier Credit"
                        >
                          <Banknote size={13} /> Pay Credit
                        </button>
                      )}
                      <button className="btn-ghost btn-sm" onClick={() => handleOpenEdit(mat)} title="Edit"><Edit size={14} /></button>
                      <button className="btn-ghost btn-sm" onClick={() => handleDelete(mat.id)} title="Delete" style={{ color: "var(--color-error)" }}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalType && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
          <div className="card" style={{ width: 520, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", padding: 24, background: "var(--color-surface-card)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ fontWeight: 700, fontSize: 18 }}>{modalType === "add" ? "Record Material Purchase" : "Edit Material Purchase"}</h3>
              <button className="btn-ghost" onClick={() => setModalType(null)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <label className="label">Material Name</label>
                <input name="name" className="input" defaultValue={modalType === "edit" ? selectedMat?.name : ""} placeholder="Full-Grain Leather / Rubber Soles" required />
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label className="label">Quantity Purchased</label>
                  <input
                    name="quantity"
                    className="input"
                    type="number"
                    step="0.01"
                    min="0"
                    value={formState.quantity}
                    onChange={(e) => setFormState({ ...formState, quantity: parseFloat(e.target.value) || 0 })}
                    required
                  />
                </div>
                <div style={{ width: 110 }}>
                  <label className="label">Unit</label>
                  <input name="unit" className="input" defaultValue={modalType === "edit" ? selectedMat?.unit : "sqft"} placeholder="sqft / pairs" required />
                </div>
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label className="label">Reorder Level</label>
                  <input name="reorderLevel" className="input" type="number" step="0.01" defaultValue={modalType === "edit" ? selectedMat?.reorderLevel : 10} required />
                </div>
                <div style={{ flex: 1 }}>
                  <label className="label">Cost per Unit (₦)</label>
                  <input
                    name="costPerUnit"
                    className="input"
                    type="number"
                    step="0.01"
                    min="0"
                    value={formState.costPerUnit}
                    onChange={(e) => setFormState({ ...formState, costPerUnit: parseFloat(e.target.value) || 0 })}
                    required
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label className="label">Supplier Name</label>
                  <input name="supplier" className="input" defaultValue={modalType === "edit" ? selectedMat?.supplier : ""} placeholder="Kano Tannery Ltd" />
                </div>
                <div style={{ flex: 1 }}>
                  <label className="label">Purchase Date</label>
                  <input
                    name="date"
                    className="input"
                    type="date"
                    defaultValue={
                      modalType === "edit" && selectedMat?.date
                        ? new Date(selectedMat.date).toISOString().split("T")[0]
                        : new Date().toISOString().split("T")[0]
                    }
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label className="label">Settlement Terms (IAS 1 / IFRS 9)</label>
                  <select
                    className="select"
                    value={formState.paymentStatus}
                    onChange={(e) => setFormState({ ...formState, paymentStatus: e.target.value as any })}
                  >
                    <option value="Paid">Cash / Paid in Full</option>
                    <option value="Partial">Part-Payment (Deposit)</option>
                    <option value="Credit">Credit Purchase (Trade Payable)</option>
                  </select>
                </div>
                <div>
                  <label className="label">Payment Method</label>
                  <select
                    className="select"
                    value={formState.paymentMethod}
                    onChange={(e) => setFormState({ ...formState, paymentMethod: e.target.value })}
                  >
                    <option value="Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="POS">POS / Card</option>
                  </select>
                </div>
              </div>

              {formState.paymentStatus === "Partial" && (
                <div>
                  <label className="label">Amount Paid Now (₦)</label>
                  <input
                    type="number"
                    min="0"
                    max={formTotalCost}
                    step="0.01"
                    className="input"
                    value={formState.amountPaid}
                    onChange={(e) => setFormState({ ...formState, amountPaid: parseFloat(e.target.value) || 0 })}
                  />
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label className="label">Invoice / Waybill Ref</label>
                  <input
                    className="input"
                    placeholder="INV-2026-001"
                    value={formState.reference}
                    onChange={(e) => setFormState({ ...formState, reference: e.target.value })}
                  />
                </div>
                {(formState.paymentStatus === "Credit" || formState.paymentStatus === "Partial") && (
                  <div>
                    <label className="label">Supplier Due Date</label>
                    <input
                      type="date"
                      className="input"
                      value={formState.dueDate}
                      onChange={(e) => setFormState({ ...formState, dueDate: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <div style={{ background: "var(--color-surface-warm)", padding: "10px 12px", borderRadius: 8, fontSize: 12.5 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Total Stock Cost (Dr Raw Materials — IAS 2):</span>
                  <strong>{formatNaira(formTotalCost)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                  <span style={{ color: "var(--color-success)" }}>Cr Cash / Bank Paid: {formatNaira(formResolvedPaid)}</span>
                  <span style={{ color: formBalanceDue > 0 ? "var(--color-warning)" : "var(--color-text-muted)", fontWeight: 700 }}>
                    Cr Trade Payables: {formatNaira(formBalanceDue)}
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn-outline" onClick={() => setModalType(null)}>Cancel</button>
                <button type="submit" className="btn-accent" disabled={isSubmitting}>{isSubmitting ? "Saving..." : "Save Purchase"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPayModal && selectedMat && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
          <div className="card" style={{ width: 420, maxWidth: "100%", padding: 24, background: "var(--color-surface-card)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ fontWeight: 700, fontSize: 17 }}>Settle Supplier Credit Payable</h3>
              <button className="btn-ghost" onClick={() => setShowPayModal(false)}><X size={18} /></button>
            </div>
            <p style={{ fontSize: 12.5, color: "var(--color-text-secondary)", marginBottom: 14 }}>
              {selectedMat.name} ({selectedMat.supplier || "Supplier"}) — Balance owed: <strong>{formatNaira(selectedMat.balanceDue)}</strong>
            </p>
            <form onSubmit={handleRecordSupplierPayment} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <label className="label">Payment Amount (₦)</label>
                <input
                  type="number"
                  min="0.01"
                  max={selectedMat.balanceDue}
                  step="0.01"
                  className="input"
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(parseFloat(e.target.value) || 0)}
                  required
                />
              </div>
              <div>
                <label className="label">Payment Method</label>
                <select className="select" value={payMethodInput} onChange={(e) => setPayMethodInput(e.target.value)}>
                  <option value="Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="POS">POS</option>
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn-outline" onClick={() => setShowPayModal(false)}>Cancel</button>
                <button type="submit" className="btn-accent" disabled={isSubmitting}>
                  {isSubmitting ? "Posting..." : "Confirm Supplier Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
