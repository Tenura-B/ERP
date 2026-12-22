"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Pencil, Plus, Route as RouteIcon, Search, Trash2, Truck, User } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { cn, formatCurrency, formatDate, localTodayIso } from "@/lib/utils";
import { vanLoadedBottles } from "@/lib/van-sales-helpers";
import { tripOnRoute } from "@/lib/route-insights";
import { productName } from "@/features/route-trips/trip-modals";
import type { ErpState, Product, RoutePlan, RouteTrip } from "@/types/erp";


const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const COLORS = ["#2563eb", "#163b6b", "#0f9d6e", "#e8590c", "#7048e8", "#d6336c", "#1098ad", "#f08c00"];

// ─── Period filter ───────────────────────────────────────────────────────

type Preset = "today" | "yesterday" | "week" | "month" | "all" | "custom";
const PRESETS: [Preset, string][] = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["week", "Last 7 days"],
  ["month", "This month"],
  ["all", "All time"],
  ["custom", "Custom"],
];

function shiftDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function rangeOf(preset: Preset, today: string, from: string, to: string): [string, string] {
  switch (preset) {
    case "today": return [today, today];
    case "yesterday": return [shiftDays(today, -1), shiftDays(today, -1)];
    case "week": return [shiftDays(today, -6), today];
    case "month": return [`${today.slice(0, 7)}-01`, today];
    case "all": return ["", "9999-12-31"];
    default: return [from || "", to || "9999-12-31"];
  }
}

// ─── Route analytics (overall per route; no individual bills) ────────────

type RunStatus = "On the road" | "Returned" | "Settled" | "Idle";

interface OnLorryLine {
  productId: string;
  bottles: number;
}

interface RouteStats {
  route: RoutePlan;
  vehicleReg?: string;
  vehicleCapacity?: number;
  driver?: string;
  status: RunStatus;
  trips: RouteTrip[];
  sales: number;
  cashSales: number;
  creditSales: number;
  expenses: number;
  profit: number;
  onLorry: OnLorryLine[];
}

function buildStats(state: ErpState, route: RoutePlan, from: string, to: string): RouteStats {
  const vehicle = state.vehicles.find((v) => v.id === route.vehicleId);
  const driver =
    state.drivers.find((d) => d.id === vehicle?.driverId) ?? state.drivers.find((d) => d.vehicleId === vehicle?.id);
  const all = (state.routeTrips ?? []).filter((t) => tripOnRoute(t, route) && t.status !== "Cancelled");
  const trips = all
    .filter((t) => t.tripDate >= from && t.tripDate <= to)
    .sort((a, b) => b.tripDate.localeCompare(a.tripDate) || b.tripNumber.localeCompare(a.tripNumber));
  const openTrip = all.find((t) => ["Planned", "Loaded", "On Route", "Returned"].includes(t.status));

  const onMap = new Map<string, number>();
  for (const r of openTrip?.stock ?? []) {
    const left = Math.max(0, vanLoadedBottles(r));
    if (left > 0) onMap.set(r.productId, (onMap.get(r.productId) ?? 0) + left);
  }
  const onLorry = [...onMap.entries()]
    .map(([productId, bottles]) => ({ productId, bottles }))
    .sort((a, b) => b.bottles - a.bottles);

  let status: RunStatus = "Idle";
  if (openTrip?.status === "Returned") status = "Returned";
  else if (openTrip) status = "On the road";
  else if (all.some((t) => t.status === "Settled" && t.tripDate === localTodayIso())) status = "Settled";

  const sum = (f: (t: RouteTrip) => number) => trips.reduce((a, t) => a + f(t), 0);
  return {
    route,
    vehicleReg: vehicle?.registrationNumber,
    vehicleCapacity: vehicle?.capacityCases,
    driver: driver?.name,
    status,
    trips,
    sales: sum((t) => t.summary.sales),
    cashSales: sum((t) => t.summary.cashSales),
    creditSales: sum((t) => t.summary.creditSales),
    expenses: sum((t) => t.summary.expenses),
    profit: sum((t) => t.summary.netProfit),
    onLorry,
  };
}

