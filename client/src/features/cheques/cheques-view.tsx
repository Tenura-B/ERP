"use client";

import * as React from "react";
import { Banknote, CheckCircle2, Clock, Landmark, Plus, Search, Undo2 } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi-card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Input, Select } from "@/components/ui/form-controls";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";
import type { Cheque, ChequeStatus } from "@/types/erp";
import {
  ChequeActionModal,
  ChequeStatusBadge,
  RecordChequeModal,
  type ChequeActionKind,
} from "./cheque-modals";

type TabId = "All" | ChequeStatus | "Bank now";

export function ChequesView() {
  const { state, hasPermission } = useErp();
  const canWrite = hasPermission("payments:write");
  const today = useLocalTodayIso();
  const cheques = React.useMemo(() => state.cheques ?? [], [state.cheques]);
  const [tab, setTab] = React.useState<TabId>("All");
  const [search, setSearch] = React.useState("");
  const [routeId, setRouteId] = React.useState("");
  const [recording, setRecording] = React.useState(false);
  const [action, setAction] = React.useState<{ cheque: Cheque; kind: ChequeActionKind } | null>(null);
  const [toast, setToast] = React.useState("");

  const customerById = React.useMemo(() => new Map(state.customers.map((c) => [c.id, c])), [state.customers]);
  const routeById = React.useMemo(() => new Map((state.routePlans ?? []).map((r) => [r.id, r])), [state.routePlans]);

  const sum = (list: Cheque[]) => list.reduce((s, c) => s + c.amount, 0);
  const inHand = cheques.filter((c) => c.status === "In Hand");
  const bankNow = inHand.filter((c) => today && c.chequeDate <= today);
  const deposited = cheques.filter((c) => c.status === "Deposited");
  const returned = cheques.filter((c) => c.status === "Returned");

  const q = search.trim().toLowerCase();
  const rows = cheques.filter((c) => {
    if (tab === "Bank now" ? !(c.status === "In Hand" && today && c.chequeDate <= today) : tab !== "All" && c.status !== tab) return false;
    if (routeId && c.routeId !== routeId) return false;
    if (!q) return true;
    const outlet = customerById.get(c.customerId)?.name ?? "";
    return [c.chequeNumber, c.bankName, c.branch, outlet].some((t) => t.toLowerCase().includes(q));
  });

  const done = (m: string) => {
    setRecording(false);
    setAction(null);
    setToast(m);
    window.setTimeout(() => setToast(""), 4000);
  };

  const columns: ColumnDef<Cheque>[] = [
    {
      key: "no",
      header: "Cheque",
      sortValue: (c) => c.chequeNumber,
      cell: (c) => (
        <div>
          <p className="font-mono text-[13px] font-semibold text-slate-900">{c.chequeNumber}</p>
          <p className="text-[11px] text-slate-500">
            {c.bankName}
            {c.branch ? ` · ${c.branch}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "outlet",
      header: "Outlet",
      sortValue: (c) => customerById.get(c.customerId)?.name ?? "",
      cell: (c) => {
        const route = c.routeId ? routeById.get(c.routeId) : undefined;
        return (
          <div>
            <p className="font-medium text-slate-800">{customerById.get(c.customerId)?.name ?? "—"}</p>
            {route && (
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <span className="h-2 w-2 rounded-full" style={{ background: route.color }} /> {route.name}
              </p>
            )}
          </div>
        );
      },
    },
    { key: "date", header: "Cheque date", sortValue: (c) => c.chequeDate, cell: (c) => formatDate(c.chequeDate) },
    {
      key: "received",
      header: "Received",
      sortValue: (c) => c.receivedDate,
      cell: (c) => (
        <div>
          <p>{formatDate(c.receivedDate)}</p>
          <p className="text-[11px] text-slate-500">by {c.collectedBy}</p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sortValue: (c) => c.amount,
      cell: (c) => <span className="font-semibold tabular-nums">{formatCurrency(c.amount)}</span>,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (c) => c.status,
      cell: (c) => (
        <div>
          <ChequeStatusBadge cheque={c} today={today} />
          {c.status === "Returned" && c.returnReason && <p className="mt-0.5 text-[11px] text-rose-600">{c.returnReason}</p>}
          {c.status === "Deposited" && c.depositedDate && <p className="mt-0.5 text-[11px] text-slate-500">on {formatDate(c.depositedDate)}</p>}
          {c.status === "Cleared" && c.clearedDate && <p className="mt-0.5 text-[11px] text-slate-500">on {formatDate(c.clearedDate)}</p>}
        </div>
      ),
    },
    ...(canWrite
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (c: Cheque) => (
              <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                {c.status === "In Hand" && (
                  <Button size="sm" variant="outline" onClick={() => setAction({ cheque: c, kind: "deposit" })}>
                    Deposit
                  </Button>
                )}
                {(c.status === "In Hand" || c.status === "Deposited") && (
                  <Button size="sm" variant="outline" onClick={() => setAction({ cheque: c, kind: "clear" })}>
                    Cleared
                  </Button>
                )}
                {c.status !== "Returned" && (
                  <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => setAction({ cheque: c, kind: "return" })}>
                    Returned
                  </Button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cheques"
        description="Every cheque collected from outlets: in hand, deposited, cleared or returned."
        actions={
          canWrite && (
            <Button onClick={() => setRecording(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Record Cheque
            </Button>
          )
        }
      />

      {toast && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{toast}</div>}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4">
        <KpiCard title="In hand" value={formatCurrency(sum(inHand))} sublabel={`${inHand.length} cheque(s) not yet banked`} icon={Banknote} tone="navy" />
        <KpiCard
          title="Bank now"
          value={formatCurrency(sum(bankNow))}
          sublabel={`${bankNow.length} cheque(s) dated today or earlier`}
          sublabelTone={bankNow.length ? "negative" : "neutral"}
          icon={Clock}
          tone="amber"
        />
        <KpiCard title="Deposited, awaiting clearance" value={formatCurrency(sum(deposited))} sublabel={`${deposited.length} cheque(s)`} icon={Landmark} tone="blue" />
        <KpiCard
          title="Returned"
          value={formatCurrency(sum(returned))}
          sublabel={`${returned.length} bounced cheque(s)`}
          sublabelTone={returned.length ? "negative" : "positive"}
          icon={returned.length ? Undo2 : CheckCircle2}
          tone="rose"
        />
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "All", label: "All", count: cheques.length },
              { id: "In Hand", label: "In hand", count: inHand.length },
              { id: "Bank now", label: "Bank now", count: bankNow.length },
              { id: "Deposited", label: "Deposited", count: deposited.length },
              { id: "Cleared", label: "Cleared" },
              { id: "Returned", label: "Returned", count: returned.length },
            ]}
          />
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search cheque no., bank, branch or outlet…" className="pl-9" />
            </div>
            <Select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
              <option value="">All routes</option>
              {(state.routePlans ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
          </div>
          <DataTable
            data={rows}
            columns={columns}
            keyExtractor={(c) => c.id}
            emptyMessage={cheques.length ? "No cheques match these filters." : "No cheques recorded yet."}
            pageSize={25}
          />
          {rows.length > 0 && (
            <p className="text-right text-xs text-slate-500">
              {rows.length} cheque(s) · total <b className="text-slate-800">{formatCurrency(sum(rows))}</b>
            </p>
          )}
        </CardContent>
      </Card>

      {recording && <RecordChequeModal onClose={() => setRecording(false)} onDone={done} />}
      {action && <ChequeActionModal cheque={action.cheque} action={action.kind} onClose={() => setAction(null)} onDone={done} />}
    </div>
  );
}
