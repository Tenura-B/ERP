"use client";

import * as React from "react";
import { Banknote, CheckCircle2, CreditCard, Receipt, Wallet } from "lucide-react";
import { useErp, type ActionResult } from "@/store/erp-store";
import type { PaymentMethod, SalesInvoice, SalesOrder } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency } from "@/lib/utils";

interface CollectOrderPaymentModalProps {
  open: boolean;
  onClose: () => void;
  order?: SalesOrder | null;
  invoice?: SalesInvoice | null;
  /** When set (e.g. marking a Cash order Delivered/Completed), lets the user settle payment + status together or advance status alone. */
  pendingStatusTransition?: "Delivered" | "Completed" | null;
  onSuccess?: (res: ActionResult) => void;
}

const COLLECT_METHODS: PaymentMethod[] = [
  "Cash",
  "Bank Transfer",
  "Card",
  "Cheque",
  "Online Payment",
  "Customer Credit",
];

export function CollectOrderPaymentModal({
  open,
  onClose,
  order,
  invoice,
  pendingStatusTransition,
  onSuccess,
}: CollectOrderPaymentModalProps) {
  const {
    state,
    advanceOrderStatus,
    collectOrderPayment,
    recordCustomerPayment,
  } = useErp();

  const liveOrder = order
    ? state.orders.find((o) => o.id === order.id) ?? order
    : null;
  const linkedInvoice = invoice
    ? state.invoices.find((i) => i.id === invoice.id) ?? invoice
    : liveOrder?.invoiceId
      ? state.invoices.find((i) => i.id === liveOrder.invoiceId) ?? null
      : null;

  const customerId = linkedInvoice?.customerId ?? liveOrder?.customerId ?? "";
  const customer = state.customers.find((c) => c.id === customerId);

  const totalAmount = linkedInvoice
    ? linkedInvoice.totalAmount
    : liveOrder?.totalAmount ?? 0;
  const alreadyPaid = linkedInvoice
    ? linkedInvoice.paidAmount
    : Math.min(totalAmount, liveOrder?.advancePaymentAmount ?? 0);
  const balanceDue = Math.max(
    0,
    Math.round((totalAmount - alreadyPaid) * 100) / 100
  );

  const [method, setMethod] = React.useState<PaymentMethod>("Cash");
  const [amount, setAmount] = React.useState("");
  const [cashTendered, setCashTendered] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [submitting, setSubmitting] = React.useState<false | "pay" | "status_only">(
    false
  );
  const [formError, setFormError] = React.useState<string | null>(null);

  const entityKey = `${liveOrder?.id ?? ""}-${linkedInvoice?.id ?? ""}-${pendingStatusTransition ?? ""}-${open}`;
  // Reset form when the modal opens or its target changes (state adjusted
  // during render, not in an effect, to avoid cascading renders).
  const [prevKey, setPrevKey] = React.useState("");
  if (open && prevKey !== entityKey) {
    setPrevKey(entityKey);
    setFormError(null);
    setMethod("Cash");
    setAmount(balanceDue > 0 ? String(balanceDue) : "");
    setCashTendered("");
    setReference(
      liveOrder
        ? `Order ${liveOrder.orderNumber}`
        : linkedInvoice
          ? `Invoice ${linkedInvoice.invoiceNumber}`
          : ""
    );
  }

  const numericAmount = Math.round((Number(amount) || 0) * 100) / 100;
  const tenderedNum = Math.round((Number(cashTendered) || 0) * 100) / 100;
  const changeDue =
    method === "Cash" && cashTendered !== ""
      ? Math.max(0, Math.round((tenderedNum - numericAmount) * 100) / 100)
      : 0;
  const availableCredit = customer?.creditBalance ?? 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (balanceDue <= 0) {
      setFormError("This bill has no remaining balance due.");
      return;
    }
    if (numericAmount <= 0 || numericAmount > balanceDue + 0.001) {
      setFormError(
        `Amount must be between LKR 1 and ${formatCurrency(balanceDue)}.`
      );
      return;
    }
    if (
      method === "Customer Credit" &&
      numericAmount > availableCredit + 0.001
    ) {
      setFormError(
        `Customer only has ${formatCurrency(availableCredit)} available credit balance.`
      );
      return;
    }
    if (method === "Cash" && cashTendered !== "" && tenderedNum < numericAmount) {
      setFormError(
        `Cash tendered (${formatCurrency(tenderedNum)}) cannot be less than ${formatCurrency(numericAmount)}.`
      );
      return;
    }

    setSubmitting("pay");
    try {
      const idemKey = `col-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const res = liveOrder
        ? await collectOrderPayment(liveOrder.id, {
            method,
            amount: numericAmount,
            amountTendered:
              method === "Cash" && cashTendered !== "" ? tenderedNum : undefined,
            reference: reference.trim() || undefined,
            markStatus: pendingStatusTransition ?? undefined,
            idempotencyKey: idemKey,
          })
        : linkedInvoice
          ? await recordCustomerPayment({
              customerId: linkedInvoice.customerId,
              method,
              type: "Payment",
              amount: numericAmount,
              allocations: [{ invoiceId: linkedInvoice.id, amount: numericAmount }],
              reference: reference.trim() || undefined,
              idempotencyKey: idemKey,
            })
          : { ok: false, message: "No target order or invoice selected." };

      if (res.ok) {
        onSuccess?.(res);
        onClose();
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdvanceStatusOnly = async () => {
    if (!liveOrder || !pendingStatusTransition) return;
    setFormError(null);
    setSubmitting("status_only");
    try {
      const res = await advanceOrderStatus(
        liveOrder.id,
        pendingStatusTransition
      );
      if (res.ok) {
        onSuccess?.(res);
        onClose();
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const title = pendingStatusTransition
    ? `${pendingStatusTransition === "Delivered" ? "Deliver" : "Complete"} Cash Order · ${liveOrder?.orderNumber ?? ""}`
    : linkedInvoice
      ? `Collect Payment · ${linkedInvoice.invoiceNumber}`
      : `Collect Payment · ${liveOrder?.orderNumber ?? ""}`;

  const description = pendingStatusTransition
    ? "This is a Cash order. Collect payment now to generate/settle the invoice automatically, or mark status only."
    : linkedInvoice
      ? "Record full or partial payment against this sales invoice."
      : "Generates the sales invoice (applying any advance paid) and posts payment to the customer ledger.";

  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {formError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-800">
            {formError}
          </div>
        )}

        {/* Bill & Safeguard Summary */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-900 text-sm">
                {customer?.name ?? linkedInvoice?.customerNameSnapshot ?? customerId}
              </p>
              <p className="text-[11px] text-slate-500">
                {liveOrder ? `${liveOrder.orderNumber} (${liveOrder.paymentType})` : ""}
                {liveOrder && linkedInvoice ? " · " : ""}
                {linkedInvoice
                  ? linkedInvoice.invoiceNumber
                  : "Invoice will auto-generate on save"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {liveOrder && <StatusBadge status={liveOrder.status} />}
              <StatusBadge
                status={
                  linkedInvoice
                    ? linkedInvoice.status
                    : alreadyPaid > 0
                      ? "Partially Paid"
                      : "Unbilled"
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-2 text-[11px] tabular-nums">
            <div>
              <span className="text-slate-500 block">Order / Bill Total</span>
              <span className="font-semibold text-slate-800">
                {formatCurrency(totalAmount)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Already Paid</span>
              <span className="font-semibold text-emerald-700">
                {formatCurrency(alreadyPaid)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Remaining Due</span>
              <span className="font-bold text-amber-700">
                {formatCurrency(balanceDue)}
              </span>
            </div>
          </div>

          {availableCredit > 0 && (
            <p className="text-[11px] text-emerald-700 font-medium pt-0.5 tabular-nums">
              Available Customer Advance Credit: {formatCurrency(availableCredit)}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>Payment Method *</Label>
            <Select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
            >
              {COLLECT_METHODS.map((m) => (
                <option
                  key={m}
                  value={m}
                  disabled={m === "Customer Credit" && availableCredit <= 0}
                >
                  {m}
                  {m === "Customer Credit"
                    ? ` (${formatCurrency(availableCredit)} avail)`
                    : ""}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <Label className="mb-0">Amount to Collect (LKR) *</Label>
              {balanceDue > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(balanceDue))}
                  className="text-[11px] font-semibold text-[#163b6b] hover:underline cursor-pointer"
                >
                  Full Due
                </button>
              )}
            </div>
            <Input
              type="number"
              min={0.01}
              max={balanceDue || undefined}
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          {method === "Cash" && (
            <div>
              <Label>Cash Tendered (Optional)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                placeholder={amount || String(balanceDue)}
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
              />
              {cashTendered !== "" && (
                <p className="mt-1 text-[11px] font-semibold text-emerald-700 tabular-nums">
                  Change Due: {formatCurrency(changeDue)}
                </p>
              )}
            </div>
          )}

          <div className={method === "Cash" ? "" : "sm:col-span-2"}>
            <Label>Reference / Receipt Note</Label>
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. Cash on delivery, BOC transfer ref..."
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div>
            {pendingStatusTransition && liveOrder && (
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(submitting)}
                onClick={() => void handleAdvanceStatusOnly()}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {submitting === "status_only"
                  ? "Updating..."
                  : `Mark ${pendingStatusTransition} Only (Unpaid)`}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(submitting)}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="emerald"
              disabled={Boolean(submitting) || balanceDue <= 0}
            >
              {method === "Cash" ? (
                <Banknote className="h-3.5 w-3.5" />
              ) : method === "Card" ? (
                <CreditCard className="h-3.5 w-3.5" />
              ) : method === "Customer Credit" ? (
                <Wallet className="h-3.5 w-3.5" />
              ) : (
                <Receipt className="h-3.5 w-3.5" />
              )}
              {submitting === "pay"
                ? "Recording..."
                : pendingStatusTransition
                  ? `Collect & Mark ${pendingStatusTransition}`
                  : "Collect Payment"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
