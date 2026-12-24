"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  PauseCircle,
  ShoppingCart,
  Clock,
  Edit3,
  MapPin,
  Package,
  Printer,
  Receipt,
  Truck,
  User,
  Warehouse,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { SalesOrder, SalesOrderStatus } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { CollectOrderPaymentModal } from "@/components/payments/collect-order-payment-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import { LORRY_KIND_LABEL, lorryKind, orderCustomerLabel, orderStatusLabel } from "@/lib/order-status";
import { getPackagingBottlesPerUnit } from "@/lib/inventory-helpers";
import { formatCurrency, formatDate } from "@/lib/utils";
import { productName } from "@/features/route-trips/trip-modals";

interface OrderDetailDrawerProps {
  order: SalesOrder | null;
  onClose: () => void;
  onEdit: (order: SalesOrder) => void;
  onPreviewBill: (order: SalesOrder) => void;
  onFeedback: (res: { ok: boolean; message: string }) => void;
}

export function OrderDetailDrawer({
  order,
  onClose,
  onEdit,
  onPreviewBill,
  onFeedback,
}: OrderDetailDrawerProps) {
  const { state } = useErp();
  const liveOrder = order
    ? state.orders.find((o) => o.id === order.id) ?? order
    : null;

  return (
    <Modal
      open={Boolean(liveOrder)}
      onClose={onClose}
      title={`${liveOrder?.orderNumber ?? ""} · ${liveOrder && lorryKind(liveOrder) ? LORRY_KIND_LABEL[lorryKind(liveOrder)!] : "Order Details"}`}
      description={
        liveOrder
          ? `${liveOrder.orderType} · Channel: ${liveOrder.channel ?? "ERP"} · Payment: ${liveOrder.paymentType}`
          : undefined
      }
      variant="drawer"
    >
      {liveOrder && (
        <OrderDetailContent
          key={`${liveOrder.id}-${liveOrder.status}`}
          liveOrder={liveOrder}
          onEdit={onEdit}
          onPreviewBill={onPreviewBill}
          onFeedback={onFeedback}
        />
      )}
    </Modal>
  );
}

