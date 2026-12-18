"use client";

import * as React from "react";
import { AlertTriangle, CircleDollarSign, HandCoins, Search, Store } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi-card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Input, Select } from "@/components/ui/form-controls";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";
import type { Customer, CustomerPayment, SalesInvoice } from "@/types/erp";

type OpenInvoice = { inv: SalesInvoice; due: number; overdueDays: number; routeCredit: boolean };

type OutletRow = {
  customer: Customer;
  routeName?: string;
  routeColor?: string;
  open: OpenInvoice[];
  outstanding: number;
  overdue: number;
  oldestDue?: string;
  creditGiven: number;
  collected: number;
  lastPayment?: CustomerPayment;
};

const dueOf = (inv: SalesInvoice) => Math.max(0, inv.totalAmount - inv.paidAmount - (inv.creditNoteAmount ?? 0));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function OutletCreditView() {
  const { state } = useErp();
  const today = useLocalTodayIso();
  const [search, setSearch] = React.useState("");
  const [routeId, setRouteId] = React.useState("");
  const [show, setShow] = React.useState<"owing" | "overdue" | "all">("owing");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const rows = React.useMemo<OutletRow[]>(() => {
    const routeById = new Map((state.routePlans ?? []).map((r) => [r.id, r]));
    const orderType = new Map(state.orders.map((o) => [o.id, o.orderType as string]));
    const invByCustomer = new Map<string, SalesInvoice[]>();
    for (const inv of state.invoices) {
      if (inv.status === "Voided") continue;
      const list = invByCustomer.get(inv.customerId) ?? [];
      list.push(inv);
      invByCustomer.set(inv.customerId, list);
    }
    const payByCustomer = new Map<string, CustomerPayment[]>();
    for (const p of state.customerPayments) {
      if (p.status === "Reversed" || p.type === "Refund" || p.method === ("Route Credit" as string)) continue;
      const list = payByCustomer.get(p.customerId) ?? [];
      list.push(p);
      payByCustomer.set(p.customerId, list);
    }
    return state.customers
      .filter((c) => c.code !== "CUS-WALKIN")
      .map((c) => {
        const invs = invByCustomer.get(c.id) ?? [];
        const open = invs
          .map((inv) => ({
            inv,
            due: dueOf(inv),
            overdueDays: inv.dueDate && inv.dueDate < today ? daysBetween(inv.dueDate, today) : 0,
            routeCredit: orderType.get(inv.orderId) === "Route Credit",
          }))
          .filter((o) => o.due > 0.009)
          .sort((a, b) => a.inv.issueDate.localeCompare(b.inv.issueDate));
        const pays = (payByCustomer.get(c.id) ?? []).sort((a, b) => b.date.localeCompare(a.date));
        const route = c.routeId ? routeById.get(c.routeId) : undefined;
        return {
          customer: c,
          routeName: route?.name,
          routeColor: route?.color,
          open,
          outstanding: open.reduce((s, o) => s + o.due, 0),
          overdue: open.filter((o) => o.overdueDays > 0).reduce((s, o) => s + o.due, 0),
          oldestDue: open.find((o) => o.overdueDays > 0)?.inv.dueDate ?? open[0]?.inv.dueDate,
          creditGiven: invs.filter((i) => orderType.get(i.orderId) === "Route Credit").reduce((s, i) => s + i.totalAmount, 0),
          collected: pays.reduce((s, p) => s + p.amount, 0),
          lastPayment: pays[0],
        };
      });
  }, [state.customers, state.invoices, state.customerPayments, state.orders, state.routePlans, today]);

  const filtered = rows.filter((r) => {
    if (routeId && r.customer.routeId !== routeId) return false;
    if (show === "owing" && r.outstanding <= 0) return false;
    if (show === "overdue" && r.overdue <= 0) return false;
    const q = search.trim().toLowerCase();
    return !q || r.customer.name.toLowerCase().includes(q) || r.customer.phone.includes(q) || r.customer.code.toLowerCase().includes(q);
  });

  const total = (f: (r: OutletRow) => number) => filtered.reduce((s, r) => s + f(r), 0);
  const monthStart = today.slice(0, 8) + "01";
  const monthCollected = state.customerPayments
    .filter((p) => p.date >= monthStart && p.status !== "Reversed" && p.type !== "Refund" && p.method !== ("Route Credit" as string))
    .filter((p) => rows.some((r) => r.customer.id === p.customerId))
    .reduce((s, p) => s + p.amount, 0);

  const columns: ColumnDef<OutletRow>[] = [
    {
      key: "outlet",
      header: "Outlet",
      sortValue: (r) => r.customer.name,
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.customer.name}</p>
          <p className="flex items-center gap-1 text-[11px] text-slate-500">
            {r.routeName && <span className="h-2 w-2 rounded-full" style={{ background: r.routeColor }} />}
            {r.routeName ?? "No route"} · {r.customer.phone}
          </p>
        </div>
      ),
    },
    { key: "bills", header: "Open bills", align: "right", sortValue: (r) => r.open.length, cell: (r) => r.open.length || "—" },
    {
      key: "outstanding",
      header: "Outstanding",
      align: "right",
      sortValue: (r) => r.outstanding,
      cell: (r) => <span className="font-semibold tabular-nums">{r.outstanding ? formatCurrency(r.outstanding) : "—"}</span>,
    },
    {
      key: "overdue",
      header: "Overdue",
      align: "right",
      sortValue: (r) => r.overdue,
      cell: (r) => <span className={`tabular-nums ${r.overdue ? "font-semibold text-rose-600" : "text-slate-400"}`}>{r.overdue ? formatCurrency(r.overdue) : "—"}</span>,
    },
    {
      key: "limit",
      header: "Credit limit",
      align: "right",
      sortValue: (r) => r.customer.creditLimit,
      cell: (r) => {
        const over = r.customer.creditLimit > 0 && r.outstanding > r.customer.creditLimit;
        return <span className={`tabular-nums ${over ? "font-semibold text-amber-600" : ""}`}>{r.customer.creditLimit ? formatCurrency(r.customer.creditLimit) : "—"}</span>;
      },
    },
    {
      key: "last",
      header: "Last payment",
      sortValue: (r) => r.lastPayment?.date ?? "",
      cell: (r) =>
        r.lastPayment ? (
          <div>
            <p className="tabular-nums">{formatCurrency(r.lastPayment.amount)}</p>
            <p className="text-[11px] text-slate-500">{formatDate(r.lastPayment.date)} · {r.lastPayment.method}</p>
          </div>
        ) : (
          <span className="text-slate-400">Never</span>
        ),
    },
  ];

  const selected = rows.find((r) => r.customer.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Outlet Credit"
        description="What every outlet owes, which bills are open, and each instalment they have paid. Credit given and collected on lorry trips shows here as soon as the day is settled."
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4">
        <KpiCard title="Outstanding" value={formatCurrency(total((r) => r.outstanding))} sublabel={`${filtered.filter((r) => r.outstanding > 0).length} outlet(s) owe money`} icon={CircleDollarSign} tone="navy" />
        <KpiCard
          title="Overdue"
          value={formatCurrency(total((r) => r.overdue))}
          sublabel={`${filtered.filter((r) => r.overdue > 0).length} outlet(s) past due date`}
          sublabelTone={total((r) => r.overdue) > 0 ? "negative" : "positive"}
          icon={AlertTriangle}
          tone="rose"
        />
        <KpiCard title="Collected this month" value={formatCurrency(monthCollected)} sublabel="Cash, cheques and transfers" icon={HandCoins} tone="emerald" />
        <KpiCard title="Route credit given" value={formatCurrency(total((r) => r.creditGiven))} sublabel="All time, from lorry trips" icon={Store} tone="amber" />
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search outlet, phone or code…" className="pl-9" />
            </div>
            <Select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
              <option value="">All routes</option>
              {(state.routePlans ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
            <Select value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
              <option value="owing">Owing money</option>
              <option value="overdue">Overdue only</option>
              <option value="all">All outlets</option>
            </Select>
          </div>
          <DataTable
            data={filtered}
            columns={columns}
            keyExtractor={(r) => r.customer.id}
            onRowClick={(r) => setSelectedId(r.customer.id)}
            emptyMessage={show === "all" ? "No outlets." : "No outlet owes money. 🎉"}
          />
        </CardContent>
      </Card>

      {selected && <OutletLedger row={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function OutletLedger({ row, onClose }: { row: OutletRow; onClose: () => void }) {
  const { state } = useErp();
  const invById = new Map(state.invoices.map((i) => [i.id, i]));
  const payments = state.customerPayments
    .filter((p) => p.customerId === row.customer.id && p.method !== ("Route Credit" as string))
    .sort((a, b) => b.date.localeCompare(a.date) || b.receiptNumber.localeCompare(a.receiptNumber));
  const cheques = (state.cheques ?? []).filter((c) => c.customerId === row.customer.id);
  const c = row.customer;
  const usedPct = c.creditLimit > 0 ? Math.min(100, (row.outstanding / c.creditLimit) * 100) : 0;

  return (
    <Modal open onClose={onClose} size="xl" title={c.name} description={`${c.code} · ${c.phone}${row.routeName ? ` · ${row.routeName}` : ""}`}>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Mini label="Outstanding" value={formatCurrency(row.outstanding)} strong />
          <Mini label="Overdue" value={formatCurrency(row.overdue)} tone={row.overdue ? "bad" : undefined} />
          <Mini label="Paid to date" value={formatCurrency(row.collected)} tone="good" />
          <Mini label="Credit limit" value={c.creditLimit ? formatCurrency(c.creditLimit) : "None"} />
        </div>
        {c.creditLimit > 0 && (
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full ${usedPct >= 100 ? "bg-rose-500" : usedPct > 75 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${usedPct}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">{usedPct.toFixed(0)}% of credit limit used</p>
          </div>
        )}

        <Section title="Open bills">
          {row.open.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-slate-400">Nothing owed.</p>
          ) : (
            row.open.map((o) => (
              <div key={o.inv.id} className="grid grid-cols-[1.3fr_1fr_1fr_1fr] gap-2 px-3 py-2 text-xs tabular-nums">
                <div>
                  <p className="font-semibold text-slate-800">{o.inv.invoiceNumber}</p>
                  <p className="text-[11px] text-slate-500">
                    {formatDate(o.inv.issueDate)}
                    {o.routeCredit && <span className="ml-1 rounded bg-amber-50 px-1 text-amber-700">lorry credit</span>}
                  </p>
                </div>
                <p className="text-right">{formatCurrency(o.inv.totalAmount)}<span className="block text-[11px] text-slate-400">bill</span></p>
                <p className="text-right text-emerald-700">{formatCurrency(o.inv.paidAmount)}<span className="block text-[11px] text-slate-400">paid</span></p>
                <p className={`text-right font-semibold ${o.overdueDays ? "text-rose-600" : "text-slate-900"}`}>
                  {formatCurrency(o.due)}
                  <span className="block text-[11px] font-normal text-slate-400">{o.overdueDays ? `${o.overdueDays}d overdue` : `due ${formatDate(o.inv.dueDate)}`}</span>
                </p>
              </div>
            ))
          )}
        </Section>

        <Section title="Payments & instalments">
          {payments.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-slate-400">No payments yet.</p>
          ) : (
            payments.map((p) => {
              const chq = cheques.find((x) => x.paymentId === p.id);
              return (
                <div key={p.id} className={`grid grid-cols-[1.3fr_2fr_1fr] gap-2 px-3 py-2 text-xs ${p.status === "Reversed" ? "opacity-50 line-through" : ""}`}>
                  <div>
                    <p className="font-semibold text-slate-800">{formatDate(p.date)}</p>
                    <p className="text-[11px] text-slate-500">{p.receiptNumber} · {p.collectedBy}</p>
                  </div>
                  <div className="text-slate-600">
                    <p>
                      {p.method}
                      {chq && ` · CHQ ${chq.chequeNumber} (${chq.status})`}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {p.allocations.map((a) => invById.get(a.invoiceId)?.invoiceNumber).filter(Boolean).join(", ") || p.reference}
                    </p>
                  </div>
                  <p className="text-right font-semibold tabular-nums text-emerald-700">{formatCurrency(p.amount)}</p>
                </div>
              );
            })
          )}
        </Section>
      </div>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">{title}</div>
      <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">{children}</div>
    </div>
  );
}

function Mini({ label, value, tone, strong }: { label: string; value: string; tone?: "good" | "bad"; strong?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 truncate text-sm tabular-nums ${strong ? "font-extrabold" : "font-bold"} ${tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}
