"use client";

import * as React from "react";
import {
  Ban,
  Banknote,
  Download,
  FileMinus,
  Printer,
  Receipt,
  Search,
} from "lucide-react";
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
import { CollectOrderPaymentModal } from "@/components/payments/collect-order-payment-modal";
import { SamsonsInvoiceDocument } from "@/components/invoices/samsons-invoice-document";
import { buildInvoiceDocData } from "@/lib/samsons-invoice-mapper";
import { downloadSamsonsInvoicePdf } from "@/lib/samsons-invoice-pdf";
import { formatCurrency, formatDate } from "@/lib/utils";
import { LORRY_KIND_LABEL, lorryKind, type LorryKind } from "@/lib/order-status";

export function InvoicesView() {
  const { state, hasPermission, createCreditNote, voidInvoice } = useErp();
  const canWrite = hasPermission("invoices:write");
  const canPay = hasPermission("payments:write");

  const [tab, setTab] = React.useState<string>("All");
  const [search, setSearch] = React.useState("");
  const [customerFilter, setCustomerFilter] = React.useState("All");
  const [source, setSource] = React.useState<"Normal" | "Lorry">("Normal");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [previewInv, setPreviewInv] = React.useState<SalesInvoice | null>(null);
  const [collectInv, setCollectInv] = React.useState<SalesInvoice | null>(null);
  const [confirmVoid, setConfirmVoid] = React.useState(false);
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

  // Lorry documents: End Day day sales, outlet route credit and exchange price increases.
  const orderById = React.useMemo(() => new Map(state.orders.map((o) => [o.id, o])), [state.orders]);
  const tripById = React.useMemo(() => new Map((state.routeTrips ?? []).map((t) => [t.id, t])), [state.routeTrips]);
  const invoiceKind = React.useCallback(
    (inv: SalesInvoice): LorryKind | null => {
      const o = orderById.get(inv.orderId);
      return lorryKind(o) ?? (o?.routeId ? "sale" : null);
    },
    [orderById]
  );
  const sectionInvoices = React.useMemo(
    () => state.invoices.filter((inv) => (invoiceKind(inv) !== null) === (source === "Lorry")),
    [state.invoices, invoiceKind, source]
  );
  const otherCount = state.invoices.length - sectionInvoices.length;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return sectionInvoices.filter((inv) => {
      if (tab !== "All" && tab !== "CreditNotes" && inv.status !== tab) {
        return false;
      }
      if (customerFilter !== "All" && inv.customerId !== customerFilter) {
        return false;
      }
      if (dateFrom && inv.issueDate < dateFrom) return false;
      if (dateTo && inv.issueDate > dateTo) return false;
      if (!q) return true;
      const custName =
        inv.customerNameSnapshot ??
        state.customers.find((c) => c.id === inv.customerId)?.name ??
        "";
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        custName.toLowerCase().includes(q)
      );
    });
  }, [sectionInvoices, state.customers, tab, customerFilter, dateFrom, dateTo, search]);

  const activeInvoices = React.useMemo(
    () => sectionInvoices.filter((i) => i.status !== "Voided"),
    [sectionInvoices]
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

  const handleExportCsv = () => {
    const headers = [
      "Invoice Number",
      "Customer",
      "Issue Date",
      "Due Date",
      "Subtotal",
      "Discount",
      "Tax",
      "Delivery Charge",
      "Credit Notes",
      "Total",
      "Paid",
      "Balance Due",
      "Status",
    ];
    const rows = filtered.map((inv) => {
      const custName =
        inv.customerNameSnapshot ??
        state.customers.find((c) => c.id === inv.customerId)?.name ??
        inv.customerId;
      return [
        inv.invoiceNumber,
        custName,
        inv.issueDate,
        inv.dueDate,
        inv.subtotal,
        inv.discountAmount,
        inv.taxAmount ?? 0,
        inv.deliveryCharge ?? 0,
        inv.creditNoteAmount,
        inv.totalAmount,
        inv.paidAmount,
        Math.max(0, inv.totalAmount - inv.paidAmount),
        inv.status,
      ].join(",");
    });
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drinkflow-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const invoiceColumns: ColumnDef<SalesInvoice>[] = [
    {
      key: "inv",
      header: "Invoice",
      sortValue: (i) => i.issueDate + i.invoiceNumber,
      cell: (i) => (
        <div className="whitespace-nowrap">
          <p className="font-mono text-[13px] font-semibold text-slate-900">{i.invoiceNumber}</p>
          <p className="text-[11px] text-slate-400">{formatDate(i.issueDate)}</p>
        </div>
      ),
    },
    {
      key: "cust",
      header: source === "Lorry" ? "Customer / Lorry" : "Customer",
      sortValue: (i) => i.customerNameSnapshot ?? "",
      cell: (i) => {
        const custName =
          i.customerNameSnapshot ??
          state.customers.find((c) => c.id === i.customerId)?.name ??
          i.customerId;
        const kind = invoiceKind(i);
        if (kind) {
          const o = orderById.get(i.orderId);
          const trip = o?.tripId ? tripById.get(o.tripId) : undefined;
          const walkIn = state.customers.find((c) => c.id === i.customerId)?.code === "CUS-WALKIN";
          return (
            <div className="min-w-0 max-w-[260px]">
              <p className="truncate font-medium text-slate-800">{kind === "sale" && walkIn ? "Route sale" : custName}</p>
              <p className="truncate text-[11px] text-slate-400">
                <span className={kind === "sale" ? "font-medium text-emerald-700" : "font-medium text-violet-700"}>{LORRY_KIND_LABEL[kind]}</span>
                {trip ? ` · ${trip.vehicleRegistration} · ${trip.tripNumber}` : ""}
              </p>
            </div>
          );
        }
        return (
          <div className="min-w-0 max-w-[260px]">
            <p className="truncate font-medium text-slate-800">{custName}</p>
            {i.salesRepName && <p className="truncate text-[11px] text-slate-400">Rep: {i.salesRepName}</p>}
          </div>
        );
      },
    },
    {
      key: "total",
      header: "Amount",
      align: "right",
      sortValue: (i) => i.totalAmount,
      cell: (i) => {
        const partly = i.paidAmount > 0 && i.paidAmount < i.totalAmount;
        return (
          <div className="whitespace-nowrap tabular-nums">
            <p className="font-semibold text-slate-900">{formatCurrency(i.totalAmount)}</p>
            {partly && <p className="text-[11px] text-emerald-700">Paid {formatCurrency(i.paidAmount)}</p>}
          </div>
        );
      },
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      sortValue: (i) => Math.max(0, i.totalAmount - i.paidAmount),
      cell: (i) => {
        const due = i.status === "Voided" ? 0 : Math.max(0, i.totalAmount - i.paidAmount);
        const sale = invoiceKind(i) === "sale";
        return (
          <div className="whitespace-nowrap tabular-nums">
            {due > 0 ? (
              <p className="font-semibold text-amber-700">{formatCurrency(due)}</p>
            ) : (
              <p className="text-slate-300">—</p>
            )}
            <p className={`text-[11px] ${i.status === "Overdue" ? "font-medium text-rose-600" : "text-slate-400"}`}>
              {sale ? "Settled at End Day" : due > 0 ? `Due ${formatDate(i.dueDate)}` : ""}
            </p>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      align: "center",
      sortValue: (i) => i.status,
      cell: (i) => (
        <div className="whitespace-nowrap">
          <StatusBadge status={invoiceKind(i) === "sale" && i.status === "Paid" ? "Settled" : i.status} />
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (i) => {
        const due = Math.max(0, i.totalAmount - i.paidAmount);
        // Day sales are settled at End Day, not collected here.
        const canCollectInv =
          canPay && invoiceKind(i) !== "sale" && i.status !== "Voided" && i.status !== "Paid" && due > 0;
        return (
          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
            {canCollectInv && (
              <button
                type="button"
                title={`Collect ${formatCurrency(due)}`}
                aria-label="Collect payment"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollectInv(i);
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Banknote className="h-3.5 w-3.5" />
                Collect
              </button>
            )}
            <button
              type="button"
              title="View / print PDF"
              aria-label="View or print invoice"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmVoid(false);
                setPreviewInv(i);
              }}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <Printer className="h-4 w-4" />
            </button>
          </div>
        );
      },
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
  const previewOrder = activePreviewInv
    ? state.orders.find((o) => o.id === activePreviewInv.orderId)
    : null;
  const previewPayments = activePreviewInv
    ? state.customerPayments.filter((p) =>
        p.allocations.some((a) => a.invoiceId === activePreviewInv.id)
      )
    : [];
  const previewCreditNotes = activePreviewInv
    ? state.creditNotes.filter((cn) => cn.invoiceId === activePreviewInv.id)
    : [];
  const previewActivities = activePreviewInv
    ? state.activityLogs.filter((a) =>
        a.details.includes(activePreviewInv.invoiceNumber)
      )
    : [];

  const [exportingPdf, setExportingPdf] = React.useState(false);

  const previewInvoiceData = activePreviewInv
    ? buildInvoiceDocData({
        invoice: activePreviewInv,
        order: previewOrder ?? undefined,
        customer: previewCustomer ?? undefined,
        products: state.products,
      })
    : null;

  const handleExportPdf = async () => {
    if (!previewInvoiceData) return;
    setExportingPdf(true);
    try {
      await downloadSamsonsInvoicePdf(previewInvoiceData);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoice Management"
        description="Track invoices, historical snapshots, payment history, credit notes, and printable PDF documents."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            {canWrite && (
              <Button variant="outline" onClick={openCreditNoteModal}>
                <FileMinus className="h-4 w-4" />
                Issue Credit Note
              </Button>
            )}
          </div>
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

      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {(["Normal", "Lorry"] as const).map((k) => {
          const shown = source === k ? sectionInvoices.length : otherCount;
          return (
            <button
              key={k}
              type="button"
              onClick={() => { setSource(k); setTab("All"); }}
              className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold ${source === k ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {k === "Lorry" ? "Lorry / Van Invoices" : "Normal Invoices"} <span className="ml-1 opacity-70">{shown}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Total Invoiced"
          value={formatCurrency(totalBilled)}
          sublabel={`${sectionInvoices.length} ${source === "Lorry" ? "lorry" : "normal"} invoices`}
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
          <div className="flex flex-col gap-3">
            <Tabs
              active={tab}
              onChange={setTab}
              tabs={[
                { id: "All", label: "All Invoices", count: sectionInvoices.length },
                { id: "Unpaid", label: "Unpaid" },
                { id: "Partially Paid", label: "Partially Paid" },
                { id: "Overdue", label: "Overdue" },
                { id: "Paid", label: "Paid" },
                { id: "Voided", label: "Voided" },
                {
                  id: "CreditNotes",
                  label: "Credit Notes",
                  count: state.creditNotes.length,
                },
              ]}
            />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search invoice # or customer..."
                  className="pl-9"
                />
              </div>
              <Select
                aria-label="Filter invoices by customer"
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
              >
                <option value="All">All Customers</option>
                {state.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <Input
                type="date"
                aria-label="Issue date from"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <Input
                type="date"
                aria-label="Issue date to"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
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
              onRowClick={(i) => {
                setConfirmVoid(false);
                setPreviewInv(i);
              }}
            />
          )}
        </CardContent>
      </Card>

      {/* Printable Invoice Details & PDF Modal */}
      <Modal
        open={Boolean(activePreviewInv && previewInvoiceData)}
        onClose={() => setPreviewInv(null)}
        title={`Invoice ${activePreviewInv?.invoiceNumber ?? ""}`}
        size="2xl"
        printable
      >
        {activePreviewInv && previewInvoiceData && (
          <div className="space-y-5 text-xs">
            <SamsonsInvoiceDocument data={previewInvoiceData} />

            {/* Payment & Credit Note History (screen only) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-slate-100 no-print">
              <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                <p className="font-semibold text-slate-800">
                  Payment Allocations ({previewPayments.length})
                </p>
                {previewPayments.length === 0 ? (
                  <p className="text-slate-400">No payments allocated yet.</p>
                ) : (
                  previewPayments.map((p) => {
                    const alloc = p.allocations.find(
                      (a) => a.invoiceId === activePreviewInv.id
                    );
                    return (
                      <div
                        key={p.id}
                        className="flex justify-between text-[11px] text-slate-600"
                      >
                        <span>
                          <span className="font-mono text-slate-800">
                            {p.receiptNumber}
                          </span>{" "}
                          ({p.method}) · {formatDate(p.date)}
                        </span>
                        <span className="font-semibold text-emerald-700 tabular-nums">
                          {formatCurrency(alloc?.amount ?? p.amount)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                <p className="font-semibold text-slate-800">
                  Invoice Activity &amp; Credit Notes
                </p>
                {previewCreditNotes.map((cn) => (
                  <div
                    key={cn.id}
                    className="flex justify-between text-[11px] text-emerald-700"
                  >
                    <span>
                      {cn.creditNoteNumber}: {cn.reason}
                    </span>
                    <span className="tabular-nums font-semibold">
                      -{formatCurrency(cn.amount)}
                    </span>
                  </div>
                ))}
                {previewActivities.length === 0 &&
                previewCreditNotes.length === 0 ? (
                  <p className="text-slate-400">No activity recorded.</p>
                ) : (
                  previewActivities.map((act) => (
                    <p key={act.id} className="text-[11px] text-slate-500">
                      {act.timestamp} · <strong>{act.action}</strong> (
                      {act.userName})
                    </p>
                  ))
                )}
              </div>
            </div>

            {confirmVoid && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2 no-print">
                <span className="text-rose-800 font-medium">
                  Void {activePreviewInv.invoiceNumber}? This reverses customer AR
                  and detaches the order invoice link.
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmVoid(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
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
                    Confirm Void
                  </Button>
                </div>
              </div>
            )}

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
                      onClick={() => setConfirmVoid(true)}
                    >
                      <Ban className="h-4 w-4" />
                      Void Invoice
                    </Button>
                  )}
              </div>
              <div className="flex flex-wrap gap-2">
                {canPay &&
                  activePreviewInv.status !== "Voided" &&
                  activePreviewInv.status !== "Paid" &&
                  activePreviewInv.totalAmount > activePreviewInv.paidAmount && (
                    <Button
                      type="button"
                      variant="emerald"
                      onClick={() => setCollectInv(activePreviewInv)}
                    >
                      <Banknote className="h-4 w-4" />
                      Collect Payment
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPreviewInv(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={exportingPdf}
                  onClick={() => void handleExportPdf()}
                >
                  <Download className="h-4 w-4" />
                  {exportingPdf ? "Generating PDF..." : "Export PDF"}
                </Button>
                <Button type="button" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print Invoice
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

      <CollectOrderPaymentModal
        open={Boolean(collectInv)}
        onClose={() => setCollectInv(null)}
        invoice={collectInv}
        onSuccess={(res) => setFeedback(res)}
      />
    </div>
  );
}
