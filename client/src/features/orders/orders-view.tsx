"use client";

import * as React from "react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  Eye,
  Inbox,
  Plus,
  Printer,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { SalesOrder } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { isListedOrder, LORRY_KIND_LABEL, lorryKind, orderCustomerLabel, orderStatusLabel } from "@/lib/order-status";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { SamsonsInvoiceDocument } from "@/components/invoices/samsons-invoice-document";
import { buildOrderDocData } from "@/lib/samsons-invoice-mapper";
import { downloadSamsonsInvoicePdf } from "@/lib/samsons-invoice-pdf";
import { RowActionMenu } from "@/components/ui/table-controls";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils";
import { OrderFormModal } from "./order-form-modal";
import { OrderDetailDrawer } from "./order-detail-drawer";

/* Order classification — one place so list, cards and chips agree. */
const TO_CONFIRM = [
  "Draft",
  "Quotation",
  "Pending Approval",
  "Pending Confirmation",
  "On Hold",
];
const TO_COMPLETE = ["Confirmed", "Dispatched", "Delivered", "Partially Delivered"];
const CLOSED_NEGATIVE = ["Cancelled", "Rejected"];

type PaymentState = "Paid" | "Part-paid" | "Unpaid" | "Overdue" | "—";
type ViewId =
  | "all"
  | "confirm"
  | "complete"
  | "unpaid"
  | "overdue"
  | "quotations"
  | "lorry"
  | "cancelled";

const PAYMENT_TONE: Record<PaymentState, string> = {
  Paid: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Part-paid": "bg-amber-50 text-amber-700 ring-amber-200",
  Unpaid: "bg-slate-100 text-slate-700 ring-slate-200",
  Overdue: "bg-rose-50 text-rose-700 ring-rose-200",
  "—": "bg-transparent text-slate-400 ring-transparent",
};

interface Toast {
  id: number;
  ok: boolean;
  message: string;
}

