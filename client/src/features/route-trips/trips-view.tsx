"use client";

import * as React from "react";
import Link from "next/link";
import { Fuel, PackageMinus, PackagePlus, Truck, Undo2, Wallet } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { RouteTrip, Vehicle } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { KpiCard } from "@/components/ui/kpi-card";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency, formatDate } from "@/lib/utils";
import { OPEN_TRIP_STATUSES, vanAvailableBottles } from "@/lib/van-sales-helpers";
import { caseLabel, EndDayModal, LoadStockModal, TripExpenseModal } from "./trip-modals";

export function TripsView() {
  const { state, hasPermission } = useErp();
  const canWrite = hasPermission("trips:write");
  const canSettle = hasPermission("trips:settle");
  const trips = state.routeTrips ?? [];

  const [loadFor, setLoadFor] = React.useState<{ vehicle: Vehicle; trip: RouteTrip | null } | null>(null);
  const [endTrip, setEndTrip] = React.useState<RouteTrip | null>(null);
  const [expenseTrip, setExpenseTrip] = React.useState<RouteTrip | null>(null);

  const openTripByVehicle = new Map(
    trips.filter((t) => OPEN_TRIP_STATUSES.includes(t.status)).map((t) => [t.vehicleId, t])
  );
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const todayStr = useLocalTodayIso();
  const openTrips = trips.filter((t) => OPEN_TRIP_STATUSES.includes(t.status));
  const todayTrips = trips.filter(
    (t) => t.tripDate === todayStr && t.status !== "Cancelled"
  );
  const todaySales = todayTrips.reduce((s, t) => s + t.summary.netSales, 0);
  const todayBills = todayTrips.reduce((s, t) => s + t.summary.salesCount, 0);
  const cashExpected = openTrips.reduce((s, t) => s + t.summary.expectedCash, 0);
  const todayStockLoss = todayTrips.reduce((s, t) => s + t.summary.stockLoss, 0);
  const history = trips.filter((t) => !OPEN_TRIP_STATUSES.includes(t.status));

  const columns: ColumnDef<RouteTrip>[] = [
    { key: "date", header: "Date", sortValue: (t) => t.tripDate, cell: (t) => formatDate(t.tripDate) },
    { key: "lorry", header: "Lorry", sortValue: (t) => t.vehicleRegistration, cell: (t) => <span className="font-medium">{t.vehicleRegistration}</span> },
    { key: "driver", header: "Driver / Rep", cell: (t) => [t.driverName, ...t.reps.map((r) => r.userName)].join(" · ") },
    { key: "sales", header: "Sales", align: "right", sortValue: (t) => t.summary.netSales, cell: (t) => <span className="tabular-nums font-semibold">{formatCurrency(t.summary.netSales)}</span> },
    { key: "inv", header: "Bills", align: "right", sortValue: (t) => t.summary.salesCount, cell: (t) => t.summary.salesCount },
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
          title="Lorries On The Road"
          value={String(openTrips.length)}
          sublabel={`${state.vehicles.length} vehicles in fleet`}
          icon={Truck}
          tone="navy"
        />
        <KpiCard
          title="Van Sales Today"
          value={formatCurrency(todaySales)}
          sublabel={`${todayBills} ${todayBills === 1 ? "bill" : "bills"} across ${todayTrips.length} ${todayTrips.length === 1 ? "trip" : "trips"}`}
          icon={PackageMinus}
          tone="emerald"
        />
        <KpiCard
          title="Cash To Hand In"
          value={formatCurrency(cashExpected)}
          sublabel="Expected from lorries still out"
          icon={Wallet}
          tone="amber"
        />
        <KpiCard
          title="Stock Loss Today"
          value={formatCurrency(todayStockLoss)}
          sublabel="Shortages & damaged, at cost"
          sublabelTone={todayStockLoss > 0 ? "negative" : "neutral"}
          icon={Undo2}
          tone="rose"
        />
      </div>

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
            const stockLines = new Map<string, number>();
            for (const r of trip?.stock ?? []) {
              stockLines.set(r.productId, (stockLines.get(r.productId) ?? 0) + Math.max(0, vanAvailableBottles(r)));
            }
            return (
              <Card key={v.id} className={trip ? "border-emerald-300" : ""}>
                <CardContent className="space-y-3 p-4">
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
                    <>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-slate-50 p-2">
                          <div className="text-[10px] uppercase text-slate-500">Sales</div>
                          <div className="text-sm font-bold tabular-nums">{formatCurrency(trip.summary.netSales)}</div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2">
                          <div className="text-[10px] uppercase text-slate-500">Bills</div>
                          <div className="text-sm font-bold tabular-nums">{trip.summary.salesCount}</div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2">
                          <div className="text-[10px] uppercase text-slate-500">Cash</div>
                          <div className="text-sm font-bold tabular-nums">{formatCurrency(trip.summary.expectedCash)}</div>
                        </div>
                      </div>
                      <div className="space-y-1 text-xs">
                        <div className="font-medium text-slate-600">On the lorry now</div>
                        {Array.from(stockLines.entries()).map(([pid, b]) => (
                          <div key={pid} className="flex justify-between">
                            <span className="truncate pr-2 text-slate-700">{productById.get(pid)?.name}</span>
                            <span className={`tabular-nums font-semibold ${b === 0 ? "text-slate-400" : ""}`}>{caseLabel(b, productById.get(pid))}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {(canWrite || canSettle) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {!trip && canWrite && (
                        <Button className="flex-1" disabled={v.status === "In Maintenance"} onClick={() => setLoadFor({ vehicle: v, trip: null })}>
                          <PackagePlus className="mr-1.5 h-4 w-4" /> Load Stock
                        </Button>
                      )}
                      {trip && canWrite && (
                        <Button variant="outline" size="sm" onClick={() => setLoadFor({ vehicle: v, trip })}>
                          <PackagePlus className="mr-1 h-3.5 w-3.5" /> Add Stock
                        </Button>
                      )}
                      {trip && canWrite && (
                        <Button variant="outline" size="sm" onClick={() => setExpenseTrip(trip)}>
                          <Fuel className="mr-1 h-3.5 w-3.5" /> Fuel
                        </Button>
                      )}
                      {trip && canSettle && (
                        <Button variant="emerald" size="sm" className="flex-1" onClick={() => setEndTrip(trip)}>
                          <Undo2 className="mr-1 h-3.5 w-3.5" /> End Day & Restock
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

      <div>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Past Days</h2>
        <Card>
          <CardContent className="p-0">
            <DataTable data={history} columns={columns} keyExtractor={(t) => t.id} emptyMessage="No completed days yet." />
          </CardContent>
        </Card>
      </div>

      <LoadStockModal vehicle={loadFor?.vehicle ?? null} trip={loadFor?.trip ?? null} onClose={() => setLoadFor(null)} />
      <EndDayModal trip={endTrip} onClose={() => setEndTrip(null)} />
      <TripExpenseModal trip={expenseTrip} onClose={() => setExpenseTrip(null)} />
    </div>
  );
}
