"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Phone, Route as RouteIcon, Truck, Wrench } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { Card } from "@/components/ui/card";
import { cn, formatCurrency } from "@/lib/utils";
import { vanAvailableBottles } from "@/lib/van-sales-helpers";
import {
  buildRouteBrief,
  routeForVehicleOn,
  RUN_STATUS_STYLE,
  type RouteBrief,
  type RouteRunStatus,
} from "@/lib/route-insights";
import type { Vehicle } from "@/types/erp";

type FleetStatus = RouteRunStatus | "Maintenance";

interface FleetRow {
  vehicle: Vehicle;
  brief: RouteBrief | null;
  status: FleetStatus;
  driverName?: string;
  driverPhone?: string;
  loadCases: number;
  loadLabel: string;
  salesToday: number;
  expectedCash: number;
}

export function FleetBoard({ today }: { today: string }) {
  const { state, hasPermission } = useErp();

  const rows: FleetRow[] = React.useMemo(() => {
    const routes = state.routePlans ?? [];
    const trips = state.routeTrips ?? [];
    const productById = new Map(state.products.map((p) => [p.id, p]));
    return [...state.vehicles]
      .sort((a, b) => a.registrationNumber.localeCompare(b.registrationNumber))
      .map((v) => {
        const route = routeForVehicleOn(routes, v.id, today);
        const brief = route && today ? buildRouteBrief(state, route, today) : null;
        const driver =
          state.drivers.find((d) => d.id === v.driverId) ?? state.drivers.find((d) => d.vehicleId === v.id);
        const openTrip = trips.find(
          (t) => t.vehicleId === v.id && ["Planned", "Loaded", "On Route", "Returned"].includes(t.status)
        );
        const dayTrip = trips.find((t) => t.vehicleId === v.id && t.tripDate === today);
        let onLorry = 0;
        for (const r of openTrip?.stock ?? []) {
          const bpc = Math.max(1, productById.get(r.productId)?.bottlesPerCase ?? 1);
          onLorry += Math.max(0, vanAvailableBottles(r)) / bpc;
        }
        let status: FleetStatus = brief?.status ?? (openTrip ? (openTrip.status as RouteRunStatus) : "Idle");
        if (v.status === "In Maintenance") status = "Maintenance";
        const useOnLorry = Boolean(openTrip);
        return {
          vehicle: v,
          brief,
          status,
          driverName: driver?.name,
          driverPhone: driver?.phone,
          loadCases: useOnLorry ? onLorry : brief?.neededCases ?? 0,
          loadLabel: useOnLorry ? "On lorry" : "Planned load",
          salesToday: dayTrip?.summary.sales ?? 0,
          expectedCash: openTrip?.summary.expectedCash ?? 0,
        };
      });
  }, [state, today]);

  if (rows.length === 0) return null;

  const onRoad = rows.filter((r) => ["On Route", "Loaded", "Planned", "Returned"].includes(r.status)).length;
  const deliveries = rows.reduce((s, r) => s + (r.brief?.deliveries.length ?? 0), 0);
  const collect = rows.reduce((s, r) => s + (r.brief?.collectionValue ?? 0), 0);
  const overdue = rows.reduce((s, r) => s + (r.brief?.overdueValue ?? 0), 0);

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Truck className="h-4 w-4 text-[#163b6b]" /> Fleet Today
          </h2>
          <p className="text-xs text-slate-500">Every lorry, its route, load, deliveries and money to collect.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Pill label="On road" value={`${onRoad}/${rows.length}`} />
          <Pill label="Deliveries" value={String(deliveries)} />
          <Pill label="To collect" value={formatCurrency(collect)} />
          {overdue > 0 && <Pill label="Overdue" value={formatCurrency(overdue)} warn />}
          {hasPermission("trips:read") && (
            <Link href="/routes" className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-[#163b6b] hover:bg-blue-50">
              Route Plan <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <LorryCard key={r.vehicle.id} row={r} />
        ))}
      </div>
    </section>
  );
}

