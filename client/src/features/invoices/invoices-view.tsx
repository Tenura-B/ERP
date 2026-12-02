"use client";

import * as React from "react";
import { Ban, FileMinus, Printer, Receipt, Search } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { CreditNote, SalesInvoice } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate } from "@/lib/utils";

export function InvoicesView() {
  const { state, hasPermission, createCreditNote, voidInvoice } = useErp();
  const canWrite = hasPermission("invoices:write");

  const [tab, setTab] = React.useState<string>("All");
  const [search, setSearch] = React.useState("");
  const [previewInv, setPreviewInv] = React.useState<SalesInvoice | null>(null);
  const [cnModalOpen, setCnModalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [cnInvoiceId, setCnInvoiceId] = React.useState("");
  const [cnAmount, setCnAmount] = React.useState("");
  const [cnReason, setCnReason] = React.useState("");

  const creditableInvoices = React.useMemo(
    () =>
      state.invoices.filter(
        (i) => i.status !== "Voided" && i.totalAmount - i.paidAmount > 0
      ),
    [state.invoices]
  );

  const selectedCnInvoice = creditableInvoices.find((i) => i.id === cnInvoiceId);
  const maxCnAllowed = selectedCnInvoice
    ? Math.max(0, selectedCnInvoice.totalAmount - selectedCnInvoice.paidAmount)
    : 0;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.invoices.filter((inv) => {
      if (tab !== "All" && tab !== "CreditNotes" && inv.status !== tab) {
        return false;
      }
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === inv.customerId);
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.invoices, state.customers, tab, search]);

  const activeInvoices = React.useMemo(
    () => state.invoices.filter((i) => i.status !== "Voided"),
    [state.invoices]
  );
  const totalBilled = activeInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalCollected = activeInvoices.reduce((s, i) => s + i.paidAmount, 0);
  const overdueAmount = activeInvoices
    .filter((i) => i.status === "Overdue")
    .reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);

  const openCreditNoteModal = () => {
    setFormError(null);
    setCnInvoiceId("");
    setCnAmount("");
    setCnReason("");
    setCnModalOpen(true);
  };

  const invoiceColumns: ColumnDef<SalesInvoice>[] = [
    {
      key: "inv",
      header: "Invoice #",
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
      cell: (i) => {
        const cust = state.customers.find((c) => c.id === i.customerId);
        return (
          <span className="font-medium text-slate-800">
            {cust?.name ?? i.customerId}
          </span>
        );
      },
    },
    {
      key: "due",
      header: "Due Date",
      cell: (i) => formatDate(i.dueDate),
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      cell: (i) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(i.totalAmount)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance Due",
      align: "right",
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
      cell: (i) => (
        <Button
          size="sm"
          variant="outline"
          onClick={(e) => {
            e.stopPropagation();
            setPreviewInv(i);
          }}
        >
          <Printer className="h-3.5 w-3.5" />
          View / Print
        </Button>
      ),
    },
  ];

  const creditNoteColumns: ColumnDef<CreditNote>[] = [
    {
      key: "num",
      header: "Credit Note #",
      cell: (c) => (
        <span className="font-mono font-semibold text-slate-900">
          {c.creditNoteNumber}
        </span>
      ),
    },
    {
      key: "cust",
      header: "Customer",
      cell: (c) =>
        state.customers.find((x) => x.id === c.customerId)?.name ?? c.customerId,
    },
    {
      key: "date",
      header: "Date",
      cell: (c) => formatDate(c.date),
    },
    {
      key: "reason",
      header: "Reason",
      cell: (c) => c.reason,
    },
    {
      key: "amount",
      header: "Credit Amount",
      align: "right",
      cell: (c) => (
        <span className="font-semibold text-emerald-700 tabular-nums">
          {formatCurrency(c.amount)}
        </span>
      ),
    },
  ];

  const handleIssueCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!cnInvoiceId) {
      setFormError("Please select a target sales invoice.");
      return;
    }
    const amt = Number(cnAmount) || 0;
    if (amt <= 0 || amt > maxCnAllowed) {
      setFormError(
        `Credit amount must be between LKR 1 and LKR ${maxCnAllowed.toLocaleString()}.`
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await createCreditNote({
        invoiceId: cnInvoiceId,
        amount: amt,
        reason: cnReason.trim(),
      });
      if (res.ok) {
        setFeedback(res);
        setCnModalOpen(false);
        setCnReason("");
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activePreviewInv = previewInv
    ? state.invoices.find((i) => i.id === previewInv.id) ?? previewInv
    : null;

  const previewCustomer = activePreviewInv
    ? state.customers.find((c) => c.id === activePreviewInv.customerId)
    : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoice Management"
        description="Track paid, unpaid, partially paid, and overdue invoices, issue credit notes, and print PDF invoices."
        actions={
          canWrite ? (
            <Button variant="outline" onClick={openCreditNoteModal}>
              <FileMinus className="h-4 w-4" />
              Issue Credit Note
            </Button>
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
          title="Total Invoiced"
          value={formatCurrency(totalBilled)}
          sublabel={`${state.invoices.length} sales invoices`}
          icon={Receipt}
          tone="navy"
        />
        <KpiCard
          title="Collected Against Invoices"
          value={formatCurrency(totalCollected)}
          sublabel="Allocated customer payments"
          icon={Receipt}
          tone="emerald"
        />
        <KpiCard
          title="Overdue Exposure"
          value={formatCurrency(overdueAmount)}
          sublabel="Requires immediate collection follow-up"
          sublabelTone={overdueAmount > 0 ? "negative" : "positive"}
          icon={Receipt}
          tone="rose"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs
              active={tab}
              onChange={setTab}
              tabs={[
                { id: "All", label: "All Invoices", count: state.invoices.length },
                { id: "Unpaid", label: "Unpaid" },
                { id: "Partially Paid", label: "Partially Paid" },
                { id: "Overdue", label: "Overdue" },
                { id: "Paid", label: "Paid" },
                { id: "Voided", label: "Voided" },
                { id: "CreditNotes", label: "Credit Notes", count: state.creditNotes.length },
              ]}
            />
            <div className="relative w-full md:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice # or customer..."
                className="pl-9"
              />
            </div>
          </div>

          {tab === "CreditNotes" ? (
            <DataTable
              data={state.creditNotes}
              columns={creditNoteColumns}
              keyExtractor={(c) => c.id}
            />
          ) : (
            <DataTable
              data={filtered}
              columns={invoiceColumns}
              keyExtractor={(i) => i.id}
              onRowClick={(i) => setPreviewInv(i)}
            />
          )}
        </CardContent>
      </Card>

      {/* Printable Invoice Modal */}
      <Modal
        open={Boolean(activePreviewInv)}
        onClose={() => setPreviewInv(null)}
        title={`Invoice ${activePreviewInv?.invoiceNumber ?? ""}`}
        size="xl"
        printable
      >
        {activePreviewInv && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-base font-bold text-slate-900">
                  {state.settings.companyName}
                </p>
                <p className="text-slate-500">{state.settings.warehouseAddress}</p>
                <p className="text-slate-500">Tax ID: {state.settings.taxId}</p>
              </div>
              <div className="text-right">
                <p className="font-mono text-sm font-bold text-[#163b6b]">
                  {activePreviewInv.invoiceNumber}
                </p>
                <p className="text-slate-500">
                  Issue: {formatDate(activePreviewInv.issueDate)}
                </p>
                <p className="text-slate-500">
                  Due: {formatDate(activePreviewInv.dueDate)}
                </p>
                <div className="mt-1">
                  <StatusBadge status={activePreviewInv.status} />
                </div>
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-700">Bill To:</p>
              <p className="text-sm font-semibold text-slate-900">
                {previewCustomer?.name}
              </p>
              <p className="text-slate-600">{previewCustomer?.billingAddress}</p>
            </div>

            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase text-slate-500">
                  <th className="px-3 py-2">Beverage SKU</th>
                  <th className="px-3 py-2">Unit</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Unit Price</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activePreviewInv.items.map((item, idx) => {
                  const prod = state.products.find((p) => p.id === item.productId);
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {prod?.name ?? item.productId}
                      </td>
                      <td className="px-3 py-2">{item.unit}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatCurrency(
                          item.quantity *
                            item.unitPrice *
                            (1 - item.discountPct / 100)
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="ml-auto w-full sm:w-64 space-y-1.5 border-t border-slate-200 pt-3">
              <div className="flex justify-between">
                <span className="text-slate-500">Subtotal</span>
                <span className="tabular-nums">
                  {formatCurrency(activePreviewInv.subtotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Discounts</span>
                <span className="tabular-nums">
                  -{formatCurrency(activePreviewInv.discountAmount)}
                </span>
              </div>
              {(activePreviewInv.taxAmount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Tax</span>
                  <span className="tabular-nums">
                    {formatCurrency(activePreviewInv.taxAmount ?? 0)}
                  </span>
                </div>
              )}
              {activePreviewInv.creditNoteAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Credit Notes</span>
                  <span className="tabular-nums">
                    -{formatCurrency(activePreviewInv.creditNoteAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1.5">
                <span>Net Total</span>
                <span className="tabular-nums">
                  {formatCurrency(activePreviewInv.totalAmount)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Paid</span>
                <span className="tabular-nums">
                  {formatCurrency(activePreviewInv.paidAmount)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-amber-700">
                <span>Balance Due</span>
                <span className="tabular-nums">
                  {formatCurrency(
                    Math.max(
                      0,
                      activePreviewInv.totalAmount - activePreviewInv.paidAmount
                    )
                  )}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-2 no-print">
              <div>
                {canWrite &&
                  activePreviewInv.status !== "Voided" &&
                  activePreviewInv.paidAmount === 0 &&
                  activePreviewInv.creditNoteAmount === 0 && (
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={submitting}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          const res = await voidInvoice(activePreviewInv.id);
                          setFeedback(res);
                          if (res.ok) setPreviewInv(null);
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    >
                      <Ban className="h-4 w-4" />
                      Void Invoice
                    </Button>
                  )}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPreviewInv(null)}
                >
                  Close
                </Button>
                <Button type="button" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print / Save PDF
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Issue Credit Note Modal */}
      <Modal
        open={cnModalOpen}
        onClose={() => setCnModalOpen(false)}
        title="Issue Credit Note"
        description="Apply an invoice correction or return credit against a sales invoice."
      >
        <form onSubmit={handleIssueCreditNote} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div>
            <Label>Target Sales Invoice *</Label>
            <Select
              required
              value={cnInvoiceId}
              onChange={(e) => setCnInvoiceId(e.target.value)}
            >
              <option value="">Select unpaid / partial invoice...</option>
              {creditableInvoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} — Balance{" "}
                  {formatCurrency(i.totalAmount - i.paidAmount)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>
              Credit Amount (LKR) *
              {selectedCnInvoice && (
                <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                  (Max {formatCurrency(maxCnAllowed)})
                </span>
              )}
            </Label>
            <Input
              type="number"
              min={1}
              max={maxCnAllowed || undefined}
              step="0.01"
              required
              placeholder="Enter credit amount"
              value={cnAmount}
              onChange={(e) => setCnAmount(e.target.value)}
            />
          </div>
          <div>
            <Label>Reason *</Label>
            <Input
              required
              value={cnReason}
              onChange={(e) => setCnReason(e.target.value)}
              placeholder="e.g. Transit breakage or pricing correction"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCnModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Issuing..." : "Issue Credit Note"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