function cases(bottles: number, p?: Product) {
  const per = Math.max(1, p?.bottlesPerCase ?? 1);
  if (per === 1) return `${bottles} ea`;
  const cs = Math.floor(bottles / per);
  const ea = bottles % per;
  if (cs && ea) return `${cs} cs + ${ea} ea`;
  return cs ? `${cs} cs` : `${ea} ea`;
}

const STATUS_STYLE: Record<RunStatus, string> = {
  "On the road": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Returned: "bg-blue-50 text-blue-700 ring-blue-200",
  Settled: "bg-slate-100 text-slate-600 ring-slate-200",
  Idle: "bg-slate-50 text-slate-500 ring-slate-200",
};

function StatusPill({ status }: { status: RunStatus }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1", STATUS_STYLE[status])}>
      {status === "On the road" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {status}
    </span>
  );
}


// ─── Page ────────────────────────────────────────────────────────────────

type Filter = "All" | "On the road" | "Idle";
type Tab = "lorry" | "trips";

export function RoutePlanView() {
  const { state, hasPermission, saveRoutePlan, deleteRoutePlan } = useErp();
  const canWrite = hasPermission("trips:write");
  const params = useSearchParams();
  const today = localTodayIso();

  const [preset, setPreset] = React.useState<Preset>("today");
  const [from, setFrom] = React.useState(today);
  const [to, setTo] = React.useState(today);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("All");
  const [selectedId, setSelectedId] = React.useState<string | null>(() => params.get("route"));
  const [tab, setTab] = React.useState<Tab>("lorry");
  const [form, setForm] = React.useState<RoutePlan | "new" | null>(null);
  const [toast, setToast] = React.useState<{ ok: boolean; text: string } | null>(null);

  const [rFrom, rTo] = rangeOf(preset, today, from, to);
  const routes = React.useMemo(() => state.routePlans ?? [], [state.routePlans]);
  const stats = React.useMemo(() => routes.map((r) => buildStats(state, r, rFrom, rTo)), [state, routes, rFrom, rTo]);

  const q = query.trim().toLowerCase();
  const visible = stats.filter((s) => {
    if (filter !== "All" && (filter === "Idle" ? s.status === "On the road" : s.status !== filter)) return false;
    if (!q) return true;
    return [s.route.name, s.route.repName, s.vehicleReg, s.driver].filter(Boolean).some((t) => String(t).toLowerCase().includes(q));
  });
  const selected = stats.find((s) => s.route.id === selectedId) ?? visible[0] ?? stats[0] ?? null;

  const notify = (ok: boolean, text: string) => {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 4000);
  };
  const counts = {
    "On the road": stats.filter((s) => s.status === "On the road").length,
    Idle: stats.filter((s) => s.status !== "On the road").length,
  };
  const total = {
    sales: stats.reduce((a, s) => a + s.sales, 0),
    expenses: stats.reduce((a, s) => a + s.expenses, 0),
    profit: stats.reduce((a, s) => a + s.profit, 0),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Route Plan</h1>
          <p className="mt-0.5 text-xs text-slate-500">Overall view per route: lorry, load, sales, expenses and profit. Individual billing is handled elsewhere.</p>
        </div>
        {canWrite && (
          <Button onClick={() => setForm("new")}>
            <Plus className="mr-1.5 h-4 w-4" /> New Route
          </Button>
        )}
      </div>

      {toast && (
        <div className={cn("rounded-lg border px-3 py-2 text-sm", toast.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800")}>
          {toast.text}
        </div>
      )}

      {routes.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <RouteIcon className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">No routes yet</h2>
          <p className="max-w-sm text-sm text-slate-500">Create one route per lorry with its rep and delivery day.</p>
          {canWrite && (
            <Button onClick={() => setForm("new")}>
              <Plus className="mr-1.5 h-4 w-4" /> Create your first route
            </Button>
          )}
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex gap-1.5 overflow-x-auto">
              {PRESETS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPreset(k)}
                  className={cn("shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold", preset === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
                >
                  {label}
                </button>
              ))}
            </div>
            {preset === "custom" && (
              <div className="flex items-center gap-2">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
                <span className="text-xs text-slate-400">to</span>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="All routes · sales" value={formatCurrency(total.sales)} sub={`${routes.length} route(s)`} />
            <Kpi label="Expenses" value={formatCurrency(total.expenses)} sub="fuel & other" />
            <Kpi label="Net profit" value={formatCurrency(total.profit)} sub="trips in period" tone={total.profit < 0 ? "bad" : "good"} />
            <Kpi label="On the road" value={String(counts["On the road"])} sub="lorry(ies)" />
          </div>

          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-1.5 overflow-x-auto">
                {(["All", "On the road", "Idle"] as Filter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    className={cn("shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium", filter === f ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}
                  >
                    {f}
                    {f !== "All" && <span className="ml-1 opacity-60">{counts[f]}</span>}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search lorry, route, driver…" className="pl-9" />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visible.map((s) => (
                <LorryCard key={s.route.id} stats={s} products={state.products} active={s.route.id === selected?.route.id} onSelect={() => setSelectedId(s.route.id)} />
              ))}
              {visible.length === 0 && <p className="py-6 text-center text-xs text-slate-400 md:col-span-2 xl:col-span-3">No routes match.</p>}
            </div>
          </div>

          {selected && (
            <Analytics
              stats={selected}
              state={state}
              tab={tab}
              setTab={setTab}
              canWrite={canWrite}
              onEdit={() => setForm(selected.route)}
              onDelete={async () => {
                if (!window.confirm(`Delete route ${selected.route.name}?`)) return;
                const res = await deleteRoutePlan(selected.route.id);
                if (!res.ok) notify(false, res.message);
                else setSelectedId(null);
              }}
            />
          )}
        </>
      )}

      {form && (
        <RouteForm
          key={form === "new" ? "new" : form.id}
          route={form === "new" ? null : form}
          onClose={() => setForm(null)}
          onSave={async (data) => {
            const res = await saveRoutePlan(form === "new" ? null : form.id, data);
            if (res.ok) {
              setForm(null);
              notify(true, res.message);
            }
            return res;
          }}
        />
      )}
    </div>
  );
}

// ─── Lorry card ──────────────────────────────────────────────────────────

function Metric({ label, value, tone }: { label: string; value: string; tone?: "bad" | "good" }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={cn("mt-0.5 truncate text-sm font-bold tabular-nums", tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900")}>{value}</p>
    </div>
  );
}


function LorryCard({ stats: s, products, active, onSelect }: { stats: RouteStats; products: Product[]; active: boolean; onSelect: () => void }) {
  const productById = new Map(products.map((p) => [p.id, p]));
  const casesOn = s.onLorry.reduce((a, l) => a + l.bottles / Math.max(1, productById.get(l.productId)?.bottlesPerCase ?? 1), 0);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect()}
      className={cn("cursor-pointer rounded-2xl border bg-white p-5 outline-none transition", active ? "border-transparent shadow-lg" : "border-slate-200 hover:border-slate-300 hover:shadow-sm")}
      style={active ? { boxShadow: `0 0 0 2px ${s.route.color}, 0 10px 24px -12px rgba(15,23,42,.25)` } : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: s.route.color }}>
            <Truck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold text-slate-900">{s.vehicleReg ?? "No lorry"}</p>
            <p className="truncate text-xs text-slate-500">{s.route.name}</p>
          </div>
        </div>
        <StatusPill status={s.status} />
      </div>

      <p className="mt-2.5 flex items-center gap-1.5 truncate text-xs text-slate-500">
        <User className="h-3.5 w-3.5 shrink-0" />
        {[s.driver, s.route.repName && `Rep ${s.route.repName}`].filter(Boolean).join(" · ") || "No crew assigned"}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
        <Metric label="Sales" value={formatCurrency(s.sales)} />
        <Metric label="Expenses" value={formatCurrency(s.expenses)} />
        <Metric label="Profit" value={formatCurrency(s.profit)} tone={s.profit < 0 ? "bad" : s.profit > 0 ? "good" : undefined} />
      </div>

      <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
          Loaded on lorry{casesOn > 0 ? ` · ${casesOn.toFixed(1)} cs` : ""}
        </p>
        {s.onLorry.length === 0 ? (
          <p className="mt-0.5 text-xs text-slate-400">Nothing loaded</p>
        ) : (
          <p className="mt-0.5 text-xs text-slate-700">
            {s.onLorry.slice(0, 3).map((l) => `${productName(productById.get(l.productId))} ${cases(l.bottles, productById.get(l.productId))}`).join(" · ")}
            {s.onLorry.length > 3 && <span className="text-slate-400"> +{s.onLorry.length - 3} more</span>}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Analytics container ─────────────────────────────────────────────────

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className={cn("mt-1 truncate text-xl font-bold tabular-nums", tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900")}>{value}</p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-slate-400">{sub}</p>}
    </div>
  );
}

function Th({ children, right, hide }: { children?: React.ReactNode; right?: boolean; hide?: boolean }) {
  return <th className={cn("px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500", right ? "text-right" : "text-left", hide && "hidden md:table-cell")}>{children}</th>;
}

function TableShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="table-scroll max-h-[65vh] overflow-auto rounded-xl border border-slate-200">
      <table className="w-full text-sm [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_tbody]:divide-y [&_tbody]:divide-slate-100 [&_tbody_td]:px-4 [&_tbody_td]:py-3 [&_tbody_td]:align-top [&_thead]:bg-slate-50">{children}</table>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-400">{text}</p>;
}


function Analytics(props: {
  stats: RouteStats;
  state: ErpState;
  tab: Tab;
  setTab: (t: Tab) => void;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { stats: s, state, tab, setTab, canWrite } = props;
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const casesOnLorry = s.onLorry.reduce((a, l) => a + l.bottles / Math.max(1, productById.get(l.productId)?.bottlesPerCase ?? 1), 0);

  const tabs: [Tab, string, number][] = [
    ["lorry", "On the lorry", s.onLorry.length],
    ["trips", "Trips", s.trips.length],
  ];
  const chip = (active: boolean) => cn("shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold", active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200");

  return (
    <Card className="overflow-hidden">
      <div className="h-1.5" style={{ background: s.route.color }} />
      <div className="space-y-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl text-white" style={{ background: s.route.color }}>
              <Truck className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{s.vehicleReg ?? "No lorry"} · {s.route.name}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {[s.driver, s.route.repName && `Rep ${s.route.repName}`, s.vehicleCapacity && `${s.vehicleCapacity} cs capacity`].filter(Boolean).join(" · ") || "No crew assigned"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill status={s.status} />
            {canWrite && (
              <>
                <Button variant="outline" size="sm" onClick={props.onEdit} title="Edit route"><Pencil className="h-4 w-4" /></Button>
                <Button variant="outline" size="sm" onClick={props.onDelete} title="Delete route" className="text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></Button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Total sales" value={formatCurrency(s.sales)} sub={`${s.trips.length} trip(s)`} />
          <Kpi label="Cash / credit" value={formatCurrency(s.cashSales)} sub={`${formatCurrency(s.creditSales)} on credit`} />
          <Kpi label="Expenses" value={formatCurrency(s.expenses)} sub="fuel & other" />
          <Kpi label="Net profit" value={formatCurrency(s.profit)} sub="trips in period" tone={s.profit < 0 ? "bad" : "good"} />
        </div>

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
          {tabs.map(([k, label, n]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={chip(tab === k)}>
              {label} <span className="opacity-70">{n}</span>
            </button>
          ))}
        </div>

        {tab === "lorry" && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-900">Loaded on the lorry{casesOnLorry > 0 ? ` · ${casesOnLorry.toFixed(1)} cs` : ""}</p>
            {s.onLorry.length === 0 ? (
              <Empty text="Nothing on the lorry. Load it from Van Stock." />
            ) : (
              <TableShell>
                <thead><tr><Th>Product</Th><Th right>Quantity</Th></tr></thead>
                <tbody>
                  {s.onLorry.map((l) => (
                    <tr key={l.productId}>
                      <td className="font-medium text-slate-900">{productById.get(l.productId)?.name ?? "Product"}</td>
                      <td className="text-right tabular-nums">{cases(l.bottles, productById.get(l.productId))}</td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </div>
        )}

        {tab === "trips" && (
          s.trips.length === 0 ? (
            <Empty text="No trips in the selected period." />
          ) : (
            <TableShell>
              <thead><tr><Th>Trip</Th><Th hide>Status</Th><Th right>Sales</Th><Th right hide>Expenses</Th><Th right>Profit</Th></tr></thead>
              <tbody>
                {s.trips.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <p className="font-mono text-xs font-semibold text-slate-900">{t.tripNumber}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{formatDate(t.tripDate)}</p>
                    </td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">{t.status}</td>
                    <td className="text-right tabular-nums">{formatCurrency(t.summary.sales)}</td>
                    <td className="hidden text-right tabular-nums md:table-cell">{formatCurrency(t.summary.expenses)}</td>
                    <td className={cn("text-right font-semibold tabular-nums", t.summary.netProfit < 0 ? "text-rose-600" : "text-emerald-700")}>{formatCurrency(t.summary.netProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )
        )}
      </div>
    </Card>
  );
}

// ─── Create / edit route ─────────────────────────────────────────────────

function RouteForm({
  route,
  onClose,
  onSave,
}: {
  route: RoutePlan | null;
  onClose: () => void;
  onSave: (d: { name: string; fromPlace: string; toPlace: string; color: string; dayOfWeek: string; vehicleId: string | null; repName: string; notes: string | null }) => Promise<{ ok: boolean; message: string }>;
}) {
  const { state } = useErp();
  const [fromPlace, setFromPlace] = React.useState(route?.fromPlace ?? route?.name.split(/\s+[–-]\s+/)[0] ?? "");
  const [toPlace, setToPlace] = React.useState(route?.toPlace ?? route?.name.split(/\s+[–-]\s+/)[1] ?? "");
  
  const [color, setColor] = React.useState(route?.color ?? COLORS[0]);
  const [day, setDay] = React.useState(route?.dayOfWeek ?? "");
  const [vehicleId, setVehicleId] = React.useState(route?.vehicleId ?? "");
  // A lorry can serve several routes on different days; only block same-day (or "Any day") overlaps.
  const takenVehicles = new Map(
    (state.routePlans ?? [])
      .filter((r) => r.id !== route?.id && r.vehicleId && (!day || !r.dayOfWeek || r.dayOfWeek === day))
      .map((r) => [r.vehicleId as string, r.name])
  );
  const [rep, setRep] = React.useState(route?.repName ?? "");
  const [notes, setNotes] = React.useState(route?.notes ?? "");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const reps = state.users.filter((u) => /rep/i.test(String(u.role)) && u.status !== "Inactive");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromPlace.trim() || !toPlace.trim()) return setError("Enter where the route starts (From) and ends (To).");
    setBusy(true);
    const res = await onSave({ name: `${fromPlace.trim()} – ${toPlace.trim()}`, fromPlace: fromPlace.trim(), toPlace: toPlace.trim(), color, dayOfWeek: day, vehicleId: vehicleId || null, repName: rep, notes: notes.trim() || null });
    setBusy(false);
    if (!res.ok) setError(res.message);
  };

  return (
    <Modal open onClose={onClose} size="md" title={route ? "Edit Route" : "New Route"} description="Each route has a delivery day. One lorry can run different routes on different days.">
      <form onSubmit={submit} className="space-y-4">
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>From *</Label>
            <Input value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} placeholder="e.g. Mahiyanganaya" />
          </div>
          <div>
            <Label>To *</Label>
            <Input value={toPlace} onChange={(e) => setToPlace(e.target.value)} placeholder="e.g. Town" />
          </div>
        </div>
        <div>
          <Label>Colour</Label>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} className={cn("h-8 w-8 rounded-full cursor-pointer", color === c && "ring-2 ring-slate-400 ring-offset-2")} style={{ background: c }} aria-label={c} />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>Delivery day</Label>
            <Select value={day} onChange={(e) => setDay(e.target.value)}>
              {DAYS.map((d) => (
                <option key={d} value={d}>{d || "Any day"}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Lorry</Label>
            <Select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">No lorry</option>
              {state.vehicles.map((v) => (
                <option key={v.id} value={v.id} disabled={takenVehicles.has(v.id)}>
                  {v.registrationNumber}{takenVehicles.has(v.id) ? ` (on ${takenVehicles.get(v.id)} that day)` : ""}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div>
          <Label>Sales rep</Label>
          <Select value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">No rep</option>
            {reps.map((u) => (
              <option key={u.id} value={u.name}>{u.name}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label>Notes</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{route ? "Save Changes" : "Create Route"}</Button>
        </div>
      </form>
    </Modal>
  );
}