function Pill({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1", warn ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-white text-slate-600")}>
      {label} <b className={cn("tabular-nums", warn ? "text-rose-700" : "text-slate-900")}>{value}</b>
    </span>
  );
}

function LorryCard({ row: r }: { row: FleetRow }) {
  const color = r.brief?.route.color ?? "#94a3b8";
  const cap = r.vehicle.capacityCases || 0;
  const pct = cap ? Math.min(100, (r.loadCases / cap) * 100) : 0;
  const over = cap > 0 && r.loadCases > cap;
  const statusClass =
    r.status === "Maintenance" ? "bg-rose-50 text-rose-700 ring-rose-200" : RUN_STATUS_STYLE[r.status];

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="h-1 w-full" style={{ background: color }} />
      <div className="flex items-start justify-between gap-3 p-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: color }}>
            {r.status === "Maintenance" ? <Wrench className="h-5 w-5" /> : <Truck className="h-5 w-5" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight text-slate-900">{r.vehicle.registrationNumber}</p>
            <p className="truncate text-xs text-slate-500">
              {r.vehicle.type}
              {r.vehicle.model ? ` · ${r.vehicle.model}` : ""}
            </p>
          </div>
        </div>
        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", statusClass)}>
          {r.status === "On Route" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
          {r.status}
        </span>
      </div>

      <div className="space-y-2.5 px-4 text-xs">
        <Row label="Route">
          {r.brief ? (
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
              <RouteIcon className="h-3.5 w-3.5 shrink-0" style={{ color }} />
              <span className="truncate">{r.brief.route.name}</span>
            </span>
          ) : (
            <span className="text-slate-400">No route assigned</span>
          )}
        </Row>
        <Row label="Driver">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium text-slate-800">{r.driverName ?? "—"}</span>
            {r.driverPhone && (
              <a href={`tel:${r.driverPhone}`} className="text-slate-400 hover:text-slate-700" title="Call driver">
                <Phone className="h-3 w-3" />
              </a>
            )}
          </span>
        </Row>
        <Row label="Rep">
          <span className="truncate font-medium text-slate-800">{r.brief?.route.repName || "—"}</span>
        </Row>
        <div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">{r.loadLabel}</span>
            <span className={cn("font-semibold tabular-nums", over ? "text-rose-600" : "text-slate-800")}>
              {r.loadCases.toFixed(0)} / {cap || "—"} cs
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className={cn("h-full rounded-full", over && "bg-rose-500")} style={{ width: `${pct}%`, background: over ? undefined : color }} />
          </div>
        </div>
      </div>

      <div className="mx-4 mt-3 grid grid-cols-3 divide-x divide-slate-100 rounded-xl bg-slate-50 py-2 text-center">
        <Stat label="Deliveries" value={String(r.brief?.deliveries.length ?? 0)} />
        <Stat label="Sales today" value={short(r.salesToday)} />
        <Stat label="To collect" value={short(r.brief?.collectionValue ?? 0)} warn={(r.brief?.overdueValue ?? 0) > 0} />
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 p-4 pt-3 text-xs">
        <span className="text-slate-500">
          {r.expectedCash > 0 ? (
            <>
              Cash on lorry <b className="text-slate-800">{formatCurrency(r.expectedCash)}</b>
            </>
          ) : (
            "\u00a0"
          )}
        </span>
        {r.brief ? (
          <Link href={`/routes?route=${r.brief.route.id}`} className="inline-flex items-center gap-1 font-semibold text-[#163b6b] hover:underline">
            View route <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <Link href="/routes" className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:underline">
            Assign route <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-slate-500">{label}</span>
      <div className="min-w-0 text-right">{children}</div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="px-1">
      <p className={cn("text-sm font-bold tabular-nums", warn ? "text-rose-600" : "text-slate-900")}>{value}</p>
      <p className="text-[10px] text-slate-500">{label}</p>
    </div>
  );
}

function short(n: number) {
  if (!n) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(n));
}
