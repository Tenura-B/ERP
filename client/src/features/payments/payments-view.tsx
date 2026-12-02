"use client";

import * as React from "react";
import { CreditCard, Plus, Printer, RotateCcw, Wallet } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type {
  CustomerPayment,
  PaymentMethod,
  SalesInvoice,
  SupplierInvoice,
  SupplierPayment,
} from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate } from "@/lib/utils";

export function PaymentsView() {
  const {
    state,
    hasPermission,
    recordCustomerPayment,
    reverseCustomerPayment,
    recordSupplierPayment,
  } = useErp();

  const canWrite = hasPermission("payments:write");

  const [tab, setTab] = React.useState<
    "customer" | "supplier" | "supplier_due" | "customer_due"
  >("customer");
  const [custModalOpen, setCustModalOpen] = React.useState(false);
  const [supModalOpen, setSupModalOpen] = React.useState(false);
  const [receipt, setReceipt] = React.useState<CustomerPayment | null>(null);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Customer Payment Form (clean empty defaults)
  const [customerId, setCustomerId] = React.useState("");
  const [method, setMethod] = React.useState<PaymentMethod>("Cash");
  const [amount, setAmount] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [allocations, setAllocations] = React.useState<Record<string, number>>(
    {}
  );

  // Supplier Payment Form
  const [supplierInvId, setSupplierInvId] = React.useState("");
  const [supMethod, setSupMethod] =
    React.useState<PaymentMethod>("Bank Transfer");
  const [supAmount, setSupAmount] = React.useState("");
  const [supRef, setSupRef] = React.useState("");

  // Sorted oldest first (FIFO) and excluding voided/fully-paid invoices
  const openCustomerInvoices = React.useMemo(
    () =>
      state.invoices
        .filter(
          (i) =>
            Boolean(customerId) &&
            i.customerId === customerId &&
            i.status !== "Voided" &&
            i.totalAmount > i.paidAmount
        )
        .sort((a, b) => a.issueDate.localeCompare(b.issueDate)),
    [state.invoices, customerId]
  );

  const openSupplierInvoices = React.useMemo(
    () =>
      state.supplierInvoices
        .filter((i) => i.totalAmount > i.paidAmount)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [state.supplierInvoices]
  );

  const allOpenCustomerInvoices = React.useMemo(
    () =>
      state.invoices
        .filter((i) => i.status !== "Voided" && i.totalAmount > i.paidAmount)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [state.invoices]
  );

  const selectedSupplierInvoice = openSupplierInvoices.find(
    (i) => i.id === supplierInvId
  );
  const maxSupplierPay = selectedSupplierInvoice
    ? Math.max(
        0,
        selectedSupplierInvoice.totalAmount - selectedSupplierInvoice.paidAmount
      )
    : 0;

  const autoAllocate = (totalPay: number, targetInvoices = openCustomerInvoices) => {
    let rem = Math.max(0, totalPay);
    const next: Record<string, number> = {};
    for (const inv of targetInvoices) {
      if (rem <= 0) break;
      const due = Math.max(0, inv.totalAmount - inv.paidAmount);
      const take = Math.round(Math.min(due, rem) * 100) / 100;
      next[inv.id] = take;
      rem = Math.round((rem - take) * 100) / 100;
    }
    setAllocations(next);
  };

  const sumAllocated = Object.values(allocations).reduce((s, v) => s + v, 0);
  const numericAmount = Number(amount) || 0;
  const unallocatedAmount = Math.max(
    0,
    Math.round((numericAmount - sumAllocated) * 100) / 100
  );

  const handleRecordCustomerPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!customerId) {
      setFormError("Please select a customer.");
      return;
    }
    if (numericAmount <= 0) {
      setFormError("Payment amount must be greater than zero.");
      return;
    }
    if (sumAllocated > numericAmount + 0.01) {
      setFormError(
        "Allocated invoice total cannot exceed total payment amount received."
      );
      return;
    }

    const allocList = Object.entries(allocations)
      .filter(([, amt]) => amt > 0)
      .map(([invoiceId, amt]) => ({ invoiceId, amount: amt }));

    setSubmitting(true);
    try {
      const res = await recordCustomerPayment({
        customerId,
        method,
        amount: numericAmount,
        allocations: allocList,
        reference: reference.trim() || undefined,
      });
      if (res.ok) {
        setFeedback(res);
        setCustModalOpen(false);
        setReference("");
        setAllocations({});
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedSupplierInvoice) {
      setFormError("Please select an open supplier invoice.");
      return;
    }
    const amt = Number(supAmount) || 0;
    if (amt <= 0 || amt > maxSupplierPay + 0.01) {
      setFormError(
        `Amount must be between LKR 1 and LKR ${maxSupplierPay.toLocaleString()}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await recordSupplierPayment({
        supplierId: selectedSupplierInvoice.supplierId,
        supplierInvoiceId: selectedSupplierInvoice.id,
        method: supMethod,
        amount: amt,
        reference: supRef.trim() || undefined,
      });
      if (res.ok) {
        setFeedback(res);
        setSupModalOpen(false);
        setSupRef("");
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const postedCustomerPayments = state.customerPayments.filter(
    (p) => p.status !== "Reversed"
  );
  const totalCollected = postedCustomerPayments.reduce(
    (s, p) => s + p.amount,
    0
  );
  const totalSupplierPaid = state.supplierPayments.reduce(
    (s, p) => s + p.amount,
    0
  );
  const arBalance = state.customers.reduce(
    (s, c) => s + c.outstandingBalance,
    0
  );

  const customerColumns: ColumnDef<CustomerPayment>[] = [
    {
      key: "rcp",
      header: "Receipt #",
      cell: (p) => (
        <span className="font-mono font-semibold text-slate-900">
          {p.receiptNumber}
        </span>
      ),
    },
    {
      key: "cust",
      header: "Customer",
      cell: (p) =>
        state.customers.find((c) => c.id === p.customerId)?.name ?? p.customerId,
    },
    {
      key: "date",
      header: "Date",
      sortValue: (p) => p.date,
      cell: (p) => formatDate(p.date),
    },
    {
      key: "method",
      header: "Method",
      cell: (p) => <StatusBadge status={p.method} />,
    },
    {
      key: "status",
      header: "Status",
      cell: (p) => <StatusBadge status={p.status ?? "Posted"} />,
    },
    {
      key: "alloc",
      header: "Allocated Invoices",
      cell: (p) =>
        p.allocations.length === 0
          ? "On Account"
          : p.allocations
              .map(
                (a) =>
                  state.invoices.find((i) => i.id === a.invoiceId)
                    ?.invoiceNumber ?? a.invoiceId
              )
              .join(", "),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sortValue: (p) => p.amount,
      cell: (p) => (
        <span
          className={`font-semibold tabular-nums ${
            p.status === "Reversed"
              ? "text-slate-400 line-through"
              : "text-emerald-700"
          }`}
        >
          {formatCurrency(p.amount)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (p) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setReceipt(p)}>
            <Printer className="h-3.5 w-3.5" />
            Receipt
          </Button>
          {canWrite && p.status !== "Reversed" && (
            <Button
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  setFeedback(await reverseCustomerPayment(p.id));
                } finally {
                  setSubmitting(false);
                }
              }}
              title="Reverse erroneous payment"
            >
              <RotateCcw className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const supplierColumns: ColumnDef<SupplierPayment>[] = [
    {
      key: "num",
      header: "Payment #",
      sortValue: (p) => p.paymentNumber,
      cell: (p) => (
        <span className="font-mono font-semibold text-slate-900">
          {p.paymentNumber}
        </span>
      ),
    },
    {
      key: "sup",
      header: "Supplier",
      cell: (p) =>
        state.suppliers.find((s) => s.id === p.supplierId)?.name ?? p.supplierId,
    },
    {
      key: "inv",
      header: "Invoice #",
      cell: (p) => {
        const inv = state.supplierInvoices.find(
          (i) => i.id === p.supplierInvoiceId
        );
        return (
          <span className="font-mono text-xs text-slate-700">
            {inv?.invoiceNumber ?? p.supplierInvoiceId}
          </span>
        );
      },
    },
    {
      key: "date",
      header: "Date",
      sortValue: (p) => p.date,
      cell: (p) => formatDate(p.date),
    },
    {
      key: "method",
      header: "Method & Ref",
      cell: (p) => (
        <div>
          <StatusBadge status={p.method} />
          {p.reference && (
            <p className="mt-0.5 font-mono text-[10px] text-slate-400">
              {p.reference}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount Paid",
      align: "right",
      sortValue: (p) => p.amount,
      cell: (p) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(p.amount)}
        </span>
      ),
    },
  ];

  const openSupplierBillColumns: ColumnDef<SupplierInvoice>[] = [
    {
      key: "inv",
      header: "Supplier Invoice",
      sortValue: (i) => i.invoiceNumber,
      cell: (i) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">
            {i.invoiceNumber}
          </p>
          <p className="text-[11px] text-slate-400">
            Issued {formatDate(i.issueDate)}
          </p>
        </div>
      ),
    },
    {
      key: "sup",
      header: "Supplier",
      cell: (i) => {
        const sup = state.suppliers.find((s) => s.id === i.supplierId);
        return (
          <div>
            <p className="font-medium text-slate-900">
              {sup?.name ?? i.supplierId}
            </p>
            <p className="text-[11px] text-slate-400">{sup?.paymentTerms}</p>
          </div>
        );
      },
    },
    {
      key: "dueDate",
      header: "Due Date",
      sortValue: (i) => i.dueDate,
      cell: (i) => formatDate(i.dueDate),
    },
    {
      key: "total",
      header: "Total / Paid",
      align: "right",
      cell: (i) => (
        <div className="tabular-nums text-right">
          <p className="text-slate-700">{formatCurrency(i.totalAmount)}</p>
          <p className="text-[11px] text-slate-400">
            Paid: {formatCurrency(i.paidAmount)}
          </p>
        </div>
      ),
    },
    {
      key: "dueAmt",
      header: "Balance Due",
      align: "right",
      sortValue: (i) => i.totalAmount - i.paidAmount,
      cell: (i) => (
        <span className="font-semibold text-rose-700 tabular-nums">
          {formatCurrency(Math.max(0, i.totalAmount - i.paidAmount))}
        </span>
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
        canWrite ? (
          <Button
            size="sm"
            variant="emerald"
            onClick={() => {
              setFormError(null);
              setSupplierInvId(i.id);
              setSupAmount(String(Math.max(0, i.totalAmount - i.paidAmount)));
              setSupRef("");
              setSupModalOpen(true);
            }}
          >
            Pay Now
          </Button>
        ) : null,
    },
  ];

  const openCustomerBillColumns: ColumnDef<SalesInvoice>[] = [
    {
      key: "inv",
      header: "Invoice #",
      sortValue: (i) => i.invoiceNumber,
      cell: (i) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">
            {i.invoiceNumber}
          </p>
          <p className="text-[11px] text-slate-400">
            Issued {formatDate(i.issueDate)}
          </p>
        </div>
      ),
    },
    {
      key: "cust",
      header: "Customer",
      cell: (i) =>
        state.customers.find((c) => c.id === i.customerId)?.name ?? i.customerId,
    },
    {
      key: "dueDate",
      header: "Due Date",
      sortValue: (i) => i.dueDate,
      cell: (i) => formatDate(i.dueDate),
    },
    {
      key: "dueAmt",
      header: "Balance Due",
      align: "right",
      sortValue: (i) => i.totalAmount - i.paidAmount,
      cell: (i) => (
        <span className="font-semibold text-amber-700 tabular-nums">
          {formatCurrency(Math.max(0, i.totalAmount - i.paidAmount))}
        </span>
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
        canWrite ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const due = Math.max(0, i.totalAmount - i.paidAmount);
              setFormError(null);
              setCustomerId(i.customerId);
              setAmount(String(due));
              setReference("");
              setAllocations({ [i.id]: due });
              setCustModalOpen(true);
            }}
          >
            Collect
          </Button>
        ) : null,
    },
  ];

  const pendingApBalance = openSupplierInvoices.reduce(
    (s, i) => s + Math.max(0, i.totalAmount - i.paidAmount),
    0
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payment Management"
        description="Collect cash and bank payments, allocate receipts FIFO across invoices, and settle supplier balances."
        actions={
          canWrite ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setFormError(null);
                  setSupplierInvId("");
                  setSupAmount("");
                  setSupRef("");
                  setSupModalOpen(true);
                }}
              >
                Pay Supplier
              </Button>
              <Button
                onClick={() => {
                  setFormError(null);
                  setCustomerId("");
                  setAmount("");
                  setReference("");
                  setAllocations({});
                  setCustModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Record Customer Payment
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
          title="Customer Collections"
          value={formatCurrency(totalCollected)}
          sublabel={`${state.customerPayments.length} receipts recorded`}
          icon={Wallet}
          tone="emerald"
        />
        <KpiCard
          title="Outstanding Receivables"
          value={formatCurrency(arBalance)}
          sublabel="Pending customer collections"
          icon={CreditCard}
          tone="amber"
        />
        <KpiCard
          title="Supplier Settlements"
          value={formatCurrency(totalSupplierPaid)}
          sublabel={`Pending AP: ${formatCurrency(pendingApBalance)} (${openSupplierInvoices.length} bills)`}
          icon={CreditCard}
          tone="navy"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              {
                id: "customer",
                label: "Customer Collections",
                count: state.customerPayments.length,
              },
              {
                id: "supplier",
                label: "Supplier Payments",
                count: state.supplierPayments.length,
              },
              {
                id: "supplier_due",
                label: "Open Supplier Bills",
                count: openSupplierInvoices.length,
              },
              {
                id: "customer_due",
                label: "Open Customer Invoices",
                count: allOpenCustomerInvoices.length,
              },
            ]}
          />

          {tab === "customer" && (
            <DataTable
              data={state.customerPayments}
              columns={customerColumns}
              keyExtractor={(p) => p.id}
            />
          )}
          {tab === "supplier" && (
            <DataTable
              data={state.supplierPayments}
              columns={supplierColumns}
              keyExtractor={(p) => p.id}
            />
          )}
          {tab === "supplier_due" && (
            <DataTable
              data={openSupplierInvoices}
              columns={openSupplierBillColumns}
              keyExtractor={(i) => i.id}
              emptyMessage="All supplier invoices are paid in full."
            />
          )}
          {tab === "customer_due" && (
            <DataTable
              data={allOpenCustomerInvoices}
              columns={openCustomerBillColumns}
              keyExtractor={(i) => i.id}
              emptyMessage="No unpaid or overdue customer invoices."
            />
          )}
        </CardContent>
      </Card>

      {/* Record Customer Payment + Multi-Invoice Allocation */}
      <Modal
        open={custModalOpen}
        onClose={() => setCustModalOpen(false)}
        title="Record Customer Payment"
        description="Allocate customer payment across one or multiple open invoices (FIFO)."
      >
        <form onSubmit={handleRecordCustomerPayment} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Customer *</Label>
              <Select
                required
                value={customerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCustomerId(cid);
                  setAllocations({});
                }}
              >
                <option value="">Select customer...</option>
                {state.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Due: {formatCurrency(c.outstandingBalance)})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
                <option value="Card">Card</option>
              </Select>
            </div>
            <div>
              <Label>Amount Received (LKR) *</Label>
              <Input
                type="number"
                min={1}
                step="0.01"
                required
                placeholder="Enter amount received"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Reference / Cheque #</Label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. BOC-FT-4421"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Allocate Across Open Invoices ({openCustomerInvoices.length})
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => autoAllocate(Number(amount) || 0)}
              >
                Auto-Allocate FIFO
              </Button>
            </div>
            {openCustomerInvoices.length === 0 ? (
              <p className="text-xs text-slate-500">
                {customerId
                  ? "No unpaid invoices for this customer — full amount records on customer credit balance."
                  : "Select a customer to view open invoices."}
              </p>
            ) : (
              <div className="space-y-2">
                {openCustomerInvoices.map((inv) => {
                  const due = inv.totalAmount - inv.paidAmount;
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-mono font-semibold text-slate-800">
                          {inv.invoiceNumber}{" "}
                          <span className="font-sans font-normal text-slate-400">
                            ({formatDate(inv.issueDate)})
                          </span>
                        </p>
                        <p className="text-slate-500">
                          Balance: {formatCurrency(due)}
                        </p>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        max={due}
                        step="0.01"
                        className="w-36 text-right"
                        value={allocations[inv.id] ?? 0}
                        onChange={(e) =>
                          setAllocations((prev) => ({
                            ...prev,
                            [inv.id]: Math.min(due, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}
            {numericAmount > 0 && unallocatedAmount > 0 && (
              <p className="pt-1 text-[11px] font-medium text-emerald-700 tabular-nums">
                Unallocated amount ({formatCurrency(unallocatedAmount)}) will be credited as Customer Advance Balance.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCustModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={submitting}>
              {submitting ? "Saving..." : "Save Receipt & Update AR"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title="Record Supplier Payment"
      >
        <form onSubmit={handleRecordSupplierPayment} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div>
            <Label>Supplier Invoice *</Label>
            <Select
              required
              value={supplierInvId}
              onChange={(e) => {
                const id = e.target.value;
                setSupplierInvId(id);
                const inv = openSupplierInvoices.find((x) => x.id === id);
                setSupAmount(
                  inv
                    ? String(Math.max(0, inv.totalAmount - inv.paidAmount))
                    : ""
                );
              }}
            >
              <option value="">Select open supplier invoice...</option>
              {openSupplierInvoices.map((i) => {
                const sup = state.suppliers.find((s) => s.id === i.supplierId);
                return (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNumber} — {sup?.name} (Due{" "}
                    {formatCurrency(i.totalAmount - i.paidAmount)})
                  </option>
                );
              })}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Method</Label>
              <Select
                value={supMethod}
                onChange={(e) => setSupMethod(e.target.value as PaymentMethod)}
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
                max={maxSupplierPay || undefined}
                step="0.01"
                required
                placeholder="Enter amount"
                value={supAmount}
                onChange={(e) => setSupAmount(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label>Reference</Label>
            <Input
              value={supRef}
              onChange={(e) => setSupRef(e.target.value)}
              placeholder="Transfer reference"
            />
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
              {submitting ? "Paying..." : "Pay Supplier"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable Payment Receipt */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={`Payment Receipt — ${receipt?.receiptNumber ?? ""}`}
        size="md"
        printable
      >
        {receipt && (
          <div className="space-y-4 text-xs">
            <div className="border-b border-slate-200 pb-3">
              <p className="text-sm font-bold text-slate-900">
                {state.settings.companyName}
              </p>
              <p className="text-slate-500">Official Payment Receipt</p>
            </div>
            <div className="space-y-1.5">
              <p>
                <strong>Customer:</strong>{" "}
                {state.customers.find((c) => c.id === receipt.customerId)?.name}
              </p>
              <p>
                <strong>Date:</strong> {formatDate(receipt.date)}
              </p>
              <p>
                <strong>Method:</strong> {receipt.method}
              </p>
              {receipt.reference && (
                <p>
                  <strong>Reference:</strong> {receipt.reference}
                </p>
              )}
              <p>
                <strong>Collected By:</strong> {receipt.collectedBy}
              </p>
              {receipt.allocations.length > 0 && (
                <p>
                  <strong>Applied Invoices:</strong>{" "}
                  {receipt.allocations
                    .map((a) => {
                      const inv = state.invoices.find(
                        (i) => i.id === a.invoiceId
                      );
                      return `${inv?.invoiceNumber ?? a.invoiceId} (${formatCurrency(a.amount)})`;
                    })
                    .join(", ")}
                </p>
              )}
              <p className="text-base font-bold text-emerald-700 pt-1 tabular-nums">
                Amount Paid: {formatCurrency(receipt.amount)}
              </p>
            </div>
            <div className="flex justify-end gap-2 no-print">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReceipt(null)}
              >
                Close
              </Button>
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Receipt
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
