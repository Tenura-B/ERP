"use client";

import * as React from "react";
import {
  Building2,
  ClipboardCheck,
  Edit3,
  FileCheck2,
  Plus,
  ShoppingCart,
  Trash2,
  XCircle,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type {
  GoodsReceivedNote,
  PaymentMethod,
  PurchaseOrder,
  Supplier,
  SupplierInvoice,
  WarehouseZone,
} from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { ProductFormModal } from "@/features/products/product-form-modal";
import {
  getDistinctBrands,
  getDistinctCategories,
  loadCustomCategories,
  saveCustomCategory,
} from "@/lib/inventory-helpers";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

type PurchaseTab = "orders" | "grns" | "suppliers" | "invoices";

interface PoDraftLine {
  productId: string;
  casesOrdered: string;
  costPerCase: string;
}

function addLocalDaysIso(days: number): string {
  const now = new Date();
  return localTodayIso(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  );
}

export function PurchasesView() {
  const {
    state,
    hasPermission,
    createPurchaseOrder,
    receivePurchaseOrder,
    cancelPurchaseOrder,
    addSupplier,
    updateSupplier,
    recordSupplierPayment,
    saveProduct,
  } = useErp();

  const canWrite = hasPermission("purchases:write");
  const canPay = hasPermission("payments:write");
  const canCreateProduct = hasPermission("products:write");

  const [tab, setTab] = React.useState<PurchaseTab>("orders");
  const [poModalOpen, setPoModalOpen] = React.useState(false);
  const [quickProductOpen, setQuickProductOpen] = React.useState(false);
  const [customCategories, setCustomCategories] = React.useState<string[]>(() =>
    loadCustomCategories()
  );
  const [supModalOpen, setSupModalOpen] = React.useState(false);
  const [editingSupId, setEditingSupId] = React.useState<string | null>(null);
  const [receiveTarget, setReceiveTarget] = React.useState<PurchaseOrder | null>(
    null
  );
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyPoId, setBusyPoId] = React.useState<string | null>(null);

  // New PO form (empty initial values)
  const [poSupplierId, setPoSupplierId] = React.useState("");
  const [poExpectedDate, setPoExpectedDate] = React.useState("");
  const [poLines, setPoLines] = React.useState<PoDraftLine[]>([]);
  const [poNotes, setPoNotes] = React.useState("");

  // Receive GRN state
  const [grnZone, setGrnZone] = React.useState<WarehouseZone>(
    "Chilled Beverage Bay"
  );
  const [grnBatch, setGrnBatch] = React.useState("");
  const [grnExpiry, setGrnExpiry] = React.useState("");
  const [grnQtyMap, setGrnQtyMap] = React.useState<Record<string, string>>({});
  const [grnPaymentStatus, setGrnPaymentStatus] = React.useState<
    "Unpaid" | "Paid"
  >("Unpaid");
  const [grnPaymentMethod, setGrnPaymentMethod] = React.useState<
    "Cash" | "Bank Transfer" | "Cheque"
  >("Cash");
  const [grnPaymentRef, setGrnPaymentRef] = React.useState("");

  // Quick Pay Supplier Invoice state
  const [payInvoiceTarget, setPayInvoiceTarget] =
    React.useState<SupplierInvoice | null>(null);
  const [payMethod, setPayMethod] =
    React.useState<PaymentMethod>("Bank Transfer");
  const [payAmount, setPayAmount] = React.useState("");
  const [payRef, setPayRef] = React.useState("");

  // Supplier state (empty defaults)
  const [supCode, setSupCode] = React.useState("");
  const [supName, setSupName] = React.useState("");
  const [supCategory, setSupCategory] = React.useState("");
  const [supContact, setSupContact] = React.useState("");
  const [supPhone, setSupPhone] = React.useState("");
  const [supEmail, setSupEmail] = React.useState("");
  const [supAddress, setSupAddress] = React.useState("");
  const [supTerms, setSupTerms] = React.useState<"Cash" | "Net 15" | "Net 30">(
    "Net 30"
  );

  const activeProducts = React.useMemo(
    () => state.products.filter((p) => p.active !== false),
    [state.products]
  );

  const productBrands = React.useMemo(
    () => getDistinctBrands(state.products),
    [state.products]
  );

  const productCategories = React.useMemo(
    () => getDistinctCategories(state.products, customCategories),
    [state.products, customCategories]
  );

  const handleAddProductCategory = (cat: string) => {
    setCustomCategories(saveCustomCategory(cat));
  };

  const poEstimatedTotal = poLines.reduce(
    (sum, line) =>
      sum + (Number(line.casesOrdered) || 0) * (Number(line.costPerCase) || 0),
    0
  );

  const totalPayables = state.suppliers.reduce(
    (s, sup) => s + sup.outstandingPayable,
    0
  );

  const nextSupplierCode = () => {
    const maxNum = state.suppliers.reduce((max, s) => {
      const m = /^SUP-(\d+)$/.exec(s.code);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    return `SUP-${String(maxNum + 1).padStart(3, "0")}`;
  };

  const openNewPoModal = () => {
    setFormError(null);
    setPoSupplierId("");
    setPoExpectedDate(addLocalDaysIso(3));
    setPoLines([{ productId: "", casesOrdered: "", costPerCase: "" }]);
    setPoNotes("");
    setPoModalOpen(true);
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    setFormError(null);
    setGrnZone("Chilled Beverage Bay");
    setGrnBatch(`LOT-${po.poNumber.slice(-3)}-${new Date().getMonth() + 1}`);
    setGrnExpiry(addLocalDaysIso(180));
    const sup = state.suppliers.find((s) => s.id === po.supplierId);
    setGrnPaymentStatus(
      canPay && sup?.paymentTerms === "Cash" ? "Paid" : "Unpaid"
    );
    setGrnPaymentMethod("Cash");
    setGrnPaymentRef("");
    const nextQty: Record<string, string> = {};
    for (const item of po.items) {
      const remaining = Math.max(0, item.casesOrdered - item.casesReceived);
      if (remaining > 0) nextQty[item.productId] = String(remaining);
    }
    setGrnQtyMap(nextQty);
    setReceiveTarget(po);
  };

  const openNewSupplierModal = () => {
    setFormError(null);
    setEditingSupId(null);
    setSupCode(nextSupplierCode());
    setSupName("");
    setSupCategory("");
    setSupContact("");
    setSupPhone("");
    setSupEmail("");
    setSupAddress("");
    setSupTerms("Net 30");
    setSupModalOpen(true);
  };

  const openEditSupplierModal = (s: Supplier) => {
    setFormError(null);
    setEditingSupId(s.id);
    setSupCode(s.code);
    setSupName(s.name);
    setSupCategory(s.category);
    setSupContact(s.contactName);
    setSupPhone(s.phone);
    setSupEmail(s.email);
    setSupAddress(s.address);
    setSupTerms(s.paymentTerms);
    setSupModalOpen(true);
  };

  const poColumns: ColumnDef<PurchaseOrder>[] = [
    {
      key: "po",
      header: "PO Number",
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">{r.poNumber}</p>
          <p className="text-[11px] text-slate-400">
            Ordered {formatDate(r.orderDate)}
          </p>
        </div>
      ),
    },
    {
      key: "supplier",
      header: "Supplier",
      cell: (r) => {
        const sup = state.suppliers.find((s) => s.id === r.supplierId);
        return (
          <span className="font-medium text-slate-800">
            {sup?.name ?? r.supplierId}
          </span>
        );
      },
    },
    {
      key: "items",
      header: "Items Summary",
      cell: (r) => (
        <span className="text-slate-600">
          {r.items
            .map((it) => {
              const p = state.products.find((x) => x.id === it.productId);
              return `${it.casesOrdered} cs ${p?.name ?? ""}`;
            })
            .join(", ")}
        </span>
      ),
    },
    {
      key: "expected",
      header: "Expected",
      cell: (r) => formatDate(r.expectedDate),
    },
    {
      key: "total",
      header: "Amount",
      align: "right",
      sortValue: (r) => r.totalAmount,
      cell: (r) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(r.totalAmount)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (r) => r.status,
      cell: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (r) => {
        if (!canWrite) return null;
        if (r.status === "Received" || r.status === "Cancelled") {
          return <span className="text-[11px] text-slate-400">{r.status}</span>;
        }
        const canCancel = r.items.every((i) => i.casesReceived === 0);
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="emerald"
              disabled={busyPoId === r.id}
              onClick={() => openReceiveModal(r)}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Receive GRN
            </Button>
            {canCancel && (
              <Button
                size="sm"
                variant="outline"
                disabled={busyPoId === r.id}
                onClick={async () => {
                  setBusyPoId(r.id);
                  try {
                    setFeedback(await cancelPurchaseOrder(r.id));
                  } finally {
                    setBusyPoId(null);
                  }
                }}
              >
                <XCircle className="h-3.5 w-3.5 text-rose-500" />
                Cancel
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const grnColumns: ColumnDef<GoodsReceivedNote>[] = [
    {
      key: "grn",
      header: "GRN #",
      cell: (g) => (
        <span className="font-mono font-semibold text-slate-900">
          {g.grnNumber}
        </span>
      ),
    },
    {
      key: "supplier",
      header: "Supplier",
      cell: (g) =>
        state.suppliers.find((s) => s.id === g.supplierId)?.name ?? g.supplierId,
    },
    {
      key: "date",
      header: "Received Date",
      cell: (g) => formatDate(g.receivedDate),
    },
    {
      key: "items",
      header: "Batches Received",
      cell: (g) =>
        g.items
          .map((i) => {
            const p = state.products.find((x) => x.id === i.productId);
            return `${i.casesReceived} cs ${p?.name ?? ""} (${i.batchNumber})`;
          })
          .join(", "),
    },
    {
      key: "by",
      header: "Received By",
      cell: (g) => g.receivedBy,
    },
  ];

  const supplierColumns: ColumnDef<Supplier>[] = [
    {
      key: "name",
      header: "Supplier",
      cell: (s) => (
        <div>
          <p className="font-semibold text-slate-900">{s.name}</p>
          <p className="text-[11px] text-slate-500">
            {s.code} · {s.category}
          </p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact",
      cell: (s) => (
        <div>
          <p className="text-slate-800">{s.contactName}</p>
          <p className="text-[11px] text-slate-500">{s.phone}</p>
        </div>
      ),
    },
    {
      key: "terms",
      header: "Terms",
      cell: (s) => <StatusBadge status={s.paymentTerms} />,
    },
    {
      key: "payable",
      header: "Outstanding Payable",
      align: "right",
      sortValue: (s) => s.outstandingPayable,
      cell: (s) => (
        <span className="font-semibold text-amber-700 tabular-nums">
          {formatCurrency(s.outstandingPayable)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (s) =>
        canWrite ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditSupplierModal(s)}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </Button>
        ) : null,
    },
  ];

  const supplierInvoiceColumns: ColumnDef<SupplierInvoice>[] = [
    {
      key: "inv",
      header: "Supplier Invoice",
      cell: (i) => (
        <span className="font-mono font-semibold text-slate-900">
          {i.invoiceNumber}
        </span>
      ),
    },
    {
      key: "sup",
      header: "Supplier",
      cell: (i) =>
        state.suppliers.find((s) => s.id === i.supplierId)?.name ?? i.supplierId,
    },
    {
      key: "due",
      header: "Due Date",
      cell: (i) => formatDate(i.dueDate),
    },
    {
      key: "total",
      header: "Total / Balance",
      align: "right",
      cell: (i) => (
        <div className="tabular-nums text-right">
          <p className="font-semibold text-slate-900">
            {formatCurrency(i.totalAmount)}
          </p>
          <p className="text-[11px] text-slate-500">
            Due: {formatCurrency(i.totalAmount - i.paidAmount)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (i) => <StatusBadge status={i.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (i) =>
        canPay && i.totalAmount > i.paidAmount ? (
          <Button
            size="sm"
            variant="emerald"
            onClick={() => {
              setFormError(null);
              setPayInvoiceTarget(i);
              setPayMethod("Bank Transfer");
              setPayAmount(String(Math.max(0, i.totalAmount - i.paidAmount)));
              setPayRef("");
            }}
          >
            Pay Now
          </Button>
        ) : null,
    },
  ];

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!poSupplierId) {
      setFormError("Please select a supplier.");
      return;
    }
    const validItems = poLines
      .filter((l) => l.productId && Number(l.casesOrdered) > 0)
      .map((l) => ({
        productId: l.productId,
        casesOrdered: Math.trunc(Number(l.casesOrdered)),
        costPerCase: Math.max(0, Number(l.costPerCase) || 0),
      }));
    if (validItems.length === 0 || poLines.some((l) => !l.productId)) {
      setFormError("Select a product and positive case quantity on all lines.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createPurchaseOrder({
        supplierId: poSupplierId,
        expectedDate: poExpectedDate,
        notes: poNotes,
        items: validItems,
      });
      if (res.ok) {
        setFeedback(res);
        setPoModalOpen(false);
        setPoNotes("");
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceiveGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveTarget) return;
    setFormError(null);

    const itemsToReceive = receiveTarget.items
      .filter((i) => i.casesOrdered > i.casesReceived)
      .map((i, idx) => {
        const remaining = i.casesOrdered - i.casesReceived;
        const casesReceived = Math.min(
          remaining,
          Math.max(0, Math.trunc(Number(grnQtyMap[i.productId]) || 0))
        );
        return {
          productId: i.productId,
          casesReceived,
          batchNumber:
            idx === 0 ? grnBatch.trim() : `${grnBatch.trim()}-${idx + 1}`,
          expiryDate: grnExpiry,
        };
      })
      .filter((x) => x.casesReceived > 0);

    if (itemsToReceive.length === 0) {
      setFormError("Enter a positive case quantity for at least one line.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await receivePurchaseOrder({
        poId: receiveTarget.id,
        warehouseZone: grnZone,
        paymentStatus: canPay ? grnPaymentStatus : "Unpaid",
        paymentMethod: grnPaymentStatus === "Paid" ? grnPaymentMethod : undefined,
        paymentReference:
          grnPaymentStatus === "Paid" && grnPaymentRef.trim()
            ? grnPaymentRef.trim()
            : undefined,
        items: itemsToReceive,
      });
      if (res.ok) {
        setFeedback(res);
        setReceiveTarget(null);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!supName.trim() || !supContact.trim() || !supPhone.trim()) {
      setFormError("Company name, contact person, and phone are required.");
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        code: supCode.trim() || nextSupplierCode(),
        name: supName.trim(),
        category: supCategory.trim() || "Beverage Supplier",
        contactName: supContact.trim(),
        phone: supPhone.trim(),
        email: supEmail.trim(),
        address: supAddress.trim() || "Central Supplier Registry",
        paymentTerms: supTerms,
      };
      const res = editingSupId
        ? await updateSupplier(editingSupId, payload)
        : await addSupplier(payload);
      if (res.ok) {
        setFeedback(res);
        setSupModalOpen(false);
        setEditingSupId(null);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Management"
        description="Manage beverage suppliers, purchase orders, Goods Received Notes (GRN), and supplier invoices."
        actions={
          canWrite ? (
            <>
              <Button variant="outline" onClick={openNewSupplierModal}>
                <Building2 className="h-4 w-4" />
                Add Supplier
              </Button>
              <Button onClick={openNewPoModal}>
                <Plus className="h-4 w-4" />
                New Purchase Order
              </Button>
            </>
          ) : undefined
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Open Purchase Orders"
          value={String(
            state.purchaseOrders.filter(
              (p) => p.status !== "Received" && p.status !== "Cancelled"
            ).length
          )}
          sublabel="Awaiting central warehouse receiving"
          icon={ShoppingCart}
          tone="navy"
        />
        <KpiCard
          title="Goods Received Notes"
          value={String(state.grns.length)}
          sublabel="Verified warehouse stock receipts"
          icon={FileCheck2}
          tone="emerald"
        />
        <KpiCard
          title="Supplier Payables (AP)"
          value={formatCurrency(totalPayables)}
          sublabel={`Across ${state.suppliers.length} suppliers`}
          icon={Building2}
          tone="amber"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "orders", label: "Purchase Orders", count: state.purchaseOrders.length },
              { id: "grns", label: "Goods Received (GRN)", count: state.grns.length },
              { id: "suppliers", label: "Suppliers", count: state.suppliers.length },
              { id: "invoices", label: "Supplier Invoices", count: state.supplierInvoices.length },
            ]}
          />

          {tab === "orders" && (
            <DataTable
              data={state.purchaseOrders}
              columns={poColumns}
              keyExtractor={(r) => r.id}
            />
          )}
          {tab === "grns" && (
            <DataTable
              data={state.grns}
              columns={grnColumns}
              keyExtractor={(r) => r.id}
            />
          )}
          {tab === "suppliers" && (
            <DataTable
              data={state.suppliers}
              columns={supplierColumns}
              keyExtractor={(r) => r.id}
            />
          )}
          {tab === "invoices" && (
            <DataTable
              data={state.supplierInvoices}
              columns={supplierInvoiceColumns}
              keyExtractor={(r) => r.id}
            />
          )}
        </CardContent>
      </Card>

      {/* New PO Modal */}
      <Modal
        open={poModalOpen && !quickProductOpen}
        onClose={() => setPoModalOpen(false)}
        title="Create Purchase Order"
        description="Select existing products from Product Master (each SKU stays permanent across purchases)."
        size="xl"
      >
        <form onSubmit={handleCreatePo} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Supplier *</Label>
              <Select
                required
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
              >
                <option value="">Select supplier...</option>
                {state.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.paymentTerms})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Expected Delivery Date</Label>
              <Input
                type="date"
                value={poExpectedDate}
                onChange={(e) => setPoExpectedDate(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="mb-0">Order Line Items</Label>
              <div className="flex items-center gap-2">
                {canCreateProduct && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setQuickProductOpen(true)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Product in Master
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setPoLines((prev) => [
                      ...prev,
                      { productId: "", casesOrdered: "", costPerCase: "" },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Line
                </Button>
              </div>
            </div>

            {poLines.map((line, idx) => {
              const selectedProd = state.products.find(
                (p) => p.id === line.productId
              );
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 p-2.5"
                >
                  <div className="col-span-12 sm:col-span-5">
                    <Label>Product *</Label>
                    <Select
                      required
                      value={line.productId}
                      onChange={(e) => {
                        const prodId = e.target.value;
                        const prod = state.products.find((p) => p.id === prodId);
                        const defCost = prod
                          ? String(
                              Math.round(
                                prod.purchasePricePerBottle * prod.bottlesPerCase
                              )
                            )
                          : "";
                        setPoLines((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, productId: prodId, costPerCase: defCost }
                              : x
                          )
                        );
                      }}
                    >
                      <option value="">Select beverage SKU...</option>
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.sku} ({p.bottlesPerCase} btl/cs)
                        </option>
                      ))}
                    </Select>
                    {selectedProd && (
                      <p className="mt-1 font-mono text-[10px] text-slate-500">
                        SKU: {selectedProd.sku} · Barcode: {selectedProd.barcode}
                      </p>
                    )}
                  </div>
                <div className="col-span-5 sm:col-span-3">
                  <Label>Cases *</Label>
                  <Input
                    type="number"
                    min={1}
                    required
                    placeholder="e.g. 25"
                    value={line.casesOrdered}
                    onChange={(e) =>
                      setPoLines((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, casesOrdered: e.target.value } : x
                        )
                      )
                    }
                  />
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <Label>Cost / Case *</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    placeholder="0"
                    value={line.costPerCase}
                    onChange={(e) =>
                      setPoLines((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, costPerCase: e.target.value } : x
                        )
                      )
                    }
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                  {poLines.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setPoLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
              );
            })}
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between text-xs">
            <span className="text-slate-600">Estimated PO Total</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {formatCurrency(poEstimatedTotal)}
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPoModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Issuing..." : "Issue Purchase Order"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Receive GRN Modal */}
      <Modal
        open={Boolean(receiveTarget)}
        onClose={() => setReceiveTarget(null)}
        title={`Post Goods Received Note — ${receiveTarget?.poNumber ?? ""}`}
        description="Creates inventory batches with expiry dates, updates central warehouse stock, and posts supplier payable."
      >
        <form onSubmit={handleReceiveGrn} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Warehouse Storage Zone</Label>
              <Select
                value={grnZone}
                onChange={(e) => setGrnZone(e.target.value as WarehouseZone)}
              >
                <option value="Chilled Beverage Bay">Chilled Beverage Bay</option>
                <option value="Ambient High-Bay">Ambient High-Bay</option>
                <option value="Water & Juice Rack">Water & Juice Rack</option>
              </Select>
            </div>
            <div>
              <Label>Batch Number *</Label>
              <Input
                required
                value={grnBatch}
                onChange={(e) => setGrnBatch(e.target.value)}
              />
            </div>
            <div>
              <Label>Batch Expiry Date *</Label>
              <Input
                type="date"
                required
                value={grnExpiry}
                onChange={(e) => setGrnExpiry(e.target.value)}
              />
            </div>
          </div>

          {receiveTarget && (
            <div className="space-y-2">
              <Label className="mb-0">Cases to Receive (Partial or Full)</Label>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {receiveTarget.items
                  .filter((i) => i.casesOrdered > i.casesReceived)
                  .map((item) => {
                    const prod = state.products.find(
                      (p) => p.id === item.productId
                    );
                    const remaining = item.casesOrdered - item.casesReceived;
                    return (
                      <div
                        key={item.productId}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {prod?.name ?? item.productId}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Ordered: {item.casesOrdered} cs · Already received:{" "}
                            {item.casesReceived} cs · Remaining: {remaining} cs
                          </p>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          max={remaining}
                          value={grnQtyMap[item.productId] ?? ""}
                          onChange={(e) =>
                            setGrnQtyMap((prev) => ({
                              ...prev,
                              [item.productId]: e.target.value,
                            }))
                          }
                          className="w-24 text-right tabular-nums"
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {canPay && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label>Supplier Invoice Payment</Label>
                  <Select
                    value={grnPaymentStatus}
                    onChange={(e) =>
                      setGrnPaymentStatus(e.target.value as "Unpaid" | "Paid")
                    }
                  >
                    <option value="Unpaid">Unpaid (Pay Later / AP)</option>
                    <option value="Paid">Paid Now at Receiving</option>
                  </Select>
                </div>
                {grnPaymentStatus === "Paid" && (
                  <div>
                    <Label>Payment Method</Label>
                    <Select
                      value={grnPaymentMethod}
                      onChange={(e) =>
                        setGrnPaymentMethod(
                          e.target.value as "Cash" | "Bank Transfer" | "Cheque"
                        )
                      }
                    >
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                    </Select>
                  </div>
                )}
              </div>
              {grnPaymentStatus === "Paid" && (
                <div>
                  <Label>Payment Reference (Optional)</Label>
                  <Input
                    placeholder="Cash voucher / transfer reference"
                    value={grnPaymentRef}
                    onChange={(e) => setGrnPaymentRef(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReceiveTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={submitting}>
              {submitting ? "Posting GRN..." : "Confirm & Receive into Inventory"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Supplier Modal */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title={
          editingSupId
            ? "Edit Beverage Supplier"
            : "Register Beverage Supplier"
        }
      >
        <form onSubmit={handleSaveSupplier} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Supplier Code *</Label>
              <Input
                required
                value={supCode}
                onChange={(e) => setSupCode(e.target.value)}
              />
            </div>
            <div>
              <Label>Company Name *</Label>
              <Input
                required
                placeholder="e.g. Ceylon Beverage Bottlers"
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
              />
            </div>
            <div>
              <Label>Category</Label>
              <Input
                placeholder="e.g. Soft Drinks & Water"
                value={supCategory}
                onChange={(e) => setSupCategory(e.target.value)}
              />
            </div>
            <div>
              <Label>Contact Person *</Label>
              <Input
                required
                placeholder="Account manager name"
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
              />
            </div>
            <div>
              <Label>Phone *</Label>
              <Input
                required
                placeholder="+94..."
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                placeholder="orders@supplier.lk"
                value={supEmail}
                onChange={(e) => setSupEmail(e.target.value)}
              />
            </div>
            <div>
              <Label>Payment Terms</Label>
              <Select
                value={supTerms}
                onChange={(e) =>
                  setSupTerms(e.target.value as "Cash" | "Net 15" | "Net 30")
                }
              >
                <option value="Cash">Cash</option>
                <option value="Net 15">Net 15</option>
                <option value="Net 30">Net 30</option>
              </Select>
            </div>
            <div>
              <Label>Address</Label>
              <Input
                placeholder="Warehouse or office address"
                value={supAddress}
                onChange={(e) => setSupAddress(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSupModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingSupId
                  ? "Save Changes"
                  : "Save Supplier"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Pay Supplier Invoice Modal */}
      <Modal
        open={Boolean(payInvoiceTarget)}
        onClose={() => setPayInvoiceTarget(null)}
        title={`Pay Supplier Invoice — ${payInvoiceTarget?.invoiceNumber ?? ""}`}
        description="Settle this supplier invoice directly and update Accounts Payable."
      >
        {payInvoiceTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setFormError(null);
              const maxDue = Math.max(
                0,
                payInvoiceTarget.totalAmount - payInvoiceTarget.paidAmount
              );
              const amt = Number(payAmount) || 0;
              if (amt <= 0 || amt > maxDue + 0.01) {
                setFormError(
                  `Amount must be between LKR 1 and LKR ${maxDue.toLocaleString()}.`
                );
                return;
              }
              setSubmitting(true);
              try {
                const res = await recordSupplierPayment({
                  supplierId: payInvoiceTarget.supplierId,
                  supplierInvoiceId: payInvoiceTarget.id,
                  method: payMethod,
                  amount: amt,
                  reference: payRef.trim() || undefined,
                });
                if (res.ok) {
                  setFeedback(res);
                  setPayInvoiceTarget(null);
                } else {
                  setFormError(res.message);
                }
              } finally {
                setSubmitting(false);
              }
            }}
            className="space-y-4"
          >
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {formError}
              </div>
            )}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <p>
                <strong>Supplier:</strong>{" "}
                {state.suppliers.find(
                  (s) => s.id === payInvoiceTarget.supplierId
                )?.name ?? payInvoiceTarget.supplierId}
              </p>
              <p>
                <strong>Balance Due:</strong>{" "}
                <span className="font-bold text-rose-700 tabular-nums">
                  {formatCurrency(
                    Math.max(
                      0,
                      payInvoiceTarget.totalAmount - payInvoiceTarget.paidAmount
                    )
                  )}
                </span>
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Method</Label>
                <Select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Cash">Cash</option>
                </Select>
              </div>
              <div>
                <Label>Amount (LKR) *</Label>
                <Input
                  type="number"
                  min={1}
                  max={
                    Math.max(
                      0,
                      payInvoiceTarget.totalAmount - payInvoiceTarget.paidAmount
                    ) || undefined
                  }
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Reference</Label>
              <Input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Transfer / cheque reference"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPayInvoiceTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="emerald" disabled={submitting}>
                {submitting ? "Paying..." : "Pay Supplier Invoice"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <ProductFormModal
        open={quickProductOpen}
        initialProduct={null}
        categories={productCategories}
        existingBrands={productBrands}
        customers={state.customers}
        onAddCategory={handleAddProductCategory}
        onClose={() => setQuickProductOpen(false)}
        onSave={saveProduct}
        onSaved={(msg, created) => {
          setFeedback({ ok: true, message: msg });
          if (created) {
            const defCost = String(
              Math.round(created.purchasePricePerBottle * created.bottlesPerCase)
            );
            setPoLines((prev) => {
              const emptyIdx = prev.findIndex((line) => !line.productId);
              if (emptyIdx !== -1) {
                return prev.map((line, i) =>
                  i === emptyIdx
                    ? { ...line, productId: created.id, costPerCase: defCost }
                    : line
                );
              }
              return [
                ...prev,
                { productId: created.id, casesOrdered: "", costPerCase: defCost },
              ];
            });
          }
        }}
      />
    </div>
  );
}
