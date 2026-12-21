"use client";

import * as React from "react";
import { useErp } from "@/store/erp-store";
import type { ExpenseRecord, RouteTrip } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils";

type Tab = "trips" | "fuel" | "maintenance" | "other";

const MAINT = "Vehicle Maintenance";

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-white p-3.5 shadow-sm">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className={`mt-1 truncate text-lg font-bold tabular-nums ${tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900"}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}

/** Column headers prefixed with "~" are hidden on small screens. */
function Table({ head, children, empty }: { head: string[]; children: React.ReactNode; empty: string }) {
  const rows = React.Children.count(children);
  return (
    <div className="table-scroll max-h-[55vh] overflow-auto rounded-xl border border-slate-200">
      <table className="w-full text-sm [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_thead]:bg-slate-50">
        <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-3 ${h.startsWith("~") ? "hidden md:table-cell" : ""} ${i === head.length - 1 ? "text-right" : "text-left"}`}>
                {h.replace("~", "")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 [&_td]:px-4 [&_td]:py-3 [&_td]:align-top">
          {children}
          {rows === 0 && (
            <tr><td colSpan={head.length} className="!py-10 text-center text-xs text-slate-400">{empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Full history of one lorry or one driver: trips/routes, fuel, maintenance and other costs. */
export function RecordsModal({
  kind,
  id,
  onClose,
}: {
  kind: "vehicle" | "driver";
  id: string | null;
  onClose: () => void;
}) {
  const { state } = useErp();
  const [tab, setTab] = React.useState<Tab>("trips");
  const [month, setMonth] = React.useState(false);
  if (!id) return null;

  const vehicle = kind === "vehicle" ? state.vehicles.find((v) => v.id === id) : undefined;
  const driver = kind === "driver" ? state.drivers.find((d) => d.id === id) : undefined;
  if (!vehicle && !driver) return null;

  const thisMonth = new Date().toISOString().slice(0, 7);
  const inRange = (date: string) => !month || date.slice(0, 7) === thisMonth;

  const trips: RouteTrip[] = (state.routeTrips ?? [])
    .filter((t) => (kind === "vehicle" ? t.vehicleId === id : t.driverId === id))
    .filter((t) => t.status !== "Cancelled" && inRange(t.tripDate))
    .sort((a, b) => b.tripDate.localeCompare(a.tripDate));
  const tripIds = new Set(trips.map((t) => t.id));

  const expenses: ExpenseRecord[] = state.expenses
    .filter((e) => (kind === "vehicle" ? e.vehicleId === id : !!e.tripId && tripIds.has(e.tripId)))
    .filter((e) => inRange(e.date))
    .sort((a, b) => b.date.localeCompare(a.date));
  const fuel = expenses.filter((e) => e.category === "Fuel");
  const maint = expenses.filter((e) => e.category === MAINT);
  const other = expenses.filter((e) => e.category !== "Fuel" && e.category !== MAINT);
  const sum = (xs: ExpenseRecord[]) => xs.reduce((a, e) => a + e.amount, 0);

  const km = (t: RouteTrip) =>
    t.endMileage != null && t.startMileage != null ? Math.max(0, t.endMileage - t.startMileage) : 0;
  const totalKm = trips.reduce((a, t) => a + km(t), 0);
  const sales = trips.reduce((a, t) => a + t.summary.netSales, 0);
  const profit = trips.reduce((a, t) => a + t.summary.netProfit, 0);
  const tripLabel = (tripId?: string | null) => state.routeTrips?.find((t) => t.id === tripId)?.tripNumber ?? "—";

  const title =
    kind === "vehicle" ? `${vehicle?.registrationNumber} · Records` : `${driver?.name} · Records`;
  const tabs: [Tab, string, number][] = [
    ["trips", "Trips & Routes", trips.length],
    ["fuel", "Fuel", fuel.length],
    ["maintenance", "Maintenance", maint.length],
    ["other", "Other expenses", other.length],
  ];

  const expenseRows = (list: ExpenseRecord[]) =>
    list.map((e) => (
      <tr key={e.id}>
        <td className="whitespace-nowrap text-slate-700">{formatDate(e.date)}</td>
        <td>
          <p className="font-medium text-slate-900">{e.description}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {e.category} · {e.paidTo} · {e.paymentMethod}
            {kind === "driver" && ` · ${state.vehicles.find((v) => v.id === e.vehicleId)?.registrationNumber ?? "—"}`}
          </p>
        </td>
        <td className="hidden text-xs text-slate-500 md:table-cell">{tripLabel(e.tripId)}</td>
        <td className="text-right font-semibold tabular-nums">{formatCurrency(e.amount)}</td>
      </tr>
    ));
  const expHead = ["Date", "Description", "~Trip", "Amount"];

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={title}
      description={
        vehicle
          ? `${vehicle.model} · ${vehicle.type} · ${formatNumber(vehicle.mileageKm)} km · last service ${vehicle.lastServiceDate ? formatDate(vehicle.lastServiceDate) : "—"}, next ${vehicle.nextServiceDate ? formatDate(vehicle.nextServiceDate) : "—"}`
          : `${driver?.phone} · Licence ${driver?.licenseNumber}`
      }
    >
      <div className="space-y-5">
        <div className="flex justify-end">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {([[false, "All time"], [true, "This month"]] as const).map(([m, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setMonth(m)}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${month === m ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Sales" value={formatCurrency(sales)} sub={`${trips.length} trips · ${formatNumber(totalKm)} km`} />
          <Stat label="Total expenses" value={formatCurrency(sum(expenses))} sub={`Fuel ${formatCurrency(sum(fuel))} · Maint. ${formatCurrency(sum(maint))} · Other ${formatCurrency(sum(other))}`} />
          <Stat label="Net profit" value={formatCurrency(profit)} tone={profit < 0 ? "bad" : "good"} sub={totalKm > 0 ? `Fuel ${formatCurrency(sum(fuel) / totalKm)} / km` : undefined} />
        </div>

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {tabs.map(([k, label, n]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`shrink-0 cursor-pointer rounded-full px-4 py-2 text-xs font-semibold ${tab === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {label} <span className="opacity-70">{n}</span>
            </button>
          ))}
        </div>

        {tab === "trips" && (
          <Table head={["Trip", "Route", "Status", "~Km", "Sales", "Profit"]} empty="No trips recorded.">
            {trips.map((t) => (
              <tr key={t.id}>
                <td className="whitespace-nowrap">
                  <p className="font-medium text-slate-900">{formatDate(t.tripDate)}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">{t.tripNumber}</p>
                </td>
                <td>
                  <p className="text-slate-900">{t.routeName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {kind === "vehicle" ? [t.driverName, ...t.reps.map((r) => r.userName)].join(" · ") : t.vehicleRegistration}
                  </p>
                </td>
                <td><StatusBadge status={t.status === "Settled" ? "Completed" : t.status} /></td>
                <td className="hidden text-right tabular-nums text-slate-600 md:table-cell">{km(t) || "—"}</td>
                <td className="text-right tabular-nums">{formatCurrency(t.summary.netSales)}</td>
                <td className="text-right">
                  <p className={`font-semibold tabular-nums ${t.summary.netProfit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{formatCurrency(t.summary.netProfit)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">exp {formatCurrency(t.summary.expenses)}</p>
                </td>
              </tr>
            ))}
          </Table>
        )}
        {tab === "fuel" && <Table head={expHead} empty="No fuel records.">{expenseRows(fuel)}</Table>}
        {tab === "maintenance" && <Table head={expHead} empty="No maintenance records.">{expenseRows(maint)}</Table>}
        {tab === "other" && <Table head={expHead} empty="No other expenses.">{expenseRows(other)}</Table>}
      </div>
    </Modal>
  );
}