function OrderDetailContent({
  liveOrder,
  onEdit,
  onPreviewBill,
  onFeedback,
}: {
  liveOrder: SalesOrder;
  onEdit: (order: SalesOrder) => void;
  onPreviewBill: (order: SalesOrder) => void;
  onFeedback: (res: { ok: boolean; message: string }) => void;
}) {
  const {
    state,
    activeUser,
    hasPermission,
    advanceOrderStatus,
    convertOrderToInvoice,
  } = useErp();

  const router = useRouter();
  const canWrite = hasPermission("orders:write");
  const canInvoice = hasPermission("invoices:write");
  const canPay = hasPermission("payments:write");

  const [busy, setBusy] = React.useState(false);
  const [confirmAction, setConfirmAction] = React.useState<{
    label: string;
    next: SalesOrderStatus;
  } | null>(null);
  const [reason, setReason] = React.useState("");
  const reasonRequired =
    confirmAction?.next === "Cancelled" || confirmAction?.next === "Rejected";
  const canApproveDiscounts =
    activeUser.role === "Admin" || hasPermission("orders:high_discount");
  const [collectPrompt, setCollectPrompt] = React.useState<{
    markStatus?: "Delivered" | "Completed" | null;
  } | null>(null);

  const customer = state.customers.find((c) => c.id === liveOrder.customerId);
  const linkedInvoice = liveOrder.invoiceId
    ? state.invoices.find((i) => i.id === liveOrder.invoiceId)
    : undefined;
  const linkedPayments = linkedInvoice
    ? state.customerPayments.filter((p) =>
        p.allocations.some((a) => a.invoiceId === linkedInvoice.id)
      )
    : [];
  const grossSubtotal = liveOrder.items.reduce(
    (s, it) => s + it.quantity * it.unitPrice,
    0
  );

  const runTransition = async (next: SalesOrderStatus, note?: string) => {
    setBusy(true);
    try {
      const res = await advanceOrderStatus(liveOrder.id, next, note);
      onFeedback(res);
      setConfirmAction(null);
      setReason("");
    } finally {
      setBusy(false);
    }
  };

  const handleInvoice = async () => {
    setBusy(true);
    try {
      const res = await convertOrderToInvoice(
        liveOrder.id,
        `inv-${liveOrder.id}`
      );
      onFeedback(res);
    } finally {
      setBusy(false);
    }
  };

  const isEditable =
    canWrite &&
    !liveOrder.stockDeducted &&
    !liveOrder.invoiceId &&
    [
      "Draft",
      "Quotation",
      "Pending Approval",
      "Pending Confirmation",
      "Confirmed",
      "On Hold",
    ].includes(liveOrder.status);

  const isQuotation = liveOrder.orderType === "Quotation";
  const invoiceDue = linkedInvoice
    ? Math.max(
        0,
        linkedInvoice.totalAmount -
          linkedInvoice.paidAmount -
          (linkedInvoice.creditNoteAmount ?? 0)
      )
    : Math.max(0, liveOrder.totalAmount - (liveOrder.advancePaymentAmount ?? 0));
  const isCommercial =
    liveOrder.orderType === "Sales Order" &&
    ![
      "Draft",
      "Quotation",
      "Pending Approval",
      "Pending Confirmation",
      "On Hold",
      "Cancelled",
      "Rejected",
    ].includes(liveOrder.status);
  const isPaid = isCommercial && linkedInvoice?.status !== "Voided" && invoiceDue <= 0;
  const eligibleForCollect =
    canPay && isCommercial && linkedInvoice?.status !== "Voided" && invoiceDue > 0;
  const awaitingCompletion = [
    "Confirmed",
    "Dispatched",
    "Delivered",
    "Partially Delivered",
  ].includes(liveOrder.status);
  const canCancel =
    canWrite &&
    !liveOrder.stockDeducted &&
    !liveOrder.invoiceId &&
    [
      "Draft",
      "Quotation",
      "Pending Approval",
      "Pending Confirmation",
      "Confirmed",
      "On Hold",
    ].includes(liveOrder.status);
  const canReject =
    canWrite &&
    (liveOrder.status === "Quotation" ||
      liveOrder.status === "Pending Confirmation" ||
      (liveOrder.status === "Pending Approval" && canApproveDiscounts));

  type DrawerAction = {
    label: string;
    icon?: React.ReactNode;
    danger?: boolean;
    onClick: () => void;
  };
  const ask = (label: string, next: SalesOrderStatus) => () =>
    setConfirmAction({ label, next });

  // A lorry day sale skips the customer-order steps.
  const lorryDoc = lorryKind(liveOrder) !== null;
  const routeSale = lorryKind(liveOrder) === "sale" && customer?.code === "CUS-WALKIN";

  const lorryTrip = (state.routeTrips ?? []).find((t) => t.id === liveOrder.tripId);
  const tripCount = lorryTrip?.loads?.length ?? 0;
  const lorryFacts: [string, string][] = !lorryDoc
    ? []
    : [
        ["Lorry", lorryTrip?.vehicleRegistration ?? "—"],
        ["Route", lorryTrip?.routeName || "—"],
        ["Driver / Rep", lorryTrip ? [lorryTrip.driverName, ...lorryTrip.reps.map((r) => r.userName)].join(" · ") : "—"],
        [
          "Day",
          lorryTrip
            ? `${formatDate(lorryTrip.tripDate)} · ${lorryTrip.tripNumber}${tripCount ? ` · ${tripCount} ${tripCount === 1 ? "trip" : "trips"}` : ""}`
            : "—",
        ],
      ];

  /** Exactly one obvious next step for the order. */
  let primary: DrawerAction | null = null;
  if (canWrite && !lorryDoc) {
    if (["Draft", "Quotation", "Pending Confirmation"].includes(liveOrder.status)) {
      primary = {
        label: isQuotation ? "Convert to order" : "Confirm order",
        icon: <CheckCircle2 className="h-4 w-4" />,
        onClick: () => void runTransition("Confirmed"),
      };
    } else if (liveOrder.status === "Pending Approval" && canApproveDiscounts) {
      primary = {
        label: "Approve discount",
        icon: <CheckCircle2 className="h-4 w-4" />,
        onClick: ask("Approve discount", "Confirmed"),
      };
    } else if (liveOrder.status === "On Hold") {
      primary = {
        label: "Resume order",
        onClick: () => void runTransition("Confirmed"),
      };
    } else if (awaitingCompletion && !isPaid) {
      const cashDue = liveOrder.paymentType === "Cash" && invoiceDue > 0 && canPay;
      if (cashDue && liveOrder.status === "Confirmed" && hasPermission("pos:access")) {
        primary = {
          label: `Checkout · ${formatCurrency(invoiceDue)}`,
          icon: <ShoppingCart className="h-4 w-4" />,
          onClick: () => router.push(`/pos?order=${encodeURIComponent(liveOrder.id)}`),
        };
      } else if (cashDue) {
        primary = {
          label: "Complete & record payment",
          icon: <Banknote className="h-4 w-4" />,
          onClick: () => setCollectPrompt({ markStatus: "Completed" }),
        };
      } else {
        primary = {
          label: "Complete order",
          icon: <CheckCircle2 className="h-4 w-4" />,
          onClick: ask("Complete order", "Completed"),
        };
      }
    }
  }
  if (!primary && eligibleForCollect) {
    primary = {
      label: `Record payment · ${formatCurrency(invoiceDue)}`,
      icon: <Banknote className="h-4 w-4" />,
      onClick: () => setCollectPrompt({ markStatus: null }),
    };
  }

  const moreActions: DrawerAction[] = [];
  if (isEditable && !lorryDoc) {
    moreActions.push({
      label: "Edit order",
      icon: <Edit3 className="h-3.5 w-3.5" />,
      onClick: () => onEdit(liveOrder),
    });
  }
  moreActions.push({
    label: linkedInvoice ? "Print invoice / PDF" : "Print bill / PDF",
    icon: <Printer className="h-3.5 w-3.5" />,
    onClick: () => onPreviewBill(liveOrder),
  });
  if (eligibleForCollect && !primary?.label.startsWith("Record payment")) {
    moreActions.push({
      label: "Record payment",
      icon: <Banknote className="h-3.5 w-3.5" />,
      onClick: () => setCollectPrompt({ markStatus: null }),
    });
  }
  if (
    canWrite &&
    !lorryDoc &&
    (liveOrder.status === "Confirmed" || liveOrder.status === "Pending Approval")
  ) {
    moreActions.push({
      label: "Put on hold",
      icon: <PauseCircle className="h-3.5 w-3.5" />,
      onClick: ask("Put on hold", "On Hold"),
    });
  }
  // Fallback for older completed orders that never got an invoice.
  if (canInvoice && !lorryDoc && !liveOrder.invoiceId && liveOrder.status === "Completed") {
    moreActions.push({
      label: "Create invoice",
      icon: <Receipt className="h-3.5 w-3.5" />,
      onClick: () => void handleInvoice(),
    });
  }
  if (canReject) {
    moreActions.push({
      label: isQuotation ? "Reject quotation" : "Reject",
      danger: true,
      onClick: ask("Reject", "Rejected"),
    });
  }
  if (canCancel) {
    moreActions.push({
      label: isQuotation ? "Cancel quotation" : "Cancel order",
      danger: true,
      onClick: ask("Cancel order", "Cancelled"),
    });
  }
  const [moreOpen, setMoreOpen] = React.useState(false);

  return (
      <div className="space-y-5 text-xs">
        {/* Status & Fulfillment Header */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={orderStatusLabel(liveOrder)} />
              {isCommercial && (
                <StatusBadge
                  status={
                    linkedInvoice?.status === "Overdue"
                      ? "Overdue"
                      : isPaid
                        ? "Paid"
                        : invoiceDue < liveOrder.totalAmount
                          ? "Partially Paid"
                          : "Unpaid"
                  }
                />
              )}
            </div>
            {isCommercial && (
              <div className="text-right">
                <p className="text-[11px] text-slate-500">
                  {isPaid ? "Fully paid" : "Balance due"}
                </p>
                <p
                  className={`text-base font-bold tabular-nums ${
                    isPaid ? "text-emerald-700" : "text-slate-900"
                  }`}
                >
                  {isPaid ? "✓ " + formatCurrency(liveOrder.totalAmount) : formatCurrency(invoiceDue)}
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600 sm:grid-cols-4">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>{lorryDoc ? "Date" : "Order"}: {formatDate(liveOrder.orderDate)}</span>
            </div>
            {!lorryDoc && (
              <div className="flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5 text-slate-400" />
                <span>Due: {formatDate(liveOrder.deliveryDate)}</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Warehouse className="h-3.5 w-3.5 text-slate-400" />
              <span className="truncate">
                {liveOrder.warehouseName ||
                  state.settings.warehouseName}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-slate-400" />
              <span className="truncate">
                {lorryDoc ? "By" : "Rep"}: {liveOrder.salesRepName || "System"}
              </span>
            </div>
          </div>
        </div>

        {/* Lorry */}
        {lorryDoc && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3.5 sm:grid-cols-2">
            {lorryFacts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <p className="text-[11px] text-slate-500">{label}</p>
                <p className="break-words text-sm font-semibold text-slate-900">{value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Customer & Addresses (a whole-day route sale has no customer) */}
        {!routeSale && (
        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-900 text-sm">
              {orderCustomerLabel(liveOrder, customer)}
            </p>
            <span className="font-mono text-[11px] text-slate-500">
              {customer?.code} · {customer?.paymentTerms}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 text-[11px] text-slate-600 sm:grid-cols-2">
            <div>
              <p className="font-medium text-slate-700">Billing Address</p>
              <p>
                {liveOrder.billingAddressSnapshot ||
                  customer?.billingAddress ||
                  "—"}
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-700 inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-slate-400" /> Delivery Address
              </p>
              <p>
                {liveOrder.deliveryAddressSnapshot ||
                  customer?.deliveryAddress ||
                  "—"}
              </p>
            </div>
          </div>
        </div>
        )}

        {/* Product Line Items */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center gap-1.5 font-semibold text-slate-700">
            <Package className="h-3.5 w-3.5 text-[#163b6b]" />
            Product Breakdown ({liveOrder.items.length} SKUs)
          </div>
          <div className="divide-y divide-slate-100">
            {liveOrder.items.map((item, idx) => {
              const prod = state.products.find((p) => p.id === item.productId);
              const factor =
                item.bottlesPerUnit ??
                (prod ? getPackagingBottlesPerUnit(prod, item.unit) : 1);
              const netLine =
                item.lineTotal ??
                item.quantity * item.unitPrice * (1 - item.discountPct / 100);
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between px-4 py-2.5"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {prod ? productName(prod) : item.productId}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {item.quantity} {item.unit}(s) ({item.quantity * factor}{" "}
                      ea) ·
                      Unit: {formatCurrency(item.unitPrice)} · Disc{" "}
                      {item.discountPct}%
                    </p>
                  </div>
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrency(netLine)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Financial Summary */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
          <div className="flex justify-between text-slate-600">
            <span>Gross Subtotal</span>
            <span className="tabular-nums">{formatCurrency(grossSubtotal)}</span>
          </div>
          {liveOrder.discountAmount > 0 && (
            <div className="flex justify-between text-rose-600">
              <span>Discounts</span>
              <span className="tabular-nums">
                -{formatCurrency(liveOrder.discountAmount)}
              </span>
            </div>
          )}
          {(liveOrder.taxAmount ?? 0) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Tax</span>
              <span className="tabular-nums">
                {formatCurrency(liveOrder.taxAmount ?? 0)}
              </span>
            </div>
          )}
          {(liveOrder.deliveryCharge ?? 0) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Delivery Charge</span>
              <span className="tabular-nums">
                {formatCurrency(liveOrder.deliveryCharge ?? 0)}
              </span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
            <span>Grand Total</span>
            <span className="tabular-nums">
              {formatCurrency(liveOrder.totalAmount)}
            </span>
          </div>
          {(liveOrder.advancePaymentAmount ?? 0) > 0 && (
            <div className="flex justify-between text-emerald-700 font-medium">
              <span>Advance Paid</span>
              <span className="tabular-nums">
                {formatCurrency(liveOrder.advancePaymentAmount ?? 0)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-amber-700 font-semibold">
            <span>Outstanding Balance</span>
            <span className="tabular-nums">{formatCurrency(invoiceDue)}</span>
          </div>
        </div>

        {/* Notes */}
        {(liveOrder.notes || liveOrder.internalNotes) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {liveOrder.notes && (
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="font-semibold text-slate-700 mb-1">
                  {lorryDoc ? "Notes" : "Customer Notes"}
                </p>
                <p className="text-slate-600">{liveOrder.notes}</p>
              </div>
            )}
            {liveOrder.internalNotes && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <p className="font-semibold text-amber-900 mb-1">
                  Internal Ops Notes
                </p>
                <p className="text-amber-800">{liveOrder.internalNotes}</p>
              </div>
            )}
          </div>
        )}

        {/* Payments */}
        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <p className="font-semibold text-slate-800 flex items-center gap-1.5">
            <Receipt className="h-3.5 w-3.5 text-[#163b6b]" />
            Payments
          </p>
          {!linkedInvoice ? (
            <p className="text-slate-500">
              {(liveOrder.advancePaymentAmount ?? 0) > 0
                ? `Advance received: ${formatCurrency(liveOrder.advancePaymentAmount ?? 0)}. `
                : "No payments yet. "}
              The invoice is created automatically when the order is completed.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <div>
                  <span className="font-mono font-semibold text-slate-900">
                    {linkedInvoice.invoiceNumber}
                  </span>{" "}
                  <span className="text-slate-500">
                    · Due {formatDate(linkedInvoice.dueDate)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-semibold">
                    Paid {formatCurrency(linkedInvoice.paidAmount)} /{" "}
                    {formatCurrency(linkedInvoice.totalAmount)}
                  </span>
                  <StatusBadge status={linkedInvoice.status} />
                </div>
              </div>
              {linkedPayments.length > 0 && (
                <div className="space-y-1">
                  {linkedPayments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-600 border-b border-slate-100 last:border-0"
                    >
                      <span>
                        <strong className="font-mono text-slate-800">
                          {p.receiptNumber}
                        </strong>{" "}
                        · {p.method} · {formatDate(p.date)}
                      </span>
                      <span className="tabular-nums font-semibold text-emerald-700">
                        {formatCurrency(
                          p.allocations.find(
                            (a) => a.invoiceId === linkedInvoice.id
                          )?.amount ?? p.amount
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Inline Confirmation Prompt for Sensitive Transitions */}
        {confirmAction && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
            <p className="font-semibold text-amber-900">
              {confirmAction.label}?
            </p>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                reasonRequired
                  ? "Reason (required for audit trail)..."
                  : "Optional reason or audit note..."
              }
            />
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setConfirmAction(null);
                  setReason("");
                }}
              >
                Back
              </Button>
              <Button
                size="sm"
                variant={
                  confirmAction.next === "Cancelled" ||
                  confirmAction.next === "Rejected"
                    ? "destructive"
                    : "emerald"
                }
                disabled={busy || (reasonRequired && !reason.trim())}
                onClick={() => void runTransition(confirmAction.next, reason.trim() || undefined)}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy ? "Working..." : `Yes, ${confirmAction.label.toLowerCase()}`}
              </Button>
            </div>
          </div>
        )}

        {/* Action bar: one primary next step + More */}
        <div className="sticky bottom-0 -mx-1 flex items-center gap-2 border-t border-slate-200 bg-white/95 px-1 pt-3 pb-1 backdrop-blur">
          {primary ? (
            <Button
              variant="emerald"
              className="flex-1"
              disabled={busy}
              onClick={primary.onClick}
            >
              {primary.icon}
              {busy ? "Working..." : primary.label}
            </Button>
          ) : (
            <p className="flex-1 text-[11px] font-medium text-slate-500">
              {isPaid
                ? "✓ Completed and fully paid — nothing left to do."
                : liveOrder.status === "Pending Approval"
                  ? "Waiting for a manager to approve the discount."
                  : liveOrder.status === "Cancelled" || liveOrder.status === "Rejected"
                    ? `This order was ${liveOrder.status.toLowerCase()}.`
                    : "No action needed."}
            </p>
          )}
          <div className="relative">
            <Button
              variant="outline"
              onClick={() => setMoreOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
            >
              More
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            {moreOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setMoreOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute bottom-full right-0 z-20 mb-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
                >
                  {moreActions.map((a, i) => (
                    <React.Fragment key={a.label}>
                      {a.danger && !moreActions[i - 1]?.danger && (
                        <div className="my-1 border-t border-slate-100" />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          a.onClick();
                        }}
                        className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs font-medium ${
                          a.danger
                            ? "text-rose-600 hover:bg-rose-50"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {a.icon}
                        {a.label}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <CollectOrderPaymentModal
          open={Boolean(collectPrompt)}
          onClose={() => setCollectPrompt(null)}
          order={liveOrder}
          pendingStatusTransition={collectPrompt?.markStatus ?? null}
          onSuccess={(res) => {
            setConfirmAction(null);
            onFeedback(res);
          }}
        />
      </div>
  );
}
