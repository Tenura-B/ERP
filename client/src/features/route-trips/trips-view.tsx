"use client";

import * as React from "react";
import Link from "next/link";
import { PackageMinus, PackagePlus, Pencil, Truck, TrendingUp, Undo2 } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { RouteTrip, Vehicle } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { KpiCard } from "@/components/ui/kpi-card";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils";
import { OPEN_TRIP_STATUSES, vanAvailableBottles, vanLoadedBottles } from "@/lib/van-sales-helpers";
import { caseLabel, EditLoadListModal, EndDayModal, LoadStockModal, TripSummaryModal } from "./trip-modals";

export function TripsView() {
  const { state, hasPermission, loadLorryBills } = useErp();
  const canWrite = hasPermission("trips:write");
  const canSettle = hasPermission("trips:settle");
  const trips = state.routeTrips ?? [];

  const [loadMsg, setLoadMsg] = React.useState("");
  const [loadFor, setLoadFor] = React.useState<Vehicle | null>(null);
  const [summaryId, setSummaryId] = React.useState<string | null>(null);
  const [endTrip, setEndTrip] = React.useState<RouteTrip | null>(null);
  const [editLoad, setEditLoad] = React.useState<string | null>(null);

  const openTripByVehicle = new Map(
    trips.filter((t) => OPEN_TRIP_STATUSES.includes(t.status)).map((t) => [t.vehicleId, t])
  );
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const todayStr = useLocalTodayIso();
  // Load requests added at the POS counter, grouped per route/lorry.
  const waiting = (state.routePlans ?? [])
    .map((route) => {
      const need = new Map<string, number>();
      for (const o of state.orders)
        if (o.routeId === route.id && o.channel === "Route" && !o.stockDeducted && o.status !== "Cancelled")
          for (const it of o.items) need.set(it.productId, (need.get(it.productId) ?? 0) + it.quantity * (it.bottlesPerUnit ?? 1));
      return { route, vehicle: state.vehicles.find((v) => v.id === route.vehicleId), need: Array.from(need.entries()) };
    })
    .filter((g) => g.need.length > 0);
  // Sales are only known once the lorry is back and End Day & Restock has been done.
  const settledToday = trips.filter((t) => t.status === "Settled" && (t.settledAt ?? "").startsWith(todayStr));
  const todaySales = settledToday.reduce((s, t) => s + t.summary.netSales, 0);
  const todayProfit = settledToday.reduce((s, t) => s + t.summary.netProfit, 0);
  // Stock left on the lorries after End Day & Restock (the counted leftover).
  let leftCases = 0;
  let leftLoose = 0;
  for (const t of settledToday)
    for (const r of t.stock) {
      const bpc = Math.max(1, productById.get(r.productId)?.bottlesPerCase ?? 1);
      const b = Math.max(0, r.countedGoodBottles);
      leftCases += Math.floor(b / bpc);
      leftLoose += b % bpc;
    }
  const history = trips.filter((t) => !OPEN_TRIP_STATUSES.includes(t.status));

  const columns: ColumnDef<RouteTrip>[] = [
    { key: "date", header: "Date", sortValue: (t) => t.tripDate, cell: (t) => formatDate(t.tripDate) },
    { key: "lorry", header: "Lorry", sortValue: (t) => t.vehicleRegistration, cell: (t) => <span className="font-medium">{t.vehicleRegistration}</span> },
    { key: "driver", header: "Driver / Rep", cell: (t) => [t.driverName, ...t.reps.map((r) => r.userName)].join(" · ") },
    { key: "sales", header: "Sales", align: "right", sortValue: (t) => t.summary.netSales, cell: (t) => <span className="tabular-nums font-semibold">{formatCurrency(t.summary.netSales)}</span> },
    { key: "cash", header: "Cash diff.", align: "right", sortValue: (t) => t.cashVariance, cell: (t) => (
      <span className={`tabular-nums ${t.cashVariance < 0 ? "text-rose-600" : ""}`}>{t.cashVariance ? formatCurrency(t.cashVariance) : "—"}</span>
    ) },
    { key: "profit", header: "Profit", align: "right", sortValue: (t) => t.summary.netProfit, cell: (t) => (
      <span className={`tabular-nums font-semibold ${t.summary.netProfit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{formatCurrency(t.summary.netProfit)}</span>
    ) },
    { key: "status", header: "Status", cell: (t) => <StatusBadge status={t.status === "Settled" ? "Completed" : t.status} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Van Stock"
        description="Load stock onto a lorry in the morning, restock what comes back in the evening."
        actions={
          <Link href="/vehicles">
            <Button variant="outline">Vehicles & Drivers</Button>
          </Link>
        }
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-4">
        <KpiCard
          title="Van Sales Today"
          value={formatCurrency(todaySales)}
          sublabel={settledToday.length ? `From ${settledToday.length} ${settledToday.length === 1 ? "lorry" : "lorries"} ended today` : "Shown after End Day & Restock"}
          icon={PackageMinus}
          tone="emerald"
        />
        <KpiCard
          title="Net Profit Today"
          value={formatCurrency(todayProfit)}
          sublabel={settledToday.length ? "After trip expenses, from lorries ended today" : "Shown after End Day & Restock"}
          sublabelTone={todayProfit < 0 ? "negative" : "neutral"}
          icon={TrendingUp}
          tone="navy"
        />
        <KpiCard
          title="Left On Lorry"
          value={`${formatNumber(leftCases)} cs${leftLoose ? ` + ${formatNumber(leftLoose)} btl` : ""}`}
          sublabel={settledToday.length ? "Counted at End Day & Restock" : "Shown after End Day & Restock"}
          sublabelTone="neutral"
          icon={Undo2}
          tone="rose"
        />
      </div>

      {canWrite && waiting.length > 0 && (
        <Card className="border-blue-200">
          <CardContent className="space-y-3 p-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Waiting to be loaded</h2>
              <p className="text-xs text-slate-500">Added at the POS counter. Nothing leaves the warehouse until you press Load.</p>
            </div>
            {waiting.map(({ route, vehicle, need }) => {
              // A lorry that is already loaded (on the road) cannot be loaded again until End Day.
              const onRoad = !!vehicle && openTripByVehicle.get(vehicle.id)?.status === "On Route";
              return (
              <div key={route.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: route.color }} />
                    <span className="font-semibold text-slate-900">{vehicle?.registrationNumber ?? "No lorry"}</span>
                    <span className="text-sm text-slate-600">{route.name}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {need.map(([pid, b]) => (
                      <span key={pid} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                        {productLabel(productById.get(pid))} <b className="tabular-nums">{caseLabel(b, productById.get(pid))}</b>
                      </span>
                    ))}
                  </div>
                  {!vehicle && <p className="mt-1.5 text-xs font-medium text-rose-600">This route has no lorry. Edit the route in Route Plan and choose one.</p>}
                  {onRoad && <p className="mt-1.5 text-xs font-medium text-amber-700">This lorry is already loaded. End the day before loading it again.</p>}
                </div>
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button variant="outline" className="flex-1 whitespace-nowrap sm:flex-none" disabled={!vehicle || onRoad} onClick={() => setEditLoad(route.id)}>
                    <Pencil className="mr-1.5 h-4 w-4" /> Edit list
                  </Button>
                  <Button className="flex-1 whitespace-nowrap sm:flex-none" disabled={!vehicle || onRoad || vehicle.status === "In Maintenance"} onClick={async () => { const res = await loadLorryBills(route.id); setLoadMsg(res.message); }}>
                    <PackagePlus className="mr-1.5 h-4 w-4" /> Load onto lorry
                  </Button>
                </div>
              </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      {loadMsg && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">{loadMsg}</p>}

      {state.vehicles.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No lorries yet. <Link href="/vehicles" className="font-medium text-[var(--primary)]">Register a vehicle and driver</Link> first.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {state.vehicles.map((v) => {
            const trip = openTripByVehicle.get(v.id) ?? null;
            const stockLines = new Map<string, { loaded: number; left: number }>();
            for (const r of trip?.stock ?? []) {
              const e = stockLines.get(r.productId) ?? { loaded: 0, left: 0 };
              e.loaded += vanLoadedBottles(r);
              e.left += Math.max(0, vanAvailableBottles(r));
              stockLines.set(r.productId, e);
            }
            // Last finished day for this lorry: sales and what was left on it.
            const last = trip
              ? null
              : trips
                  .filter((t) => t.vehicleId === v.id && t.status === "Settled")
                  .sort((x, y) => (y.settledAt ?? y.tripDate).localeCompare(x.settledAt ?? x.tripDate))[0] ?? null;
            const totalLoadedCs = Array.from(stockLines.entries()).reduce((a, [pid, b]) => a + b.loaded / Math.max(1, productById.get(pid)?.bottlesPerCase ?? 1), 0);
            const totalLeftCs = Array.from(stockLines.entries()).reduce((a, [pid, b]) => a + b.left / Math.max(1, productById.get(pid)?.bottlesPerCase ?? 1), 0);
            const lastLeft = new Map<string, number>();
            for (const r of last?.stock ?? []) {
              const b = Math.max(0, r.countedGoodBottles);
              if (b > 0) lastLeft.set(r.productId, (lastLeft.get(r.productId) ?? 0) + b);
            }
            return (
              <Card key={v.id} className={`flex h-full flex-col ${trip ? "border-emerald-300" : ""}`}>
                <CardContent className="flex flex-1 flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`rounded-lg p-2 ${trip ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        <Truck className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900">{v.registrationNumber}</div>
                        <div className="text-xs text-slate-500">
                          {trip ? `${trip.driverName}${trip.reps.length ? ` · ${trip.reps.map((r) => r.userName).join(", ")}` : ""}` : `${v.model} · ${v.capacityCases} cases`}
                        </div>
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${trip ? "bg-emerald-100 text-emerald-800" : v.status === "In Maintenance" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                      {trip ? "On the road" : v.status === "In Maintenance" ? "Maintenance" : "In yard"}
                    </span>
                  </div>

                  {trip && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <MiniStat label="Loaded" value={`${totalLoadedCs.toFixed(1)} cs`} />
                        <MiniStat label="Left on lorry" value={`${totalLeftCs.toFixed(1)} cs`} />
                      </div>
                      <StockTable
                        head={["Product", "Loaded", "Left"]}
                        rows={Array.from(stockLines.entries()).map(([pid, b]) => ({
                          key: pid,
                          name: productLabel(productById.get(pid)),
                          cells: [caseLabel(b.loaded, productById.get(pid)), caseLabel(b.left, productById.get(pid))],
                        }))}
                        empty="Nothing loaded yet."
                      />
                    </div>
                  )}

                  {last && (
                    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">Last day · {formatDate(last.tripDate)}{last.routeName ? ` · ${last.routeName}` : ""}</span>
                        <button type="button" className="cursor-pointer font-semibold text-[var(--primary)] hover:underline" onClick={() => setSummaryId(last.id)}>Full summary</button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <MiniStat label="Sales" value={formatCurrency(last.summary.netSales)} />
                        <MiniStat label="Net profit" value={formatCurrency(last.summary.netProfit)} tone={last.summary.netProfit < 0 ? "bad" : "good"} />
                      </div>
                      <StockTable
                        head={["Left on the lorry", "Qty"]}
                        rows={Array.from(lastLeft.entries()).map(([pid, b]) => ({
                          key: pid,
                          name: productLabel(productById.get(pid)),
                          cells: [caseLabel(b, productById.get(pid))],
                        }))}
                        empty="Nothing left."
                      />
                    </div>
                  )}

                  {(canWrite || canSettle) && (
                    <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
                      {canWrite && !trip && (
                        <Button
                          className="col-span-2 w-full min-w-0 whitespace-nowrap"
                          variant="default"
                          disabled={v.status === "In Maintenance"}
                          onClick={() => setLoadFor(v)}
                        >
                          <PackagePlus className="mr-1.5 h-4 w-4 shrink-0" /> <span className="truncate">Load Stock</span>
                        </Button>
                      )}
                      {trip && canSettle && (
                        <Button
                          variant="emerald"
                          className="col-span-2 w-full min-w-0 whitespace-nowrap"
                          onClick={() => setEndTrip(trip)}
                        >
                          <Undo2 className="mr-1.5 h-4 w-4 shrink-0" /> <span className="truncate">End Day</span>
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <VehicleProfit trips={trips} vehicles={state.vehicles} today={todayStr} />

      <div>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Past Days</h2>
        <Card>
          <CardContent className="p-0">
            <DataTable data={history} columns={columns} keyExtractor={(t) => t.id} onRowClick={(t) => t.status === "Settled" && setSummaryId(t.id)} emptyMessage="No completed days yet." />
          </CardContent>
        </Card>
      </div>

      <LoadStockModal vehicle={loadFor} trip={loadFor ? openTripByVehicle.get(loadFor.id) ?? null : null} onClose={() => setLoadFor(null)} />
      <EndDayModal trip={endTrip ? trips.find((t) => t.id === endTrip.id) ?? endTrip : null} onClose={() => setEndTrip(null)} onSettled={(id) => setSummaryId(id)} />
      <TripSummaryModal trip={trips.find((t) => t.id === summaryId && t.status === "Settled") ?? null} onClose={() => setSummaryId(null)} />
      {(() => {
        const g = waiting.find((w) => w.route.id === editLoad);
        return (
          <EditLoadListModal
            route={g?.route ?? null}
            vehicle={g?.vehicle}
            need={g?.need ?? []}
            trip={g?.vehicle ? openTripByVehicle.get(g.vehicle.id) ?? null : null}
            onClose={() => setEditLoad(null)}
            onLoaded={setLoadMsg}
          />
        );
      })()}
    </div>
  );
}

// ─── Profit per vehicle ─────────────────────────────────────────────────────

function VehicleProfit({ trips, vehicles, today }: { trips: RouteTrip[]; vehicles: Vehicle[]; today: string }) {
  const [period, setPeriod] = React.useState<"today" | "month" | "all">("month");
  const inPeriod = (t: RouteTrip) =>
    t.status !== "Cancelled" &&
    (period === "all" || (period === "today" ? t.tripDate === today : t.tripDate.slice(0, 7) === today.slice(0, 7)));

  const rows = vehicles
    .map((v) => {
      const ts = trips.filter((t) => t.vehicleId === v.id && inPeriod(t));
      const sum = (f: (t: RouteTrip) => number) => ts.reduce((a, t) => a + f(t), 0);
      const fuel = sum((t) => t.summary.expenseBreakdown?.["Fuel"] ?? 0);
      return {
        v,
        trips: ts.length,
        sales: sum((t) => t.summary.netSales),
        cogs: sum((t) => t.summary.cogs),
        fuel,
        other: sum((t) => t.summary.expenses) - fuel,
        loss: sum((t) => t.summary.stockLoss),
        profit: sum((t) => t.summary.netProfit),
      };
    })
    .filter((r) => r.trips > 0);
  const total = rows.reduce(
    (a, r) => ({ sales: a.sales + r.sales, cogs: a.cogs + r.cogs, fuel: a.fuel + r.fuel, other: a.other + r.other, loss: a.loss + r.loss, profit: a.profit + r.profit }),
    { sales: 0, cogs: 0, fuel: 0, other: 0, loss: 0, profit: 0 }
  );

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Profit by Vehicle</h2>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {([["today", "Today"], ["month", "This month"], ["all", "All time"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${period === k ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Card>
        <CardContent className="table-scroll max-h-[60vh] overflow-auto p-0">
          <table className="w-full min-w-[720px] text-sm [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5 text-left">Lorry</th>
                <th className="px-3 py-2.5 text-right">Trips</th>
                <th className="px-3 py-2.5 text-right">Sales</th>
                <th className="px-3 py-2.5 text-right">Cost of goods</th>
                <th className="px-3 py-2.5 text-right">Fuel</th>
                <th className="px-3 py-2.5 text-right">Other expenses</th>
                <th className="px-3 py-2.5 text-right">Stock loss</th>
                <th className="px-3 py-2.5 text-right">Net profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.v.id}>
                  <td className="px-3 py-2.5 font-medium">{r.v.registrationNumber}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.trips}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.sales)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.cogs)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.fuel)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.other)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.loss)}</td>
                  <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${r.profit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{formatCurrency(r.profit)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="px-3 py-6 text-center text-xs text-slate-400">No trips in this period.</td></tr>
              )}
            </tbody>
            {rows.length > 1 && (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <td className="px-3 py-2.5" colSpan={2}>All lorries</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(total.sales)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(total.cogs)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(total.fuel)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(total.other)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(total.loss)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${total.profit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{formatCurrency(total.profit)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </CardContent>
      </Card>
    </div>
  );
}


function MiniStat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 truncate text-base font-bold tabular-nums ${tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

function productLabel(p?: { name: string; variant?: string }): string {
  if (!p) return "Product";
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

function StockTable({ head, rows, empty }: { head: string[]; rows: { key: string; name: string; cells: string[] }[]; empty: string }) {
  const cols = head.length === 3 ? "grid-cols-[1.6fr_1fr_1fr]" : "grid-cols-[1.6fr_1fr]";
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 text-xs">
      <div className={`grid ${cols} gap-2 bg-slate-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500`}>
        {head.map((h, i) => (
          <span key={h} className={i > 0 ? "text-right" : ""}>{h}</span>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-center text-slate-400">{empty}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((r) => (
            <div key={r.key} className={`grid ${cols} gap-2 px-3 py-2 tabular-nums`}>
              <span className="truncate font-medium text-slate-800">{r.name}</span>
              {r.cells.map((c, i) => (
                <span key={i} className="text-right font-semibold text-slate-900">{c}</span>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