export function OrdersView() {
  const { state, hasPermission } = useErp();
  const canWrite = hasPermission("orders:write");
  const todayIso = useLocalTodayIso();

  const [view, setView] = React.useState<ViewId>("all");
  const [search, setSearch] = React.useState("");
  const [customerFilter, setCustomerFilter] = React.useState("All");

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingOrder, setEditingOrder] = React.useState<SalesOrder | null>(null);
  const [selectedOrder, setSelectedOrder] = React.useState<SalesOrder | null>(null);
  const [billPreviewOrder, setBillPreviewOrder] = React.useState<SalesOrder | null>(null);
  const [exportingBillPdf, setExportingBillPdf] = React.useState(false);

  /* toasts */
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const pushToast = React.useCallback((res: { ok: boolean; message: string }) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, ok: res.ok, message: res.message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  /* keyboard: N = new order, / = search */
  const searchRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (formOpen || selectedOrder || billPreviewOrder) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if ((e.key === "n" || e.key === "N") && canWrite) {
        e.preventDefault();
        setEditingOrder(null);
        setFormOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite, formOpen, selectedOrder, billPreviewOrder]);

  const invoiceById = React.useMemo(
    () => new Map(state.invoices.map((i) => [i.id, i])),
    [state.invoices]
  );
  const orders = React.useMemo(() => state.orders.filter(isListedOrder), [state.orders]);
  const customerById = React.useMemo(
    () => new Map(state.customers.map((c) => [c.id, c])),
    [state.customers]
  );

  const isCommercial = React.useCallback(
    (o: SalesOrder) =>
      o.orderType === "Sales Order" &&
      !TO_CONFIRM.includes(o.status) &&
      !CLOSED_NEGATIVE.includes(o.status),
    []
  );

  /** Amount the customer still owes on this order. */
  const getBalance = React.useCallback(
    (o: SalesOrder): number => {
      if (!isCommercial(o)) return 0;
      const inv = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      if (inv) {
        if (inv.status === "Voided") return 0;
        return Math.max(
          0,
          inv.totalAmount - inv.paidAmount - (inv.creditNoteAmount ?? 0)
        );
      }
      return Math.max(0, o.totalAmount - (o.advancePaymentAmount ?? 0));
    },
    [invoiceById, isCommercial]
  );

  const getPayment = React.useCallback(
    (o: SalesOrder): PaymentState => {
      if (!isCommercial(o)) return "—";
      const inv = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      if (inv?.status === "Voided") return "—";
      if (inv?.status === "Overdue") return "Overdue";
      if (getBalance(o) <= 0) return "Paid";
      const paid = inv ? inv.paidAmount : (o.advancePaymentAmount ?? 0);
      return paid > 0 ? "Part-paid" : "Unpaid";
    },
    [invoiceById, getBalance, isCommercial]
  );

  const matchesView = React.useCallback(
    (o: SalesOrder, v: ViewId) => {
      switch (v) {
        case "confirm":
          return o.orderType !== "Quotation" && TO_CONFIRM.includes(o.status);
        case "complete":
          return !lorryKind(o) && TO_COMPLETE.includes(o.status);
        case "lorry":
          return lorryKind(o) !== null;
        case "unpaid":
          return getBalance(o) > 0;
        case "overdue":
          return getPayment(o) === "Overdue";
        case "quotations":
          return o.orderType === "Quotation" && !CLOSED_NEGATIVE.includes(o.status);
        case "cancelled":
          return CLOSED_NEGATIVE.includes(o.status);
        default:
          return true;
      }
    },
    [getBalance, getPayment]
  );

  const sortedOrders = React.useMemo(
    () =>
      [...orders].sort((a, b) =>
        (b.orderDate + b.orderNumber).localeCompare(a.orderDate + a.orderNumber)
      ),
    [orders]
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedOrders.filter((o) => {
      if (!matchesView(o, view)) return false;
      if (customerFilter !== "All" && o.customerId !== customerFilter) return false;
      if (!q) return true;
      const cust = customerById.get(o.customerId);
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false) ||
        (cust?.code.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sortedOrders, view, customerFilter, search, customerById, matchesView]);

  const kpis = React.useMemo(() => {
    let todaySales = 0;
    let todayCount = 0;
    let unpaid = 0;
    let unpaidCount = 0;
    let overdue = 0;
    let overdueCount = 0;
    let toConfirm = 0;
    for (const o of orders) {
      if (o.orderType !== "Quotation" && TO_CONFIRM.includes(o.status)) toConfirm++;
      if (!isCommercial(o)) continue;
      if (o.orderDate === todayIso) {
        todaySales += o.totalAmount;
        todayCount++;
      }
      const bal = getBalance(o);
      if (bal > 0) {
        unpaid += bal;
        unpaidCount++;
        if (getPayment(o) === "Overdue") {
          overdue += bal;
          overdueCount++;
        }
      }
    }
    return { todaySales, todayCount, unpaid, unpaidCount, overdue, overdueCount, toConfirm };
  }, [orders, todayIso, isCommercial, getBalance, getPayment]);

  const views: { id: ViewId; label: string }[] = [
    { id: "all", label: "All" },
    { id: "confirm", label: "To confirm" },
    { id: "complete", label: "To checkout / complete" },
    { id: "unpaid", label: "Unpaid" },
    { id: "overdue", label: "Overdue" },
    { id: "quotations", label: "Quotations" },
    { id: "lorry", label: "Lorry" },
    { id: "cancelled", label: "Cancelled" },
  ];

  const viewCounts = React.useMemo(
    () =>
      Object.fromEntries(
        views.map((v) => [v.id, orders.filter((o) => matchesView(o, v.id)).length])
      ) as Record<ViewId, number>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, matchesView]
  );

  const handleExportCsv = () => {
    const headers = ["Order #", "Type", "Customer", "Date", "Total", "Balance", "Status", "Payment"];
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = filtered.map((o) =>
      [
        o.orderNumber,
        lorryKind(o) ? LORRY_KIND_LABEL[lorryKind(o)!] : o.orderType,
        orderCustomerLabel(o, customerById.get(o.customerId)),
        o.orderDate,
        o.totalAmount,
        getBalance(o),
        o.status,
        getPayment(o),
      ]
        .map(esc)
        .join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drinkflow-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: ColumnDef<SalesOrder>[] = [
    {
      key: "orderNumber",
      header: "Order #",
      sortValue: (o) => o.orderNumber,
      cell: (o) => (
        <div className="whitespace-nowrap">
          <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
          <p className="text-[11px] text-slate-400">
            {o.orderType === "Quotation"
              ? "Quotation"
              : o.channel === "POS"
                ? "Counter sale"
                : LORRY_KIND_LABEL[lorryKind(o)!] ?? "Sales order"}
          </p>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      sortValue: (o) => orderCustomerLabel(o, customerById.get(o.customerId)),
      cell: (o) => (
        <div className="max-w-[220px]">
          <p className="truncate font-medium text-slate-900">
            {orderCustomerLabel(o, customerById.get(o.customerId))}
          </p>
          <p className="truncate text-[11px] text-slate-500">{o.paymentType}</p>
        </div>
      ),
    },
    {
      key: "date",
      header: "Date",
      sortValue: (o) => o.orderDate,
      cell: (o) => (
        <span className="whitespace-nowrap text-slate-700">{formatDate(o.orderDate)}</span>
      ),
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sortValue: (o) => o.totalAmount,
      cell: (o) => (
        <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
          {formatCurrency(o.totalAmount)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      className: "pr-6",
      sortValue: (o) => getBalance(o),
      cell: (o) => {
        const bal = getBalance(o);
        return (
          <span
            className={`whitespace-nowrap tabular-nums ${
              bal > 0 ? "font-semibold text-slate-900" : "text-slate-400"
            }`}
          >
            {bal > 0 ? formatCurrency(bal) : "—"}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      sortValue: (o) => o.status,
      cell: (o) => <StatusBadge status={orderStatusLabel(o)} />,
    },
    {
      key: "payment",
      header: "Payment",
      sortValue: (o) => getPayment(o),
      cell: (o) => {
        const p = getPayment(o);
        return (
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${PAYMENT_TONE[p]}`}
          >
            {p}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (o) => (
        <div onClick={(e) => e.stopPropagation()}>
          <RowActionMenu
            menuLabel="Order options"
            primaryAction={null}
            items={[
              {
                label: "Open order",
                icon: <Eye className="h-3.5 w-3.5 text-slate-500" />,
                onClick: () => setSelectedOrder(o),
              },
              {
                label: o.invoiceId ? "Print invoice / PDF" : "Print bill / PDF",
                icon: <Printer className="h-3.5 w-3.5 text-slate-500" />,
                onClick: () => setBillPreviewOrder(o),
              },
            ]}
          />
        </div>
      ),
    },
  ];

  const filtersActive = view !== "all" || search.trim() !== "" || customerFilter !== "All";
  const openNew = () => {
    setEditingOrder(null);
    setFormOpen(true);
  };

  const kpiButton = (target: ViewId, node: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setView(target)}
      className={`cursor-pointer rounded-xl text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#163b6b] ${
        view === target && target !== "all" ? "ring-2 ring-[#163b6b]/40" : "hover:-translate-y-0.5"
      }`}
    >
      {node}
    </button>
  );

  const liveBillOrder = billPreviewOrder
    ? state.orders.find((o) => o.id === billPreviewOrder.id) ?? billPreviewOrder
    : null;
  const billInvoice = liveBillOrder?.invoiceId
    ? invoiceById.get(liveBillOrder.invoiceId)
    : undefined;
  const billDocData = liveBillOrder
    ? buildOrderDocData({
        order: liveBillOrder,
        invoice: billInvoice,
        customer: customerById.get(liveBillOrder.customerId),
        products: state.products,
      })
    : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales & Orders"
        description="Create orders, confirm them, check out at the counter and see what's still unpaid."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
            {canWrite && (
              <Button onClick={openNew} title="New order (N)">
                <Plus className="h-4 w-4" />
                New Order
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiButton(
          "all",
          <KpiCard
            title="Today's sales"
            value={formatCurrency(kpis.todaySales)}
            sublabel={`${kpis.todayCount} order${kpis.todayCount === 1 ? "" : "s"} today`}
            icon={TrendingUp}
            tone="emerald"
          />
        )}
        {kpiButton(
          "confirm",
          <KpiCard
            title="To confirm"
            value={formatNumber(kpis.toConfirm)}
            sublabel="Drafts, approvals & on hold"
            icon={CheckCircle2}
            tone="amber"
          />
        )}
        {kpiButton(
          "unpaid",
          <KpiCard
            title="Unpaid balance"
            value={formatCurrency(kpis.unpaid)}
            sublabel={`${kpis.unpaidCount} order${kpis.unpaidCount === 1 ? "" : "s"} with balance`}
            icon={Banknote}
            tone="navy"
          />
        )}
        {kpiButton(
          "overdue",
          <KpiCard
            title="Overdue"
            value={formatCurrency(kpis.overdue)}
            sublabel={`${kpis.overdueCount} overdue invoice${kpis.overdueCount === 1 ? "" : "s"}`}
            icon={AlertTriangle}
            tone="purple"
          />
        )}
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-wrap gap-2">
            {views.map((v) => {
              const active = view === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setView(v.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-[#163b6b] bg-[#163b6b] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {v.label}
                  <span
                    className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {viewCounts[v.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order # or customer…  ( / )"
                className="pl-9"
              />
            </div>
            <Select
              aria-label="Filter by customer"
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
            >
              <option value="All">All customers</option>
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="tabular-nums">
              Showing <strong className="text-slate-700">{filtered.length}</strong> of{" "}
              {orders.length} orders · click a row to open it
            </span>
            {filtersActive && (
              <button
                type="button"
                onClick={() => {
                  setView("all");
                  setSearch("");
                  setCustomerFilter("All");
                }}
                className="cursor-pointer font-medium text-[#163b6b] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 py-14 text-center">
              <Inbox className="h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">
                {view === "unpaid" || view === "overdue"
                  ? "Nothing outstanding — all paid up 🎉"
                  : view === "confirm"
                    ? "No orders waiting for confirmation"
                    : "No orders match these filters"}
              </p>
              {canWrite && !filtersActive && (
                <Button size="sm" onClick={openNew}>
                  <Plus className="h-4 w-4" />
                  Create your first order
                </Button>
              )}
            </div>
          ) : (
            <DataTable
              data={filtered}
              columns={columns}
              keyExtractor={(o) => o.id}
              onRowClick={(o) => setSelectedOrder(o)}
            />
          )}
        </CardContent>
      </Card>

      <OrderFormModal
        open={formOpen}
        editingOrder={editingOrder}
        onClose={() => {
          setFormOpen(false);
          setEditingOrder(null);
        }}
        onSuccess={(message) => pushToast({ ok: true, message })}
      />

      <OrderDetailDrawer
        order={selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onEdit={(order) => {
          setSelectedOrder(null);
          setEditingOrder(order);
          setFormOpen(true);
        }}
        onPreviewBill={(order) => {
          setSelectedOrder(null);
          setBillPreviewOrder(order);
        }}
        onFeedback={pushToast}
      />

      <Modal
        open={Boolean(billDocData)}
        onClose={() => setBillPreviewOrder(null)}
        title={
          billInvoice
            ? `Invoice ${billInvoice.invoiceNumber}`
            : liveBillOrder
              ? `${liveBillOrder.orderType} — ${liveBillOrder.orderNumber}`
              : "Bill preview"
        }
        size="2xl"
        printable
      >
        {billDocData && (
          <div className="space-y-4 text-xs">
            <SamsonsInvoiceDocument data={billDocData} />
            <div className="no-print flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setBillPreviewOrder(null)}>
                Close
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={exportingBillPdf}
                onClick={async () => {
                  setExportingBillPdf(true);
                  try {
                    await downloadSamsonsInvoicePdf(billDocData);
                  } finally {
                    setExportingBillPdf(false);
                  }
                }}
              >
                <Download className="h-4 w-4" />
                {exportingBillPdf ? "Generating PDF..." : "Download PDF"}
              </Button>
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,360px)] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
              t.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            {t.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span className="flex-1">{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
              className="cursor-pointer opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
