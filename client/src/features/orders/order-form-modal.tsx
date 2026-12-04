"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  MapPin,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type {
  Customer,
  OrderLineItem,
  PackagingUnit,
  SalesOrder,
} from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import {
  getPackagingBottlesPerUnit,
  resolvePackagingUnitPrice,
} from "@/lib/inventory-helpers";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

interface OrderFormModalProps {
  open: boolean;
  editingOrder: SalesOrder | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const PACKAGING_UNITS: PackagingUnit[] = ["Case", "Carton", "Pack", "Bottle"];

export function OrderFormModal({
  open,
  editingOrder,
  onClose,
  onSuccess,
}: OrderFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingOrder
          ? `Edit ${editingOrder.orderNumber}`
          : "Create Beverage Order / Quotation"
      }
      description="Live FEFO batch availability, multi-unit packaging conversions, customer contract pricing, and credit exposure control."
      size="2xl"
    >
      {open && (
        <OrderFormContent
          key={editingOrder?.id ?? "new-order"}
          editingOrder={editingOrder}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function OrderFormContent({
  editingOrder,
  onClose,
  onSuccess,
}: Omit<OrderFormModalProps, "open">) {
  const {
    state,
    activeUser,
    hasPermission,
    getProductStock,
    createOrder,
    updateOrder,
    addCustomer,
  } = useErp();

  const canAddCustomer = hasPermission("customers:write");
  const allowHighDiscount =
    activeUser.role === "Admin" || hasPermission("orders:high_discount");

  const initCustomer = editingOrder
    ? state.customers.find((c) => c.id === editingOrder.customerId)
    : undefined;
  const today = localTodayIso();

  const [orderType, setOrderType] = React.useState<"Sales Order" | "Quotation">(
    editingOrder?.orderType ?? "Sales Order"
  );
  const [initialStatus, setInitialStatus] = React.useState<
    "Confirmed" | "Pending Confirmation" | "Draft"
  >("Confirmed");
  const [customerId, setCustomerId] = React.useState(
    editingOrder?.customerId ?? ""
  );
  const [orderDate, setOrderDate] = React.useState(
    editingOrder?.orderDate ?? today
  );
  const [deliveryDate, setDeliveryDate] = React.useState(
    editingOrder?.deliveryDate ?? today
  );
  const [paymentType, setPaymentType] = React.useState<"Cash" | "Credit">(
    editingOrder?.paymentType ?? "Credit"
  );
  const [warehouseName, setWarehouseName] = React.useState(
    editingOrder?.warehouseName ?? state.settings.warehouseName
  );
  const [warehouseZone, setWarehouseZone] = React.useState(
    editingOrder?.warehouseZone ?? ""
  );
  const [salesRepId, setSalesRepId] = React.useState(
    editingOrder?.salesRepId ?? activeUser.id ?? ""
  );
  const [billingAddress, setBillingAddress] = React.useState(
    editingOrder?.billingAddressSnapshot ?? initCustomer?.billingAddress ?? ""
  );
  const [deliveryAddress, setDeliveryAddress] = React.useState(
    editingOrder?.deliveryAddressSnapshot ?? initCustomer?.deliveryAddress ?? ""
  );
  const [orderDiscountType, setOrderDiscountType] = React.useState<
    "percent" | "amount"
  >(editingOrder?.orderDiscountType ?? "percent");
  const [orderDiscountValue, setOrderDiscountValue] = React.useState(
    String(editingOrder?.orderDiscountValue ?? 0)
  );
  const [deliveryCharge, setDeliveryCharge] = React.useState(
    String(editingOrder?.deliveryCharge ?? 0)
  );
  const [advancePaymentAmount, setAdvancePaymentAmount] = React.useState(
    String(editingOrder?.advancePaymentAmount ?? 0)
  );
  const [notes, setNotes] = React.useState(editingOrder?.notes ?? "");
  const [internalNotes, setInternalNotes] = React.useState(
    editingOrder?.internalNotes ?? ""
  );
  const [lines, setLines] = React.useState<OrderLineItem[]>(() =>
    editingOrder
      ? editingOrder.items.map((it) => ({
          productId: it.productId,
          unit: it.unit,
          quantity: it.quantity,
          deliveredQty: it.deliveredQty,
          unitPrice: it.unitPrice,
          discountPct: it.discountPct,
        }))
      : [
          {
            productId: "",
            unit: "Case",
            quantity: 1,
            deliveredQty: 0,
            unitPrice: 0,
            discountPct: 0,
          },
        ]
  );
  const [quickSearch, setQuickSearch] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Quick Add Customer state
  const [showNewCustomer, setShowNewCustomer] = React.useState(false);
  const [newCustName, setNewCustName] = React.useState("");
  const [newCustPhone, setNewCustPhone] = React.useState("");
  const [newCustCategory, setNewCustCategory] = React.useState<
    Customer["category"]
  >("Grocery Shop");
  const [newCustAddress, setNewCustAddress] = React.useState("");
  const [newCustTerms, setNewCustTerms] =
    React.useState<Customer["paymentTerms"]>("Net 15");
  const [newCustLimit, setNewCustLimit] = React.useState("100000");
  const [creatingCustomer, setCreatingCustomer] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);
  // Set by the "Save & Checkout" button so a successful save opens POS checkout.
  const checkoutAfterSaveRef = React.useRef(false);
  const router = useRouter();

  const selectableCustomers = React.useMemo(
    () =>
      state.customers.filter(
        (c) => c.active !== false && c.category !== "Walk-In Retail"
      ),
    [state.customers]
  );

  const activeProducts = React.useMemo(
    () => state.products.filter((p) => p.active !== false),
    [state.products]
  );

  const salesReps = React.useMemo(() => {
    const reps = state.salesReps ?? [];
    if (reps.length > 0) return reps;
    if (activeUser.id) {
      return [
        { id: activeUser.id, name: activeUser.name, role: activeUser.role },
      ];
    }
    return [];
  }, [state.salesReps, activeUser]);

  const selectedCustomer = state.customers.find((c) => c.id === customerId);
  // Anyone may enter up to the hard 50% ceiling; discounts beyond the rep's own
  // authority are accepted but routed to Pending Approval by the server.
  const maxDiscountCap = 50;
  const repDiscountLimit = allowHighDiscount
    ? 50
    : Math.max(selectedCustomer?.customDiscountPct ?? 0, 15);

  const computeUnitPrice = React.useCallback(
    (prodId: string, unit: PackagingUnit, custId: string) => {
      const prod = state.products.find((p) => p.id === prodId);
      if (!prod) return 0;
      return resolvePackagingUnitPrice(prod, unit, custId);
    },
    [state.products]
  );

  const getZoneStockInfo = React.useCallback(
    (productId: string) => {
      if (!warehouseZone) {
        const s = getProductStock(productId);
        return {
          availableBottles: s.availableBottles,
          earliestExpiry: s.earliestExpiry,
          nextBatchNumber:
            state.batches
              .filter(
                (b) =>
                  b.productId === productId &&
                  b.warehouseZone !== "Quarantine Zone" &&
                  b.onHandBottles - b.reservedBottles > 0
              )
              .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0]
              ?.batchNumber ?? null,
        };
      }
      const zoneBatches = state.batches
        .filter(
          (b) =>
            b.productId === productId &&
            b.warehouseZone === warehouseZone &&
            b.onHandBottles - b.reservedBottles > 0
        )
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      return {
        availableBottles: zoneBatches.reduce(
          (s, b) => s + Math.max(0, b.onHandBottles - b.reservedBottles),
          0
        ),
        earliestExpiry: zoneBatches[0]?.expiryDate ?? null,
        nextBatchNumber: zoneBatches[0]?.batchNumber ?? null,
      };
    },
    [getProductStock, state.batches, warehouseZone]
  );

  const handleCustomerChange = (cid: string) => {
    setCustomerId(cid);
    const cust = state.customers.find((c) => c.id === cid);
    if (cust) {
      setBillingAddress(cust.billingAddress);
      setDeliveryAddress(cust.deliveryAddress);
      setPaymentType(cust.paymentTerms === "Cash" ? "Cash" : "Credit");
      setLines((prev) =>
        prev.map((l) => ({
          ...l,
          unitPrice: computeUnitPrice(l.productId, l.unit, cid),
          discountPct: cust.customDiscountPct ?? 0,
        }))
      );
    }
  };

  const handleCreateQuickCustomer = async () => {
    if (!newCustName.trim() || !newCustPhone.trim() || !newCustAddress.trim()) {
      setFormError("Enter customer name, phone, and address to quick-add.");
      return;
    }
    setCreatingCustomer(true);
    setFormError(null);
    try {
      const code = `CUS-${String(state.customers.length + 101)}`;
      const res = await addCustomer({
        code,
        name: newCustName.trim(),
        category: newCustCategory,
        contactPerson: newCustName.trim(),
        phone: newCustPhone.trim(),
        email: "",
        billingAddress: newCustAddress.trim(),
        deliveryAddress: newCustAddress.trim(),
        paymentTerms: newCustTerms,
        creditLimit: Math.max(0, Number(newCustLimit) || 0),
        customDiscountPct: 0,
        active: true,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      const created = res.data as Customer | undefined;
      if (created?.id) {
        handleCustomerChange(created.id);
      }
      setShowNewCustomer(false);
      setNewCustName("");
      setNewCustPhone("");
      setNewCustAddress("");
    } finally {
      setCreatingCustomer(false);
    }
  };

  const addLine = (productId = "") => {
    setLines((prev) => [
      ...prev,
      {
        productId,
        unit: "Case",
        quantity: 1,
        deliveredQty: 0,
        unitPrice: productId
          ? computeUnitPrice(productId, "Case", customerId)
          : 0,
        discountPct: selectedCustomer?.customDiscountPct ?? 0,
      },
    ]);
  };

  const updateLine = (idx: number, patch: Partial<OrderLineItem>) => {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.productId !== undefined || patch.unit !== undefined) {
          next.unitPrice = computeUnitPrice(
            next.productId,
            next.unit,
            customerId
          );
        }
        return next;
      })
    );
  };

  const quickFilteredProducts = React.useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    return activeProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [activeProducts, quickSearch]);

  const handleQuickAddProduct = (prodId: string) => {
    const existingEmptyIdx = lines.findIndex((l) => !l.productId);
    if (existingEmptyIdx >= 0) {
      updateLine(existingEmptyIdx, { productId: prodId, unit: "Case", quantity: 1 });
    } else {
      addLine(prodId);
    }
    setQuickSearch("");
  };

  // Exact minor-unit summary calculations matching backend
  const taxRatePct = state.settings.taxRatePct ?? 0;
  const grossSubtotalCents = lines.reduce(
    (s, l) => s + l.quantity * Math.round(l.unitPrice * 100),
    0
  );
  const itemDiscountsCents = lines.reduce((s, l) => {
    const g = l.quantity * Math.round(l.unitPrice * 100);
    return s + Math.round((g * l.discountPct) / 100);
  }, 0);
  const afterItemNetCents = Math.max(0, grossSubtotalCents - itemDiscountsCents);
  const rawOrderDisc = Math.max(0, Number(orderDiscountValue) || 0);
  const extraOrderDiscCents =
    orderDiscountType === "amount"
      ? Math.min(afterItemNetCents, Math.round(rawOrderDisc * 100))
      : Math.round((afterItemNetCents * Math.min(50, rawOrderDisc)) / 100);
  const taxableCents = Math.max(0, afterItemNetCents - extraOrderDiscCents);
  const taxCents = Math.round((taxableCents * taxRatePct) / 100);
  const deliveryChargeCents = Math.max(
    0,
    Math.round((Number(deliveryCharge) || 0) * 100)
  );
  const grandTotalCents = taxableCents + taxCents + deliveryChargeCents;
  // Mirrors the server's discount-authority check (1 LKR rounding tolerance).
  const needsDiscountApproval =
    orderType !== "Quotation" &&
    !allowHighDiscount &&
    (lines.some((l) => l.discountPct > repDiscountLimit) ||
      itemDiscountsCents + extraOrderDiscCents >
        Math.round((grossSubtotalCents * repDiscountLimit) / 100) + 100);
  const advanceCents = Math.max(
    0,
    Math.round((Number(advancePaymentAmount) || 0) * 100)
  );
  const balanceDueCents = Math.max(0, grandTotalCents - advanceCents);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!customerId) {
      setFormError("Please select or create a customer.");
      return;
    }
    const cleanLines = lines.filter((l) => l.productId && l.quantity > 0);
    if (cleanLines.length === 0 || lines.some((l) => !l.productId)) {
      setFormError("Every line item must have a beverage product selected.");
      return;
    }
    if (advanceCents > grandTotalCents) {
      setFormError("Advance payment cannot exceed the order grand total.");
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    const rep = salesReps.find((r) => r.id === salesRepId);

    setSubmitting(true);
    try {
      const payload = {
        orderType,
        initialStatus:
          orderType === "Quotation" ? ("Quotation" as const) : initialStatus,
        customerId,
        orderDate,
        deliveryDate,
        paymentType,
        warehouseName: warehouseName.trim() || state.settings.warehouseName,
        warehouseZone: warehouseZone || undefined,
        salesRepId: rep?.id || activeUser.id,
        salesRepName: rep?.name || activeUser.name,
        orderDiscountType: rawOrderDisc > 0 ? orderDiscountType : null,
        orderDiscountValue: rawOrderDisc,
        deliveryCharge: deliveryChargeCents / 100,
        advancePaymentAmount: editingOrder ? undefined : advanceCents / 100,
        notes: notes.trim() || undefined,
        internalNotes: internalNotes.trim() || undefined,
        billingAddressSnapshot: billingAddress.trim() || undefined,
        deliveryAddressSnapshot: deliveryAddress.trim() || undefined,
        idempotencyKey: editingOrder ? undefined : idempotencyKeyRef.current ?? undefined,
        items: cleanLines,
      };
      const res = editingOrder
        ? await updateOrder(editingOrder.id, payload)
        : await createOrder(payload);
      if (res.ok) {
        const saved = (res.data as { order?: { id: string; status: string } } | undefined)
          ?.order;
        onSuccess(res.message);
        onClose();
        if (checkoutAfterSaveRef.current && saved?.status === "Confirmed") {
          router.push(`/pos?order=${encodeURIComponent(saved.id)}`);
        }
      } else {
        setFormError(res.message);
      }
    } finally {
      checkoutAfterSaveRef.current = false;
      setSubmitting(false);
    }
  };

  const canSaveAndCheckout =
    !editingOrder &&
    orderType === "Sales Order" &&
    paymentType === "Cash" &&
    initialStatus === "Confirmed" &&
    !needsDiscountApproval &&
    hasPermission("pos:access") &&
    hasPermission("payments:write");

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {formError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {formError}
        </div>
      )}

      {/* Section 1: Customer & Commercial Terms */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#163b6b]/10 text-[11px] font-bold text-[#163b6b]">
              1
            </span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
              Customer &amp; Commercial Terms
            </h3>
          </div>
          {canAddCustomer && !editingOrder && (
            <button
              type="button"
              onClick={() => setShowNewCustomer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-[#163b6b] transition-colors hover:bg-slate-100 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {showNewCustomer ? "Cancel Quick Add" : "Quick Add Customer"}
            </button>
          )}
        </div>

        {showNewCustomer && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
            <p className="text-xs font-semibold text-[#163b6b]">
              Register New Customer Inline
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label>Business / Customer Name *</Label>
                <Input
                  placeholder="e.g. City Fresh Mart"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                />
              </div>
              <div>
                <Label>Phone *</Label>
                <Input
                  placeholder="07X XXX XXXX"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                />
              </div>
              <div>
                <Label>Category</Label>
                <Select
                  value={newCustCategory}
                  onChange={(e) =>
                    setNewCustCategory(e.target.value as Customer["category"])
                  }
                >
                  <option value="Grocery Shop">Grocery Shop</option>
                  <option value="Supermarket">Supermarket</option>
                  <option value="Hotel">Hotel</option>
                  <option value="Restaurant">Restaurant</option>
                  <option value="Wholesaler">Wholesaler</option>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label>Billing &amp; Delivery Address *</Label>
                <Input
                  placeholder="Street, city"
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label>Terms</Label>
                  <Select
                    value={newCustTerms}
                    onChange={(e) =>
                      setNewCustTerms(
                        e.target.value as Customer["paymentTerms"]
                      )
                    }
                  >
                    <option value="Cash">Cash</option>
                    <option value="Net 7">Net 7</option>
                    <option value="Net 15">Net 15</option>
                    <option value="Net 30">Net 30</option>
                  </Select>
                </div>
                <div>
                  <Label>Credit Limit</Label>
                  <Input
                    type="number"
                    min={0}
                    value={newCustLimit}
                    onChange={(e) => setNewCustLimit(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={creatingCustomer}
                onClick={() => void handleCreateQuickCustomer()}
              >
                {creatingCustomer ? "Creating..." : "Save & Select Customer"}
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <Label>Customer *</Label>
            <Select
              required
              value={customerId}
              onChange={(e) => handleCustomerChange(e.target.value)}
            >
              <option value="">Select customer...</option>
              {selectableCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name} ({c.category} · {c.paymentTerms})
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-3">
            <Label>Document Type</Label>
            <Select
              value={orderType}
              disabled={Boolean(editingOrder)}
              onChange={(e) =>
                setOrderType(e.target.value as "Sales Order" | "Quotation")
              }
            >
              <option value="Sales Order">Sales Order</option>
              <option value="Quotation">Quotation</option>
            </Select>
          </div>
          <div className="sm:col-span-3">
            <Label>Payment Type</Label>
            <Select
              value={paymentType}
              onChange={(e) =>
                setPaymentType(e.target.value as "Cash" | "Credit")
              }
            >
              <option value="Credit">Credit</option>
              <option value="Cash">Cash</option>
            </Select>
          </div>
        </div>

        {selectedCustomer && (
          <div className="space-y-3.5 pt-1">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Payment Terms
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-800">
                  {selectedCustomer.paymentTerms}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Credit Limit
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-800 tabular-nums">
                  {formatCurrency(selectedCustomer.creditLimit)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  AR Outstanding
                </p>
                <p className="mt-0.5 text-xs font-semibold text-amber-700 tabular-nums">
                  {formatCurrency(selectedCustomer.outstandingBalance)}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-700/80">
                  Available Credit
                </p>
                <p className="mt-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                  {formatCurrency(
                    Math.max(
                      0,
                      selectedCustomer.creditLimit -
                        selectedCustomer.outstandingBalance
                    )
                  )}
                  {(selectedCustomer.creditBalance ?? 0) > 0 && (
                    <span className="ml-1.5 text-[10px] font-medium text-emerald-600">
                      (+{formatCurrency(selectedCustomer.creditBalance ?? 0)}{" "}
                      adv)
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="inline-flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  Billing Address
                </Label>
                <Input
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                  placeholder="Billing address"
                />
              </div>
              <div>
                <Label className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  Delivery Address
                </Label>
                <Input
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Drop-off delivery address"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Fulfillment, Warehouse & Dates */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#163b6b]/10 text-[11px] font-bold text-[#163b6b]">
            2
          </span>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
            Fulfillment, Warehouse &amp; Schedule
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {!editingOrder && orderType === "Sales Order" && (
            <div>
              <Label>When saved</Label>
              <Select
                value={initialStatus}
                onChange={(e) =>
                  setInitialStatus(
                    e.target.value as
                      | "Confirmed"
                      | "Pending Confirmation"
                      | "Draft"
                  )
                }
              >
                <option value="Confirmed">Confirm now (reserve stock)</option>
                <option value="Draft">Save as draft</option>
              </Select>
            </div>
          )}
          <div>
            <Label>Warehouse</Label>
            <Input
              value={warehouseName}
              onChange={(e) => setWarehouseName(e.target.value)}
              placeholder="Central Distribution Warehouse"
            />
          </div>
          <div>
            <Label>Stock Zone (FEFO)</Label>
            <Select
              value={warehouseZone}
              onChange={(e) => setWarehouseZone(e.target.value)}
            >
              <option value="">All Warehouse Zones (FEFO)</option>
              <option value="Chilled Beverage Bay">
                Chilled Beverage Bay
              </option>
              <option value="Ambient High-Bay">Ambient High-Bay</option>
              <option value="Water & Juice Rack">Water &amp; Juice Rack</option>
            </Select>
          </div>
          <div>
            <Label>Sales Representative</Label>
            <Select
              value={salesRepId}
              onChange={(e) => setSalesRepId(e.target.value)}
            >
              {salesReps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.role})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Order Date</Label>
            <Input
              type="date"
              value={orderDate}
              disabled={Boolean(editingOrder)}
              onChange={(e) => setOrderDate(e.target.value)}
            />
          </div>
          <div>
            <Label>Expected Delivery *</Label>
            <Input
              type="date"
              required
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* Section 3: Beverage Line Items */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#163b6b]/10 text-[11px] font-bold text-[#163b6b]">
              3
            </span>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
                Beverage Line Items &amp; Packaging Units
              </h3>
              <p className="text-[11px] text-slate-500">
                Bottle, Pack, Carton &amp; Case conversions with live FEFO
                batch previews.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => addLine()}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Line
          </Button>
        </div>

        {/* Fast SKU Quick-Add Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && quickFilteredProducts.length > 0) {
                e.preventDefault();
                handleQuickAddProduct(quickFilteredProducts[0].id);
              }
            }}
            placeholder="Quick-add by SKU or beverage name (press Enter to add)..."
            className="pl-9 text-xs"
          />
          {quickFilteredProducts.length > 0 && (
            <div className="absolute left-0 right-0 z-20 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
              {quickFilteredProducts.map((p) => {
                const z = getZoneStockInfo(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleQuickAddProduct(p.id)}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <span>
                      <strong className="text-slate-900">{p.name}</strong>{" "}
                      <span className="ml-1 font-mono text-[11px] text-slate-500">
                        {p.sku}
                      </span>
                    </span>
                    <span className="tabular-nums text-[11px] font-medium text-emerald-700">
                      {z.availableBottles} ea avail ·{" "}
                      {formatCurrency(
                        resolvePackagingUnitPrice(p, "Case", customerId)
                      )}
                      /cs
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          {/* Desktop Column Headers */}
          <div className="hidden md:grid md:grid-cols-[minmax(220px,2.4fr)_116px_84px_124px_84px_116px_36px] gap-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Beverage SKU *</span>
            <span>Unit</span>
            <span>Qty</span>
            <span>Unit Price</span>
            <span>Disc %</span>
            <span className="text-right">Line Total</span>
            <span />
          </div>

          {lines.map((line, idx) => {
            const prod = state.products.find((p) => p.id === line.productId);
            const stockInfo = prod ? getZoneStockInfo(prod.id) : null;
            const factor = prod
              ? getPackagingBottlesPerUnit(prod, line.unit)
              : 1;
            const lineBottlesNeeded = line.quantity * factor;
            const lineNet =
              line.quantity * line.unitPrice * (1 - line.discountPct / 100);
            const insufficient =
              stockInfo && lineBottlesNeeded > stockInfo.availableBottles;

            return (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6 md:grid-cols-[minmax(220px,2.4fr)_116px_84px_124px_84px_116px_36px] md:gap-3 md:items-center">
                  <div className="sm:col-span-6 md:col-span-1">
                    <Label className="md:hidden">Beverage SKU *</Label>
                    <Select
                      required
                      value={line.productId}
                      onChange={(e) =>
                        updateLine(idx, { productId: e.target.value })
                      }
                    >
                      <option value="">Select beverage SKU...</option>
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.bottlesPerCase} ea/cs)
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="sm:col-span-2 md:col-span-1">
                    <Label className="md:hidden">Unit</Label>
                    <Select
                      value={line.unit}
                      onChange={(e) =>
                        updateLine(idx, {
                          unit: e.target.value as PackagingUnit,
                        })
                      }
                    >
                      {PACKAGING_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="sm:col-span-1 md:col-span-1">
                    <Label className="md:hidden">Qty</Label>
                    <Input
                      type="number"
                      min={1}
                      value={line.quantity}
                      onChange={(e) =>
                        updateLine(idx, {
                          quantity: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                    />
                  </div>

                  <div className="sm:col-span-2 md:col-span-1">
                    <Label className="md:hidden">Unit Price</Label>
                    <Input
                      type="text"
                      readOnly
                      value={formatCurrency(line.unitPrice)}
                      className="bg-slate-100 text-slate-700 tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-1 md:col-span-1">
                    <Label className="md:hidden">Disc %</Label>
                    <Input
                      type="number"
                      min={0}
                      max={maxDiscountCap}
                      step="0.5"
                      value={line.discountPct}
                      onChange={(e) =>
                        updateLine(idx, {
                          discountPct: Math.min(
                            maxDiscountCap,
                            Math.max(0, Number(e.target.value) || 0)
                          ),
                        })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between sm:col-span-5 md:col-span-1 md:justify-end">
                    <span className="text-xs font-medium text-slate-500 md:hidden">
                      Line Total
                    </span>
                    <span className="text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(lineNet)}
                    </span>
                  </div>

                  <div className="flex justify-end sm:col-span-1 md:col-span-1">
                    {lines.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        title="Remove line item"
                        onClick={() =>
                          setLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>

                {prod && stockInfo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] tabular-nums">
                    <span
                      className={
                        insufficient
                          ? "font-semibold text-rose-600"
                          : "text-slate-500"
                      }
                    >
                      Avail: {stockInfo.availableBottles} ea (
                      {Math.floor(
                        stockInfo.availableBottles / prod.bottlesPerCase
                      )}{" "}
                      cs)
                      {stockInfo.nextBatchNumber
                        ? ` · FEFO: ${stockInfo.nextBatchNumber} (Exp ${formatDate(stockInfo.earliestExpiry ?? "")})`
                        : ""}
                    </span>
                    <span className="text-slate-500">
                      1 {line.unit} = {factor} ea · Line total:{" "}
                      <strong className="text-slate-700">
                        {lineBottlesNeeded} ea
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 4: Adjustments, Notes & Financial Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="lg:col-span-7 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#163b6b]/10 text-[11px] font-bold text-[#163b6b]">
              4
            </span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
              Adjustments, Charges &amp; Notes
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <Label>Order Discount Type</Label>
              <Select
                value={orderDiscountType}
                onChange={(e) =>
                  setOrderDiscountType(e.target.value as "percent" | "amount")
                }
              >
                <option value="percent">Percent (%)</option>
                <option value="amount">Fixed (LKR)</option>
              </Select>
            </div>
            <div>
              <Label>Order Discount Value</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={orderDiscountValue}
                onChange={(e) => setOrderDiscountValue(e.target.value)}
              />
            </div>
            <div>
              <Label>Delivery Charge (LKR)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={deliveryCharge}
                onChange={(e) => setDeliveryCharge(e.target.value)}
              />
            </div>
            {!editingOrder && orderType === "Sales Order" && (
              <div>
                <Label>Advance Payment (LKR)</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={advancePaymentAmount}
                  onChange={(e) => setAdvancePaymentAmount(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <Label>Customer-Facing Notes</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery window, gate code, or customer instructions..."
                className="min-h-[68px]"
              />
            </div>
            <div>
              <Label>Internal Dispatch Notes</Label>
              <Textarea
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="Picking, palletizing, or credit review notes..."
                className="min-h-[68px]"
              />
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/90 p-4 sm:p-5 space-y-4">
          <div className="space-y-2.5 text-xs">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800 pb-2.5 border-b border-slate-200">
              Order Financial Summary
            </h3>
            <div className="flex justify-between text-slate-600">
              <span>Gross Subtotal</span>
              <span className="tabular-nums font-medium text-slate-800">
                {formatCurrency(grossSubtotalCents / 100)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Item Discounts</span>
              <span className="tabular-nums text-rose-600">
                -{formatCurrency(itemDiscountsCents / 100)}
              </span>
            </div>
            {extraOrderDiscCents > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Additional Order Discount</span>
                <span className="tabular-nums text-rose-600">
                  -{formatCurrency(extraOrderDiscCents / 100)}
                </span>
              </div>
            )}
            {taxRatePct > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Tax ({taxRatePct}%)</span>
                <span className="tabular-nums font-medium text-slate-800">
                  {formatCurrency(taxCents / 100)}
                </span>
              </div>
            )}
            {deliveryChargeCents > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charges</span>
                <span className="tabular-nums font-medium text-slate-800">
                  {formatCurrency(deliveryChargeCents / 100)}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
              <span>Grand Total</span>
              <span className="tabular-nums">
                {formatCurrency(grandTotalCents / 100)}
              </span>
            </div>
            {!editingOrder && advanceCents > 0 && (
              <div className="space-y-1.5 border-t border-slate-200/70 pt-2.5">
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Advance Payment</span>
                  <span className="tabular-nums">
                    -{formatCurrency(advanceCents / 100)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900">
                  <span>Remaining Balance</span>
                  <span className="tabular-nums">
                    {formatCurrency(balanceDueCents / 100)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {needsDiscountApproval && initialStatus !== "Draft" && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Discounts exceed your {repDiscountLimit}% authority. This order
              will be saved as <strong>Pending Approval</strong> and stock will
              be reserved once an approver confirms it.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            {canSaveAndCheckout && (
              <Button
                type="submit"
                variant="emerald"
                disabled={submitting}
                onClick={() => {
                  checkoutAfterSaveRef.current = true;
                }}
              >
                Save &amp; Checkout
              </Button>
            )}
            <Button
              type="submit"
              variant={canSaveAndCheckout ? "outline" : "default"}
              disabled={submitting}
              onClick={() => {
                checkoutAfterSaveRef.current = false;
              }}
            >
              {submitting
                ? "Saving..."
                : needsDiscountApproval && initialStatus !== "Draft"
                  ? "Submit for Discount Approval"
                  : editingOrder
                  ? "Save Order Changes"
                  : orderType === "Quotation"
                    ? "Save Quotation"
                    : initialStatus === "Confirmed"
                      ? canSaveAndCheckout
                        ? "Save order"
                        : "Confirm order"
                      : "Save as draft"}
            </Button>
          </div>
        </section>
      </div>
    </form>
  );
}
