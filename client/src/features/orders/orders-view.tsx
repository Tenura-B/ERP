"use client";

import * as React from "react";
import {
  CheckCircle2,
  Edit3,
  FileText,
  Plus,
  Receipt,
  Search,
  Trash2,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { OrderLineItem, SalesOrder } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

export function OrdersView() {
  const {
    state,
    hasPermission,
    getProductStock,
    createOrder,
    updateOrder,
    advanceOrderStatus,
    convertOrderToInvoice,
  } = useErp();

  const canWrite = hasPermission("orders:write");
  const canInvoice = hasPermission("invoices:write");

  const [tab, setTab] = React.useState<string>("All");
  const [search, setSearch] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editingOrderId, setEditingOrderId] = React.useState<string | null>(
    null
  );
  const [selectedOrder, setSelectedOrder] = React.useState<SalesOrder | null>(
    null
  );
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyOrderId, setBusyOrderId] = React.useState<string | null>(null);

  // Create / edit order form (starts empty on new orders)
  const [orderType, setOrderType] = React.useState<"Sales Order" | "Quotation">(
    "Sales Order"
  );
  const [customerId, setCustomerId] = React.useState("");
  const [deliveryDate, setDeliveryDate] = React.useState("");
  const [paymentType, setPaymentType] = React.useState<"Cash" | "Credit">(
    "Credit"
  );
  const [notes, setNotes] = React.useState("");
  const [lines, setLines] = React.useState<OrderLineItem[]>([]);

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

  const selectedCustomer = state.customers.find((c) => c.id === customerId);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (tab === "Quotations" && o.orderType !== "Quotation") return false;
      if (tab !== "All" && tab !== "Quotations" && o.status !== tab) {
        return false;
      }
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === o.customerId);
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.orders, state.customers, tab, search]);

  const computeUnitPrice = (
    prodId: string,
    unit: "Case" | "Bottle",
    custId: string
  ) => {
    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return 0;
    if (unit === "Bottle") return prod.sellingPricePerBottle;
    return (custId ? prod.customerPrices?.[custId] : undefined) ?? prod.wholesalePricePerCase;
  };

  const openNewOrderModal = () => {
    setFeedback(null);
    setFormError(null);
    setEditingOrderId(null);
    setOrderType("Sales Order");
    setCustomerId("");
    setDeliveryDate(localTodayIso());
    setPaymentType("Credit");
    setNotes("");
    setLines([
      {
        productId: "",
        unit: "Case",
        quantity: 1,
        deliveredQty: 0,
        unitPrice: 0,
        discountPct: 0,
      },
    ]);
    setCreateOpen(true);
  };

  const openEditOrderModal = (order: SalesOrder) => {
    setFeedback(null);
    setFormError(null);
    setEditingOrderId(order.id);
    setOrderType(order.orderType);
    setCustomerId(order.customerId);
    setDeliveryDate(order.deliveryDate);
    setPaymentType(order.paymentType);
    setNotes(order.notes ?? "");
    setLines(
      order.items.map((it) => ({
        productId: it.productId,
        unit: it.unit,
        quantity: it.quantity,
        deliveredQty: it.deliveredQty,
        unitPrice: it.unitPrice,
        discountPct: it.discountPct,
      }))
    );
    setSelectedOrder(null);
    setCreateOpen(true);
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        productId: "",
        unit: "Case",
        quantity: 1,
        deliveredQty: 0,
        unitPrice: 0,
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

  const taxRatePct = state.settings.taxRatePct ?? 0;
  const draftNetSubtotal = lines.reduce(
    (sum, l) => sum + l.quantity * l.unitPrice * (1 - l.discountPct / 100),
    0
  );
  const draftTax =
    Math.round(draftNetSubtotal * (taxRatePct / 100) * 100) / 100;
  const draftGrandTotal = Math.round((draftNetSubtotal + draftTax) * 100) / 100;

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!customerId) {
      setFormError("Please select a customer.");
      return;
    }
    const cleanLines = lines.filter((l) => l.productId && l.quantity > 0);
    if (cleanLines.length === 0) {
      setFormError("Please select at least one beverage product line item.");
      return;
    }
    if (lines.some((l) => !l.productId)) {
      setFormError("Every line item must have a beverage product selected.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        orderType,
        customerId,
        deliveryDate,
        paymentType,
        items: cleanLines,
        notes,
      };
      const res = editingOrderId
        ? await updateOrder(editingOrderId, payload)
        : await createOrder(payload);
      if (res.ok) {
        setFeedback(res);
        setCreateOpen(false);
        setEditingOrderId(null);
        setNotes("");
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const runRowAction = async (
    orderId: string,
    fn: () => Promise<{ ok: boolean; message: string }>
  ) => {
    if (busyOrderId) return;
    setBusyOrderId(orderId);
    try {
      setFeedback(await fn());
    } finally {
      setBusyOrderId(null);
    }
  };

  const columns: ColumnDef<SalesOrder>[] = [
    {
      key: "orderNumber",
      header: "Order / Quote #",
      cell: (o) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">
            {o.orderNumber}
          </p>
          <p className="text-[11px] text-slate-400">{o.orderType}</p>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      cell: (o) => {
        const cust = state.customers.find((c) => c.id === o.customerId);
        return (
          <div>
            <p className="font-medium text-slate-900">{cust?.name ?? o.customerId}</p>
            <p className="text-[11px] text-slate-500">
              {cust?.category} · {o.paymentType}
            </p>
          </div>
        );
      },
    },
    {
      key: "delivery",
      header: "Delivery Date",
      sortValue: (o) => o.deliveryDate,
      cell: (o) => formatDate(o.deliveryDate),
    },
    {
      key: "items",
      header: "Lines / Qty",
      align: "center",
      cell: (o) => (
        <span className="tabular-nums text-slate-700">
          {o.items.length} SKU ({o.items.reduce((s, i) => s + i.quantity, 0)} units)
        </span>
      ),
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sortValue: (o) => o.totalAmount,
      cell: (o) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(o.totalAmount)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (o) => o.status,
      cell: (o) => <StatusBadge status={o.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (o) => (
        <div
          className="flex items-center justify-end gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {canWrite && o.status === "Quotation" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busyOrderId === o.id}
              onClick={() =>
                runRowAction(o.id, () => advanceOrderStatus(o.id, "Confirmed"))
              }
            >
              Confirm
            </Button>
          )}
          {canWrite && o.status === "Confirmed" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busyOrderId === o.id}
              onClick={() =>
                runRowAction(o.id, () =>
                  advanceOrderStatus(o.id, "Picking & Packing")
                )
              }
            >
              Pick
            </Button>
          )}
          {canWrite && o.status === "Picking & Packing" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busyOrderId === o.id}
              onClick={() =>
                runRowAction(o.id, () => advanceOrderStatus(o.id, "Dispatched"))
              }
            >
              Dispatch
            </Button>
          )}
          {canInvoice &&
            !o.invoiceId &&
            o.orderType === "Sales Order" &&
            o.status !== "Cancelled" && (
              <Button
                size="sm"
                variant="emerald"
                disabled={busyOrderId === o.id}
                onClick={() =>
                  runRowAction(o.id, () => convertOrderToInvoice(o.id))
                }
              >
                <Receipt className="h-3.5 w-3.5" />
                Invoice
              </Button>
            )}
        </div>
      ),
    },
  ];

  const activeOrderDetail = selectedOrder
    ? state.orders.find((o) => o.id === selectedOrder.id) ?? selectedOrder
    : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales & Order Management"
        description="Process wholesale customer orders and quotations with FEFO inventory reservation and credit limit enforcement."
        actions={
          canWrite ? (
            <Button onClick={openNewOrderModal}>
              <Plus className="h-4 w-4" />
              New Order / Quotation
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs font-medium ${feedback.ok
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
          title="Confirmed & Picking"
          value={String(
            state.orders.filter((o) =>
              ["Confirmed", "Picking & Packing"].includes(o.status)
            ).length
          )}
          sublabel="Orders with stock reserved (no double deduction)"
          icon={FileText}
          tone="navy"
        />
        <KpiCard
          title="Dispatched / Delivered"
          value={String(
            state.orders.filter((o) =>
              ["Dispatched", "Delivered", "Partially Delivered"].includes(o.status)
            ).length
          )}
          sublabel="Orders issued from central warehouse"
          icon={CheckCircle2}
          tone="emerald"
        />
        <KpiCard
          title="Open Quotations"
          value={String(
            state.orders.filter((o) => o.orderType === "Quotation").length
          )}
          sublabel="Awaiting customer approval"
          icon={Receipt}
          tone="purple"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs
              active={tab}
              onChange={setTab}
              tabs={[
                { id: "All", label: "All", count: state.orders.length },
                { id: "Confirmed", label: "Confirmed" },
                { id: "Picking & Packing", label: "Picking" },
                { id: "Dispatched", label: "Dispatched" },
                { id: "Delivered", label: "Delivered" },
                { id: "Quotations", label: "Quotations" },
              ]}
            />
            <div className="relative w-full md:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order # or customer..."
                className="pl-9"
              />
            </div>
          </div>

          <DataTable
            data={filtered}
            columns={columns}
            keyExtractor={(o) => o.id}
            onRowClick={(o) => setSelectedOrder(o)}
          />
        </CardContent>
      </Card>

      {/* Create / Edit Order Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={
          editingOrderId
            ? "Edit Order / Quotation"
            : "Create Beverage Order / Quotation"
        }
        description="Checks live available inventory, server pricing, and customer credit limit automatically."
        size="xl"
      >
        <form onSubmit={handleSubmitOrder} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <Label>Document Type</Label>
              <Select
                value={orderType}
                disabled={Boolean(editingOrderId)}
                onChange={(e) =>
                  setOrderType(e.target.value as "Sales Order" | "Quotation")
                }
              >
                <option value="Sales Order">Sales Order</option>
                <option value="Quotation">Quotation</option>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label>Customer *</Label>
              <Select
                required
                value={customerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCustomerId(cid);
                  const cust = state.customers.find((c) => c.id === cid);
                  setLines((prev) =>
                    prev.map((l) => ({
                      ...l,
                      unitPrice: computeUnitPrice(l.productId, l.unit, cid),
                      discountPct: cust?.customDiscountPct ?? 0,
                    }))
                  );
                }}
              >
                <option value="">Select customer...</option>
                {selectableCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.category} · {c.paymentTerms})
                  </option>
                ))}
              </Select>
            </div>
            <div>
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
              <span>
                Credit Limit:{" "}
                <strong className="tabular-nums">
                  {formatCurrency(selectedCustomer.creditLimit)}
                </strong>{" "}
                · Current Balance:{" "}
                <strong className="tabular-nums text-amber-700">
                  {formatCurrency(selectedCustomer.outstandingBalance)}
                </strong>
              </span>
              <span className="font-medium text-emerald-700 tabular-nums">
                Available Credit:{" "}
                {formatCurrency(
                  Math.max(
                    0,
                    selectedCustomer.creditLimit -
                      selectedCustomer.outstandingBalance
                  )
                )}
              </span>
            </div>
          )}

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="mb-0">Beverage Line Items</Label>
              <Button type="button" size="sm" variant="outline" onClick={addLine}>
                <Plus className="h-3.5 w-3.5" />
                Add Line
              </Button>
            </div>
            <div className="space-y-2">
              {lines.map((line, idx) => {
                const prod = state.products.find((p) => p.id === line.productId);
                const stock = prod ? getProductStock(prod.id) : null;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 p-2.5"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <Label>Product *</Label>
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
                            {p.name} ({p.bottlesPerCase} btl/cs)
                          </option>
                        ))}
                      </Select>
                      {stock && prod && (
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          Avail: {Math.floor(stock.availableBottles / prod.bottlesPerCase)} cs (
                          {stock.availableBottles} btl)
                        </p>
                      )}
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Label>Unit</Label>
                      <Select
                        value={line.unit}
                        onChange={(e) =>
                          updateLine(idx, {
                            unit: e.target.value as "Case" | "Bottle",
                          })
                        }
                      >
                        <option value="Case">Case</option>
                        <option value="Bottle">Bottle</option>
                      </Select>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Label>Qty</Label>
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
                    <div className="col-span-4 sm:col-span-2">
                      <Label>Disc %</Label>
                      <Input
                        type="number"
                        min={0}
                        max={30}
                        step="0.5"
                        value={line.discountPct}
                        onChange={(e) =>
                          updateLine(idx, {
                            discountPct: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </div>
                    <div className="col-span-10 sm:col-span-1 text-right text-xs font-semibold tabular-nums pb-2">
                      {formatCurrency(
                        line.quantity *
                        line.unitPrice *
                        (1 - line.discountPct / 100)
                      )}
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                      {lines.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            setLines((prev) => prev.filter((_, i) => i !== idx))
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
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Scheduled Delivery Date</Label>
              <Input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Notes / Instructions</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery window or loading notes..."
                className="min-h-[38px]"
              />
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 space-y-1">
            {taxRatePct > 0 && (
              <>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Net Subtotal (after discounts)</span>
                  <span className="tabular-nums">
                    {formatCurrency(Math.round(draftNetSubtotal * 100) / 100)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Tax ({taxRatePct}%)</span>
                  <span className="tabular-nums">{formatCurrency(draftTax)}</span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600">
                Order Total {taxRatePct > 0 ? "(incl. tax)" : "(after line discounts)"}
              </span>
              <span className="text-base font-bold text-slate-900 tabular-nums">
                {formatCurrency(draftGrandTotal)}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingOrderId
                  ? "Save Order Changes"
                  : orderType === "Sales Order"
                    ? "Confirm Order & Reserve Stock"
                    : "Save Quotation"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Drawer */}
      <Modal
        open={Boolean(activeOrderDetail)}
        onClose={() => setSelectedOrder(null)}
        title={activeOrderDetail?.orderNumber ?? "Order Detail"}
        description={`${activeOrderDetail?.orderType ?? ""} · ${activeOrderDetail?.paymentType ?? ""}`}
        variant="drawer"
      >
        {activeOrderDetail && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={activeOrderDetail.status} />
              <div className="text-xs text-slate-500">
                Stock Reserved:{" "}
                <strong>{activeOrderDetail.stockReserved ? "Yes" : "No"}</strong>{" "}
                · Deducted:{" "}
                <strong>{activeOrderDetail.stockDeducted ? "Yes" : "No"}</strong>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
              {activeOrderDetail.items.map((item, idx) => {
                const prod = state.products.find((p) => p.id === item.productId);
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {prod?.name ?? item.productId}
                      </p>
                      <p className="text-slate-500">
                        {item.quantity} {item.unit}(s) · Delivered:{" "}
                        {item.deliveredQty}/{item.quantity} · Disc{" "}
                        {item.discountPct}%
                      </p>
                    </div>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(
                        item.quantity *
                          item.unitPrice *
                          (1 - item.discountPct / 100)
                      )}
                    </p>
                  </div>
                );
              })}
            </div>

            {(activeOrderDetail.taxAmount ?? 0) > 0 && (
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Tax</span>
                <span className="tabular-nums">
                  {formatCurrency(activeOrderDetail.taxAmount ?? 0)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-sm font-bold">
              <span>Total</span>
              <span className="tabular-nums">
                {formatCurrency(activeOrderDetail.totalAmount)}
              </span>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {canWrite &&
                ["Quotation", "Pending Approval", "Confirmed"].includes(
                  activeOrderDetail.status
                ) &&
                !activeOrderDetail.invoiceId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditOrderModal(activeOrderDetail)}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit Order
                  </Button>
                )}
              {canWrite &&
                [
                  "Quotation",
                  "Pending Approval",
                  "Confirmed",
                  "Picking & Packing",
                ].includes(activeOrderDetail.status) && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busyOrderId === activeOrderDetail.id}
                    onClick={() =>
                      runRowAction(activeOrderDetail.id, () =>
                        advanceOrderStatus(activeOrderDetail.id, "Cancelled")
                      )
                    }
                  >
                    Cancel Order
                  </Button>
                )}
              {canInvoice &&
                !activeOrderDetail.invoiceId &&
                activeOrderDetail.orderType === "Sales Order" &&
                activeOrderDetail.status !== "Cancelled" && (
                  <Button
                    variant="emerald"
                    size="sm"
                    disabled={busyOrderId === activeOrderDetail.id}
                    onClick={() =>
                      runRowAction(activeOrderDetail.id, () =>
                        convertOrderToInvoice(activeOrderDetail.id)
                      )
                    }
                  >
                    Generate Sales Invoice
                  </Button>
                )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
