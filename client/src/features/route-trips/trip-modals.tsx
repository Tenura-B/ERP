"use client";

import * as React from "react";
import { Printer, Search, X } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Customer, Product, RouteTrip, RouteTripLoad, SalesOrder, TripDaySheet, Vehicle } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { formatCurrency, formatDate, formatNumber, localTodayIso } from "@/lib/utils";
import { givenInExchange, returnType, splitCases, splitLabel, nextLoadNumber, vanAvailableBottles } from "@/lib/van-sales-helpers";
import { routeForVehicleOn } from "@/lib/route-insights";
import { printEndDayReport } from "@/lib/end-day-report";

export type UnitName = "Case" | "Carton" | "Pack" | "Bottle";

export function unitsFor(p: Product | undefined): UnitName[] {
  if (!p) return ["Case", "Bottle"];
  const units: UnitName[] = ["Case"];
  if (p.bottlesPerCarton && p.bottlesPerCarton > 1) units.push("Carton");
  if (p.bottlesPerPack && p.bottlesPerPack > 1) units.push("Pack");
  units.push("Bottle");
  return units;
}

export function bottlesFor(p: Product | undefined, unit: UnitName, qty: number) {
  if (!p) return 0;
  const per =
    unit === "Case"
      ? p.bottlesPerCase
      : unit === "Carton"
        ? p.bottlesPerCarton ?? 1
        : unit === "Pack"
          ? p.bottlesPerPack ?? 1
          : 1;
  return Math.max(0, Math.trunc(qty)) * Math.max(1, per);
}

/** Preview price only — the server always recomputes. */
export function unitPriceFor(p: Product, unit: UnitName, customerId?: string) {
  if (unit === "Case")
    return (customerId && p.customerPrices?.[customerId]) || p.wholesalePricePerCase;
  if (unit === "Pack")
    return p.packPrice ?? (p.bottlesPerPack ?? 1) * p.sellingPricePerBottle;
  if (unit === "Carton")
    return p.cartonPrice ?? (p.bottlesPerCarton ?? 1) * p.sellingPricePerBottle;
  return p.sellingPricePerBottle;
}

/** Product name with its variant, e.g. "Cola 500ml". */
export function productName(p?: { name: string; variant?: string | null }) {
  if (!p) return "Product";
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

/** "3 cs + 4 ea" style label. */
export function caseLabel(bottles: number, p?: Product) {
  const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
  const cs = Math.floor(bottles / bpc);
  const ea = bottles % bpc;
  if (bpc === 1) return `${formatNumber(bottles)} ea`;
  return ea ? (cs ? `${cs} cs + ${ea} ea` : `${ea} ea`) : `${cs} cs`;
}

function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
      {message}
    </div>
  );
}

function NumInput({
  value,
  onChange,
  className = "",
  placeholder = "0",
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
}) {
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={0}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-9 text-right tabular-nums ${className}`}
    />
  );
}

// ─── Load stock onto a lorry (first load or top-up) ────────────────────────

export function LoadStockModal({
  vehicle,
  trip,
  onClose,
}: {
  vehicle: Vehicle | null;
  /** Today's open day for this lorry (loads its next trip), or null for the first load. */
  trip: RouteTrip | null;
  onClose: () => void;
}) {
  if (!vehicle) return null;
  return <LoadStockForm vehicle={vehicle} trip={trip} onClose={onClose} />;
}

function LoadStockForm({
  vehicle,
  trip,
  onClose,
}: {
  vehicle: Vehicle;
  trip: RouteTrip | null;
  onClose: () => void;
}) {
  const { state, createTrip, loadTrip, getProductStock, createRep } = useErp();
  const tripNo = nextLoadNumber(trip);
  const [newRepOpen, setNewRepOpen] = React.useState(false);
  const [newRepName, setNewRepName] = React.useState("");
  const [repBusy, setRepBusy] = React.useState(false);
  const [driverId, setDriverId] = React.useState(vehicle.driverId || "");
  // Defaults to this lorry's scheduled route for today, but can be switched for a one-off day change.
  const activeRoutes = (state.routePlans ?? []).filter((r) => r.active);
  const [routeName, setRouteName] = React.useState(
    () => routeForVehicleOn(activeRoutes, vehicle.id, localTodayIso())?.name ?? ""
  );
  const myRoutes = activeRoutes.filter((r) => r.vehicleId === vehicle.id);
  const otherRoutes = activeRoutes.filter((r) => r.vehicleId !== vehicle.id);
  const [repIds, setRepIds] = React.useState<string[]>([]);
  const [qty, setQty] = React.useState<Record<string, { cs: string; btl: string }>>({});
  const [search, setSearch] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const reps =
    state.salesReps && state.salesReps.length > 0
      ? state.salesReps
      : state.users.map((u) => ({ id: u.id, name: u.name, role: u.role }));

  const products = state.products.filter(
    (p) =>
      p.active &&
      (!search ||
        `${p.name} ${p.variant ?? ""} ${p.sku} ${p.brand}`.toLowerCase().includes(search.toLowerCase()))
  );
  const productById = new Map(state.products.map((p) => [p.id, p]));

  // Sales are counted at End Day, so what is left from earlier trips is not known yet:
  // each later trip is checked against the lorry's capacity on its own.
  const casesOnBoard = (tripNo > 1 ? [] : trip?.stock ?? []).reduce((s, r) => {
    const p = productById.get(r.productId);
    return s + Math.max(0, vanAvailableBottles(r)) / Math.max(1, p?.bottlesPerCase ?? 1);
  }, 0);
  const bottlesOf = (pid: string) => {
    const p = productById.get(pid);
    return bottlesFor(p, "Case", Number(qty[pid]?.cs) || 0) + bottlesFor(p, "Bottle", Number(qty[pid]?.btl) || 0);
  };
  const setLine = (pid: string, patch: Partial<{ cs: string; btl: string }>) =>
    setQty((q) => ({ ...q, [pid]: { ...(q[pid] ?? { cs: "", btl: "" }), ...patch } }));
  // Loose bottles count toward capacity as part of a case.
  const casesNew = Object.keys(qty).reduce(
    (s, pid) => s + bottlesOf(pid) / Math.max(1, productById.get(pid)?.bottlesPerCase ?? 1),
    0
  );
  const totalCases = casesOnBoard + casesNew;
  const over = totalCases > vehicle.capacityCases + 1e-9;

  const saveRep = async () => {
    if (newRepName.trim().length < 2) return setError("Enter the rep name.");
    setRepBusy(true);
    const res = await createRep(newRepName.trim());
    setRepBusy(false);
    if (!res.ok) return setError(res.message);
    const rep = (res.data as { rep?: { id: string } } | undefined)?.rep;
    if (rep) setRepIds([rep.id]);
    setNewRepName("");
    setNewRepOpen(false);
    setError("");
  };

  const submit = async () => {
    const items = Object.keys(qty)
      .map((productId) => ({ productId, unit: "Bottle", quantity: bottlesOf(productId) }))
      .filter((it) => it.quantity > 0);
    if (!items.length) return setError("Enter how many cases or bottles to load.");
    for (const it of items) {
      const p = productById.get(it.productId);
      const avail = getProductStock(it.productId).availableBottles;
      if (it.quantity > avail) return setError(`Only ${caseLabel(avail, p)} of ${productName(p)} in the warehouse.`);
    }
    if (!trip && !driverId) return setError("Select the driver.");
    setBusy(true);
    const res = trip
      ? await loadTrip(trip.id, items)
      : await createTrip({ tripDate: localTodayIso(), vehicleId: vehicle.id, driverId, repIds, items, routeName: routeName || undefined });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Load Trip ${tripNo} · ${vehicle.registrationNumber}`}
      description="Enter cases and loose bottles for each product. They leave the warehouse right away, and the load cannot be edited afterwards."
    >
      <div className="space-y-4">
        <ErrorBox message={error} />

        {tripNo > 1 && (
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            Enter only the new stock going on now. It is added to today&apos;s earlier trips, and everything is counted together at End Day.
          </p>
        )}

        {!trip && (
          <div>
            <Label>Route</Label>
            <Select value={routeName} onChange={(e) => setRouteName(e.target.value)}>
              <option value="">No route (Daily Route)</option>
              {myRoutes.length > 0 && (
                <optgroup label="This lorry's routes">
                  {myRoutes.map((r) => (
                    <option key={r.id} value={r.name}>{r.name} · {r.dayOfWeek || "Any day"}</option>
                  ))}
                </optgroup>
              )}
              {otherRoutes.length > 0 && (
                <optgroup label="Other routes">
                  {otherRoutes.map((r) => (
                    <option key={r.id} value={r.name}>{r.name} · {r.dayOfWeek || "Any day"}</option>
                  ))}
                </optgroup>
              )}
            </Select>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">Delivering on a different day this week? Pick the route here; its usual day stays the same.</p>
          </div>
        )}

        {!trip && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Driver *</Label>
              <Select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Select driver</option>
                {state.drivers.map((d) => (
                  <option key={d.id} value={d.id} disabled={d.status === "On Route"}>
                    {d.name}{d.status === "On Route" ? " (on road)" : ""}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <Label>Sales Rep (optional)</Label>
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--primary)] hover:underline"
                  onClick={() => setNewRepOpen((o) => !o)}
                >
                  {newRepOpen ? "Cancel" : "+ New rep"}
                </button>
              </div>
              {newRepOpen ? (
                <div className="flex gap-2">
                  <Input
                    autoFocus
                    placeholder="Rep name"
                    value={newRepName}
                    onChange={(e) => setNewRepName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void saveRep();
                      }
                    }}
                  />
                  <Button size="sm" className="h-9" onClick={saveRep} disabled={repBusy}>
                    {repBusy ? "…" : "Add"}
                  </Button>
                </div>
              ) : (
                <Select
                  value={repIds[0] ?? ""}
                  onChange={(e) => setRepIds(e.target.value ? [e.target.value] : [])}
                >
                  <option value="">No rep</option>
                  {reps.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </Select>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input className="pl-8" placeholder="Search product…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold tabular-nums ${over ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700"}`}>
            {totalCases.toFixed(1).replace(/\.0$/, "")} / {vehicle.capacityCases} cases
          </div>
        </div>

        <div className="max-h-[50vh] divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
          {products.map((p) => {
            const avail = getProductStock(p.id).availableBottles;
            const want = bottlesOf(p.id);
            return (
              <div key={p.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{productName(p)}</div>
                  <div className={`text-[11px] ${want > avail ? "text-rose-600" : "text-slate-500"}`}>
                    {caseLabel(avail, p)} in warehouse
                  </div>
                </div>
                {p.bottlesPerCase > 1 && (
                  <>
                    <NumInput className="w-16 sm:w-20" value={qty[p.id]?.cs ?? ""} onChange={(v) => setLine(p.id, { cs: v })} />
                    <span className="text-xs text-slate-500">cs</span>
                  </>
                )}
                <NumInput className="w-16 sm:w-20" value={qty[p.id]?.btl ?? ""} onChange={(v) => setLine(p.id, { btl: v })} />
                <span className="text-xs text-slate-500">ea</span>
              </div>
            );
          })}
          {products.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No products found.</p>}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || over || casesNew <= 0}>
            {busy ? "Loading…" : `Load ${casesNew.toFixed(1).replace(/\.0$/, "")} Cases`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── The day's trips (Trip 1, Trip 2, ...) ─────────────────────────────────

function loadTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Read-only list of the lorry's trips that day, open by default to show what was loaded. */
export function TripLoadsList({
  trip,
  onCancel,
}: {
  trip: RouteTrip;
  /** Given for admins on an open day: cancels the latest load. */
  onCancel?: (load: RouteTripLoad) => void;
}) {
  const { state } = useErp();
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const loads = trip.loads ?? [];
  if (!loads.length) return null;
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
      {loads.map((l, i) => {
        const byProduct = new Map<string, number>();
        for (const it of l.items) byProduct.set(it.productId, (byProduct.get(it.productId) ?? 0) + it.bottles);
        const rows = Array.from(byProduct.entries());
        const total = splitCases(rows.map(([pid, bottles]) => ({ bottles, bottlesPerCase: productById.get(pid)?.bottlesPerCase })));
        return (
          <details key={l.id} open>
            <summary className="cursor-pointer px-3 py-2.5 hover:bg-slate-50">
              <span className="font-semibold text-slate-900">Trip {l.loadNumber}</span>
              <span className="text-slate-500"> · {loadTime(l.loadedAt)} · </span>
              <span className="font-semibold tabular-nums text-slate-900">{splitLabel(total)}</span>
            </summary>
            <div className="space-y-1.5 px-3 pb-3">
              {rows.map(([pid, b]) => (
                <div key={pid} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words text-slate-700">{productName(productById.get(pid))}</span>
                  <span className="shrink-0 font-medium tabular-nums text-slate-900">{caseLabel(b, productById.get(pid))}</span>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 pt-1 text-slate-500">
                <span>Loaded by {l.loadedBy}</span>
                {onCancel && i === loads.length - 1 && (
                  <button type="button" className="cursor-pointer font-semibold text-rose-600 hover:underline" onClick={() => onCancel(l)}>
                    Cancel load
                  </button>
                )}
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}

export function CancelLoadModal({
  trip,
  load,
  onClose,
  onDone,
}: {
  trip: RouteTrip;
  load: RouteTripLoad;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { cancelLoad } = useErp();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await cancelLoad(trip.id, load.id);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onDone(res.message);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel Trip ${load.loadNumber} load · ${trip.vehicleRegistration}`}
      description="Everything loaded on this trip goes back to the warehouse, and you can load it again. This only works before any sale or return is recorded on the trip."
    >
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Keep load</Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>{busy ? "Cancelling…" : "Cancel load"}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Counter load requests still waiting for a lorry; each can be cancelled before it is loaded. */
export function CancelRequestsModal({
  requests,
  title,
  onClose,
  onDone,
}: {
  requests: SalesOrder[];
  title: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { state, advanceOrderStatus } = useErp();
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const cancel = async (o: SalesOrder) => {
    if (!reason.trim()) return setError("Enter the reason first.");
    setError("");
    setBusyId(o.id);
    const res = await advanceOrderStatus(o.id, "Cancelled", reason.trim());
    setBusyId(null);
    if (!res.ok) return setError(res.message);
    onDone(`${o.orderNumber} cancelled. No stock had left the warehouse.`);
    if (requests.length <= 1) onClose();
  };
  return (
    <Modal open onClose={onClose} title={title} description="Requests added at the POS counter. No stock has left the warehouse yet, so cancelling only removes them from the list.">
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div>
          <Label>Reason *</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it not needed?" />
        </div>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {requests.map((o) => (
            <div key={o.id} className="flex items-start justify-between gap-3 p-3">
              <div className="min-w-0 text-xs text-slate-600">
                <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
                <p>{formatDate(o.orderDate)}{o.salesRepName ? ` · by ${o.salesRepName}` : ""}</p>
                <p className="mt-1 break-words">
                  {o.items
                    .map((it) => {
                      const p = productById.get(it.productId);
                      return `${productName(p)} ${caseLabel(it.quantity * (it.bottlesPerUnit ?? 1), p)}`;
                    })
                    .join(", ")}
                </p>
              </div>
              <Button size="sm" variant="destructive" className="shrink-0" disabled={busyId !== null} onClick={() => cancel(o)}>
                {busyId === o.id ? "Cancelling…" : "Cancel request"}
              </Button>
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Edit the POS load list, then load the lorry ───────────────────────────

export function EditLoadListModal({
  route,
  vehicle,
  need,
  trip,
  onClose,
  onLoaded,
}: {
  route: { id: string; name: string } | null;
  vehicle?: Vehicle;
  /** Billed load list: [productId, bottles]. */
  need: [string, number][];
  /** Open trip of this lorry (stock already on board counts toward capacity). */
  trip: RouteTrip | null;
  onClose: () => void;
  onLoaded: (message: string) => void;
}) {
  if (!route || !vehicle) return null;
  return <EditLoadListForm key={route.id} route={route} vehicle={vehicle} need={need} trip={trip} onClose={onClose} onLoaded={onLoaded} />;
}

function EditLoadListForm({
  route,
  vehicle,
  need,
  trip,
  onClose,
  onLoaded,
}: {
  route: { id: string; name: string };
  vehicle: Vehicle;
  need: [string, number][];
  trip: RouteTrip | null;
  onClose: () => void;
  onLoaded: (message: string) => void;
}) {
  const { state, loadLorryBills, getProductStock } = useErp();
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const [rows, setRows] = React.useState(() =>
    need.map(([pid, b]) => {
      const bpc = Math.max(1, productById.get(pid)?.bottlesPerCase ?? 1);
      return { pid, cs: String(Math.floor(b / bpc)), btl: b % bpc ? String(b % bpc) : "" };
    })
  );
  const [addId, setAddId] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const bottlesOf = (r: { pid: string; cs: string; btl: string }) => {
    const p = productById.get(r.pid);
    return bottlesFor(p, "Case", Number(r.cs) || 0) + bottlesFor(p, "Bottle", Number(r.btl) || 0);
  };
  const setRow = (pid: string, patch: Partial<{ cs: string; btl: string }>) =>
    setRows((rs) => rs.map((r) => (r.pid === pid ? { ...r, ...patch } : r)));

  const tripNo = nextLoadNumber(trip);
  // Later trips are checked on their own (see LoadStockForm).
  const casesOnBoard = (tripNo > 1 ? [] : trip?.stock ?? []).reduce(
    (s, r) => s + Math.max(0, vanAvailableBottles(r)) / Math.max(1, productById.get(r.productId)?.bottlesPerCase ?? 1),
    0
  );
  const casesNew = rows.reduce((s, r) => s + bottlesOf(r) / Math.max(1, productById.get(r.pid)?.bottlesPerCase ?? 1), 0);
  const over = casesOnBoard + casesNew > vehicle.capacityCases + 1e-9;
  const addable = state.products.filter((p) => p.active && !rows.some((r) => r.pid === p.id));

  const submit = async () => {
    const items = rows.map((r) => ({ productId: r.pid, bottles: bottlesOf(r) })).filter((i) => i.bottles > 0);
    if (!items.length) return setError("The load list is empty. Add at least one product.");
    for (const it of items) {
      const p = productById.get(it.productId);
      const avail = getProductStock(it.productId).availableBottles;
      if (it.bottles > avail) return setError(`Only ${caseLabel(avail, p)} of ${productName(p)} in the warehouse.`);
    }
    setBusy(true);
    const res = await loadLorryBills(route.id, undefined, items);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onLoaded(res.message);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Edit Load List · Trip ${tripNo} · ${vehicle.registrationNumber}`}
      description={`${route.name} · Change quantities, add or remove products, then load. Stock leaves the warehouse only when you press Load.`}
    >
      <div className="space-y-4">
        <ErrorBox message={error} />

        <div className="flex flex-wrap items-center gap-2">
          <Select className="min-w-0 flex-1" value={addId} onChange={(e) => setAddId(e.target.value)}>
            <option value="">Add a product…</option>
            {addable.map((p) => (
              <option key={p.id} value={p.id}>{productName(p)}</option>
            ))}
          </Select>
          <Button
            variant="outline"
            disabled={!addId}
            onClick={() => { setRows((rs) => [...rs, { pid: addId, cs: "", btl: "" }]); setAddId(""); }}
          >
            Add
          </Button>
          <div className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold tabular-nums ${over ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700"}`}>
            {casesOnBoard + casesNew > 0 ? (casesOnBoard + casesNew).toFixed(1) : "0"} / {vehicle.capacityCases} cases
          </div>
        </div>

        <div className="max-h-[50vh] divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
          {rows.map((r) => {
            const p = productById.get(r.pid);
            const avail = getProductStock(r.pid).availableBottles;
            const short = bottlesOf(r) > avail;
            return (
              <div key={r.pid} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{productName(p)}</div>
                  <div className={`text-[11px] ${short ? "text-rose-600" : "text-slate-500"}`}>{caseLabel(avail, p)} in warehouse</div>
                </div>
                <NumInput className="w-20" value={r.cs} onChange={(v) => setRow(r.pid, { cs: v })} placeholder="cs" />
                <NumInput className="w-20" value={r.btl} onChange={(v) => setRow(r.pid, { btl: v })} placeholder="ea" />
                <button
                  type="button"
                  aria-label="Remove"
                  className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  onClick={() => setRows((rs) => rs.filter((x) => x.pid !== r.pid))}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
          {rows.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No products. Add one above.</p>}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || over || casesNew <= 0 || vehicle.status === "In Maintenance"}>
            {busy ? "Loading…" : `Load ${casesNew.toFixed(1).replace(/\.0$/, "")} Cases onto Lorry`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── End of day: count what came back, restock ─────────────────────────────

export function EndDayModal({
  trip,
  onClose,
  onSettled,
}: {
  trip: RouteTrip | null;
  onClose: () => void;
  onSettled?: (id: string) => void;
}) {
  if (!trip) return null;
  return <EndDayForm key={trip.id} trip={trip} onClose={onClose} onSettled={onSettled} />;
}

/** Day summary of a settled trip, built from the saved trip data. */
export function TripSummaryModal({ trip, onClose }: { trip: RouteTrip | null; onClose: () => void }) {
  const { state, currentUser } = useErp();
  const [printMsg, setPrintMsg] = React.useState("");
  if (!trip) return null;
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const m = new Map<string, { productId: string; loaded: number; left: number; damaged: number }>();
  for (const r of trip.stock) {
    const g = m.get(r.productId) ?? { productId: r.productId, loaded: 0, left: 0, damaged: 0 };
    g.loaded += r.loadedBottles;
    g.left += r.countedGoodBottles;
    g.damaged += r.damagedOnVanBottles ?? 0;
    m.set(r.productId, g);
  }
  const rows = Array.from(m.values()).map((g) => {
    const p = productById.get(g.productId);
    return { ...g, p, bpc: Math.max(1, p?.bottlesPerCase ?? 1), sold: Math.max(0, g.loaded - g.left - g.damaged) };
  });
  const total = (f: (r: (typeof rows)[number]) => number) => splitLabel(splitCases(rows.map((r) => ({ bottles: f(r), bottlesPerCase: r.bpc }))));
  const sm = trip.summary;
  return (
    <Modal open onClose={onClose} size="xl" title={`Day Summary · ${trip.vehicleRegistration}`} description={`${trip.tripNumber} · ${trip.tripDate}`}>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Loaded" value={total((r) => r.loaded)} />
          <Stat label="Sold" value={total((r) => r.sold)} tone="good" />
          <Stat label="Left on lorry" value={total((r) => r.left)} />
          <Stat label="Sales" value={formatCurrency(sm.netSales)} />
        </div>
        <TripLoadsList trip={trip} />
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-3 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <span>Product</span><span className="text-right">Loaded</span><span className="text-right">Sold</span><span className="text-right">Left</span>
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            {rows.length === 0 && <p className="px-4 py-6 text-center text-xs text-slate-400">No stock on this trip.</p>}
            {rows.map((r) => (
              <div key={r.productId} className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-3 px-4 py-2.5 tabular-nums">
                <span className="truncate font-medium text-slate-900">{productName(r.p)}</span>
                <span className="text-right">{caseLabel(r.loaded, r.p)}</span>
                <span className="text-right text-emerald-700">{caseLabel(r.sold, r.p)}</span>
                <span className="text-right">{caseLabel(r.left, r.p)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Gross profit" value={formatCurrency(sm.grossProfit)} tone={sm.grossProfit < 0 ? "bad" : "good"} />
          <Stat label="Expenses" value={formatCurrency(sm.expenses)} />
          <Stat label="Net profit" value={formatCurrency(sm.netProfit)} tone={sm.netProfit < 0 ? "bad" : "good"} />
        </div>
        <TripReturnsSummary trip={trip} />
        {trip.daySheet && <DaySheetView sheet={trip.daySheet} />}
        {printMsg && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{printMsg}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 print:hidden">
          <Button
            variant="outline"
            onClick={() => {
              const ok = printEndDayReport(trip, state, currentUser?.name);
              setPrintMsg(ok ? "" : "The report window was blocked. Allow pop-ups for this site and try again.");
            }}
          >
            <Printer className="mr-1.5 h-4 w-4" /> Print Day Report
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Day total of everything the lorry took back, plus the cash from price increases. */
function TripReturnsSummary({ trip }: { trip: RouteTrip }) {
  const { state } = useErp();
  const all = state.returns.filter((r) => r.tripId === trip.id);
  if (all.length === 0) return null;
  const valueOnly = all.filter((r) => !r.productId);
  const returns = all.flatMap((r) => (r.productId ? [{ ...r, productId: r.productId }] : []));
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const btlOf = (r: (typeof returns)[number]) =>
    r.unit === "Case" ? r.quantity * Math.max(1, productById.get(r.productId)?.bottlesPerCase ?? 1) : r.quantity;
  const byProduct = new Map<string, { returned: number; exchanged: number }>();
  for (const r of returns) {
    const g = byProduct.get(r.productId) ?? { returned: 0, exchanged: 0 };
    g.returned += btlOf(r);
    byProduct.set(r.productId, g);
    for (const x of givenInExchange(r)) {
      const e = byProduct.get(x.productId) ?? { returned: 0, exchanged: 0 };
      e.exchanged += x.bottles;
      byProduct.set(x.productId, e);
    }
  }
  const totalOf = (f: (g: { returned: number; exchanged: number }) => number) =>
    splitLabel(splitCases(Array.from(byProduct.entries()).map(([pid, g]) => ({ bottles: f(g), bottlesPerCase: productById.get(pid)?.bottlesPerCase }))));
  const priceCash = returns.reduce((s, r) => s + (r.priceDiffPaid === "Cash" ? r.priceDifference ?? 0 : 0), 0);
  const priceCredit = returns.reduce((s, r) => s + (r.priceDiffPaid === "Credit" ? r.priceDifference ?? 0 : 0), 0);
  const refunds = returns.reduce((s, r) => s + (r.refundAmount ?? 0), 0);
  const credits = returns.reduce((s, r) => s + (r.creditAmount ?? 0), 0);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-slate-900">Returns</h3>
      {valueOnly.length > 0 && (
        <SheetList
          title="Returns"
          empty=""
          rows={valueOnly.map((r) => ({ k: r.id, label: [returnType(r), r.reason].filter(Boolean).join(" · "), sub: r.creditAmount > 0 ? "shop account" : "off the cash", amount: r.creditAmount || r.refundAmount || 0 }))}
        />
      )}
      {returns.length > 0 && (<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Taken back" value={totalOf((g) => g.returned)} />
        <Stat label="Given in exchange" value={totalOf((g) => g.exchanged)} />
        <Stat label="Price increase (cash)" value={formatCurrency(priceCash)} tone={priceCash > 0 ? "good" : undefined} />
        <Stat label="Cash refunds" value={formatCurrency(refunds)} tone={refunds > 0 ? "bad" : undefined} />
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 text-sm">
        <div className="grid grid-cols-[1.6fr_1fr_1fr] gap-3 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          <span>Product</span><span className="text-right">Taken back</span><span className="text-right">Given</span>
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from(byProduct.entries()).map(([pid, g]) => {
            const p = productById.get(pid);
            return (
              <div key={pid} className="grid grid-cols-[1.6fr_1fr_1fr] gap-3 px-4 py-2 tabular-nums">
                <span className="truncate font-medium text-slate-900">{productName(p)}</span>
                <span className="text-right">{g.returned ? caseLabel(g.returned, p) : "—"}</span>
                <span className="text-right">{g.exchanged ? caseLabel(g.exchanged, p) : "—"}</span>
              </div>
            );
          })}
        </div>
      </div>
      {(priceCredit > 0 || credits > 0) && (
        <p className="text-[11px] text-slate-500">
          {priceCredit > 0 ? `Price increase on credit: ${formatCurrency(priceCredit)}. ` : ""}
          {credits > 0 ? `Credited to shop accounts: ${formatCurrency(credits)}.` : ""}
        </p>
      )}
      </>)}
    </div>
  );
}

function SheetList({ title, rows, empty }: { title: string; rows: { k: string; label: string; sub?: string; amount: number }[]; empty: string }) {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="flex justify-between bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
        <span>{title}</span>
        {total > 0 && <span className="tabular-nums text-slate-900">{formatCurrency(total)}</span>}
      </div>
      <div className="divide-y divide-slate-100 text-xs">
        {rows.length === 0 && <p className="px-3 py-2 text-slate-400">{empty}</p>}
        {rows.map((r) => (
          <div key={r.k} className="flex justify-between gap-2 px-3 py-1.5">
            <span className="truncate text-slate-800">
              {r.label}
              {r.sub && <span className="ml-1 text-slate-400">{r.sub}</span>}
            </span>
            <span className="tabular-nums">{formatCurrency(r.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DaySheetView({ sheet }: { sheet: TripDaySheet }) {
  const credit = sheet.outletSales.filter((l) => l.method === "Credit");
  const cheques = [
    ...sheet.outletSales.filter((l) => l.method === "Cheque").map((l) => ({ ...l, sub: `sale · ${l.chequeNumber ?? ""}` })),
    ...sheet.collections.filter((l) => l.method === "Cheque").map((l) => ({ ...l, sub: `due · ${l.chequeNumber ?? ""}` })),
  ];
  const notes = Object.entries(sheet.denominations ?? {}).filter(([k]) => k !== "coins");
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-slate-900">Balance Sheet{sheet.saleInvoiceNumber ? ` · ${sheet.saleInvoiceNumber}` : ""}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-3">
          <SheetList title="Cheques" empty="No cheques." rows={cheques.map((c, i) => ({ k: `c${i}`, label: c.customerName, sub: c.sub, amount: c.amount }))} />
          <SheetList title="Credit given" empty="No credit given." rows={credit.map((c, i) => ({ k: `r${i}`, label: c.customerName, sub: c.invoiceNumber, amount: c.amount }))} />
          <SheetList title="Credit collection" empty="Nothing collected." rows={sheet.collections.map((c, i) => ({ k: `k${i}`, label: c.customerName, sub: c.method, amount: c.amount }))} />
          <SheetList title="Discounts" empty="No discounts." rows={sheet.discounts.map((d, i) => ({ k: `d${i}`, label: d.outletName ?? "Outlet", amount: d.amount }))} />
          {sheet.returns && (
            <SheetList
              title="Returns"
              empty="No returns."
              rows={sheet.returns.map((r, i) => ({ k: `x${i}`, label: r.quantity > 0 ? `${r.customerName} · ${r.quantity} ${r.unit} ${r.productName}` : r.productName, sub: r.refund ? (r.quantity > 0 ? "cash refund" : "off the cash") : r.credit ? "credit" : r.priceDifference ? `exchanged · price diff ${r.priceDiffPaid === "Credit" ? "on credit" : "paid cash"}` : "exchanged", amount: r.refund || r.credit || r.priceDifference || 0 }))}
            />
          )}
          {sheet.expenses && (
            <SheetList title="Expenses" empty="No expenses." rows={sheet.expenses.map((e, i) => ({ k: `e${i}`, label: `${e.category} · ${e.description}`, sub: e.method, amount: e.amount }))} />
          )}
        </div>
        <div className="space-y-3">
          {sheet.denominations && (
            <SheetList
              title="Cash details"
              empty="—"
              rows={[
                ...notes.map(([n, q]) => ({ k: n, label: `${n} × ${q}`, amount: Number(n) * q })),
                ...(sheet.denominations.coins ? [{ k: "coins", label: "Coins", amount: sheet.denominations.coins }] : []),
              ]}
            />
          )}
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">Cash balance</div>
            <div className="divide-y divide-slate-100">
              <BalanceRow label="Sale value" value={sheet.saleGross} />
              <BalanceRow label="Credit collection (cash)" value={sheet.collectedCash} sign="+" />
              <BalanceRow label="Credit given" value={sheet.creditGiven} sign="−" />
              <BalanceRow label="Discounts" value={sheet.discountTotal} sign="−" />
              <BalanceRow label="Cheques (sales)" value={sheet.saleCheques} sign="−" />
              <BalanceRow label="Expenses (cash)" value={sheet.cashExpenses} sign="−" />
              {sheet.cashRefunds > 0 && <BalanceRow label="Refunds (cash)" value={sheet.cashRefunds} sign="−" />}
              {(sheet.exchangeCash ?? 0) > 0 && <BalanceRow label="Price difference (exchanges)" value={sheet.exchangeCash ?? 0} sign="+" />}
              {sheet.openingCash > 0 && <BalanceRow label="Opening float" value={sheet.openingCash} sign="+" />}
              <BalanceRow label="Cash expected" value={sheet.expectedCash} strong />
              <BalanceRow label="Cash" value={sheet.countedCash} />
              <BalanceRow label="Balance" value={sheet.variance} strong tone={Math.abs(sheet.variance) < 1 ? undefined : sheet.variance < 0 ? "bad" : "good"} />
            </div>
            {sheet.varianceReason && (
              <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-600">
                {sheet.variance < 0 ? "Shortage" : "Over"}: {sheet.varianceReason}
                {sheet.varianceNote ? ` — ${sheet.varianceNote}` : ""}
                {sheet.shortageChargedTo ? ` · charged to ${sheet.shortageChargedTo.toLowerCase()}` : ""}
                {sheet.approvedBy ? ` · approved by ${sheet.approvedBy}` : ""}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 truncate text-sm font-bold tabular-nums ${tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

// ─── Day sheet (balance sheet) pieces ──────────────────────────────────────

export const NOTES = ["5000", "2000", "1000", "500", "100", "50", "20"] as const;
/** Mirrors CASH_VARIANCE_TOLERANCE on the server. */
const VARIANCE_TOLERANCE = 1000;
const VARIANCE_REASONS = ["Counting error", "Change given", "Driver shortage", "Unrecorded expense", "Other"] as const;

type OutletSaleRow = { key: number; customerId: string; method: "Credit" | "Cheque"; amount: string; chequeNumber: string; bankName: string; chequeDate: string };
type CollectionRow = { key: number; customerId: string; method: "Cash" | "Cheque"; amount: string; chequeNumber: string; bankName: string; chequeDate: string };
type DiscountRow = { key: number; customerId: string; amount: string };

let rowKey = 1;
const newRowKey = () => rowKey++;

/** Search-as-you-type outlet picker; unknown names can be registered on the spot. */
function OutletSelect({
  value,
  onChange,
  outlets,
  onRegister,
}: {
  value: string;
  onChange: (v: string) => void;
  outlets: Customer[];
  onRegister?: (name: string, phone: string) => Promise<string | null>;
}) {
  const selected = outlets.find((c) => c.id === value);
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [registering, setRegistering] = React.useState(false);
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const boxRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setRegistering(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const term = q.trim().toLowerCase();
  const matches = (term ? outlets.filter((c) => c.name.toLowerCase().includes(term) || c.phone.includes(term)) : outlets).slice(0, 30);

  const register = async () => {
    if (!onRegister || !q.trim()) return;
    setBusy(true);
    setErr("");
    const id = await onRegister(q.trim(), phone.trim());
    setBusy(false);
    if (!id) return setErr("Could not register the outlet.");
    onChange(id);
    setOpen(false);
    setRegistering(false);
    setQ("");
    setPhone("");
  };

  return (
    <div ref={boxRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex h-9 w-full cursor-pointer items-center justify-between rounded-lg border bg-white px-3 text-left text-sm ${selected ? "border-slate-200 text-slate-900" : "border-dashed border-slate-300 text-slate-400"}`}
      >
        <span className="truncate">{selected ? selected.name : "Choose outlet…"}</span>
        {selected && selected.outstandingBalance > 0 && (
          <span className="ml-2 shrink-0 text-[11px] text-amber-600">owes {formatCurrency(selected.outstandingBalance)}</span>
        )}
      </button>
      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 p-2">
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type outlet name or phone…" className="h-8 text-sm" />
          </div>
          {!registering ? (
            <div className="max-h-56 overflow-y-auto">
              {matches.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setOpen(false);
                    setQ("");
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span className="truncate">{c.name}</span>
                  <span className={`ml-2 shrink-0 text-[11px] ${c.outstandingBalance > 0 ? "text-amber-600" : "text-slate-400"}`}>
                    {c.outstandingBalance > 0 ? `owes ${formatCurrency(c.outstandingBalance)}` : c.phone}
                  </span>
                </button>
              ))}
              {matches.length === 0 && <p className="px-3 py-3 text-xs text-slate-400">No outlet found.</p>}
              {onRegister && (
                <button
                  type="button"
                  onClick={() => setRegistering(true)}
                  className="w-full cursor-pointer border-t border-slate-100 px-3 py-2.5 text-left text-sm font-semibold text-[var(--primary)] hover:bg-slate-50"
                >
                  + Register {q.trim() ? `“${q.trim()}”` : "a new outlet"}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 p-3">
              <p className="text-xs font-semibold text-slate-700">New outlet</p>
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Outlet name" className="h-8 text-sm" />
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className="h-8 text-sm" />
              {err && <p className="text-[11px] text-rose-600">{err}</p>}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setRegistering(false)}>Back</Button>
                <Button size="sm" onClick={register} disabled={busy || !q.trim()}>{busy ? "Saving…" : "Register & use"}</Button>
              </div>
              <p className="text-[10px] text-slate-400">Added to this route. Fill in the address later under Customers.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ChequeFields({ row, set }: { row: { chequeNumber: string; bankName: string; chequeDate: string }; set: (k: "chequeNumber" | "bankName" | "chequeDate", v: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Input placeholder="Cheque no." value={row.chequeNumber} onChange={(e) => set("chequeNumber", e.target.value)} className="h-8 text-xs" />
      <Input placeholder="Bank" value={row.bankName} onChange={(e) => set("bankName", e.target.value)} className="h-8 text-xs" />
      <Input type="date" value={row.chequeDate} onChange={(e) => set("chequeDate", e.target.value)} className="h-8 text-xs" />
    </div>
  );
}

function RemoveBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove">
      <X className="h-4 w-4" />
    </button>
  );
}

/** Cancel a saved entry, with a yes/no step so one wrong tap changes nothing. */
function CancelEntry({ what, onConfirm }: { what: string; onConfirm: () => Promise<void> }) {
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  if (!asking)
    return (
      <button type="button" aria-label={`Cancel ${what}`} onClick={() => setAsking(true)} className="cursor-pointer rounded px-1.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50">
        Cancel
      </button>
    );
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5 text-xs">
      <span className="text-slate-700">Cancel this {what}?</span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onConfirm();
          setBusy(false);
          setAsking(false);
        }}
        className="cursor-pointer rounded bg-rose-600 px-2 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
      >
        {busy ? "Cancelling…" : "Yes, cancel"}
      </button>
      <button type="button" disabled={busy} onClick={() => setAsking(false)} className="cursor-pointer rounded border border-slate-200 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50">
        Keep
      </button>
    </span>
  );
}

function BalanceRow({ label, value, sign, strong, tone }: { label: string; value: number; sign?: "+" | "−"; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <div className={`flex items-center justify-between px-3 py-1.5 text-xs ${strong ? "bg-slate-50 font-bold text-slate-900" : "text-slate-600"}`}>
      <span>{label}</span>
      <span className={`tabular-nums ${tone === "bad" ? "text-rose-600" : tone === "good" ? "text-emerald-700" : ""}`}>
        {sign && value ? `${sign} ` : ""}{formatCurrency(value)}
      </span>
    </div>
  );
}

const NOT_COUNTED = { cs: "", btl: "", dmg: "" };
const COUNT_GRID = "md:grid-cols-[1.7fr_1.1fr_1.4fr_0.8fr_1.2fr]";
/** End Day starts with the stock count. Returns are values only, so they never change it. */
const COUNT_STEP = 0;
const RETURNS_STEP = 1;

function EndDayForm({ trip, onClose, onSettled }: { trip: RouteTrip; onClose: () => void; onSettled?: (id: string) => void }) {
  const { state, settleTrip, cancelTripEntry, addCustomer, setRouteOutlets, hasPermission } = useErp();
  const canApproveShortage = hasPermission("trips:approve_variance");
  const tripReturns = state.returns.filter((r) => r.tripId === trip.id);
  const tripExpenses = state.expenses.filter((e) => e.tripId === trip.id);
  const cashRefunds = tripReturns.reduce((s, r) => s + (r.refundAmount ?? 0), 0);
  const exchanges = tripReturns.filter((r) => (r.replacementBottles ?? 0) > 0);
  const exchangeCash = exchanges.reduce((s, r) => s + (r.priceDiffPaid === "Cash" ? r.priceDifference ?? 0 : 0), 0);
  const exchangeCredit = exchanges.reduce((s, r) => s + (r.priceDiffPaid === "Credit" ? r.priceDifference ?? 0 : 0), 0);
  const exchangeByProduct = Array.from(
    exchanges.flatMap(givenInExchange).reduce((m, g) => m.set(g.productId, (m.get(g.productId) ?? 0) + g.bottles), new Map<string, number>()),
  );
  const givenByProduct = new Map(exchangeByProduct);
  const cashExpenses = tripExpenses.filter((e) => e.paymentMethod === "Cash").reduce((s, e) => s + e.amount, 0);
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const tripRoute = (state.routePlans ?? []).find((r) => r.name === trip.routeName);

  // Quick-register an outlet; resolves with its id once it shows up in state.
  const pendingCode = React.useRef<{ code: string; resolve: (id: string | null) => void } | null>(null);
  React.useEffect(() => {
    const p = pendingCode.current;
    if (!p) return;
    const c = state.customers.find((x) => x.code === p.code);
    if (c) {
      pendingCode.current = null;
      p.resolve(c.id);
    }
  }, [state.customers]);
  const registerOutlet = async (name: string, phone: string): Promise<string | null> => {
    const max = state.customers.reduce((m, c) => {
      const n = /^CUS-(\d+)$/.exec(c.code);
      return n ? Math.max(m, Number(n[1])) : m;
    }, 0);
    const code = `CUS-${max + 1}`;
    const found = new Promise<string | null>((resolve) => {
      pendingCode.current = { code, resolve };
      setTimeout(() => resolve(null), 8000);
    });
    const res = await addCustomer({
      code,
      name,
      category: "Grocery Shop",
      contactPerson: name,
      phone: phone || "-",
      email: "",
      billingAddress: tripRoute?.name ?? trip.routeName ?? "-",
      deliveryAddress: tripRoute?.name ?? trip.routeName ?? "-",
      paymentTerms: "Net 15",
      creditLimit: 0,
      customDiscountPct: 0,
      active: true,
    });
    if (!res.ok) {
      pendingCode.current = null;
      return null;
    }
    const id = await found;
    if (id && tripRoute) {
      const onRoute = state.customers.filter((c) => c.routeId === tripRoute.id).map((c) => c.id);
      await setRouteOutlets(tripRoute.id, [...onRoute, id]);
    }
    return id;
  };

  // Outlets: the trip's route first, then every other active shop.
  const outlets = React.useMemo(() => {
    const route = (state.routePlans ?? []).find((r) => r.name === trip.routeName);
    const shops = state.customers.filter((c) => c.code !== "CUS-WALKIN");
    const onRoute = route ? shops.filter((c) => c.routeId === route.id) : [];
    const rest = shops.filter((c) => !onRoute.includes(c)).sort((a, b) => a.name.localeCompare(b.name));
    return [...onRoute.sort((a, b) => (a.stopOrder ?? 0) - (b.stopOrder ?? 0)), ...rest];
  }, [state.customers, state.routePlans, trip.routeName]);

  const [outletSales, setOutletSales] = React.useState<OutletSaleRow[]>([]);
  const [collections, setCollections] = React.useState<CollectionRow[]>([]);
  const [discounts, setDiscounts] = React.useState<DiscountRow[]>([]);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [coins, setCoins] = React.useState("");
  const [step, setStep] = React.useState(COUNT_STEP);
  const [skipCount, setSkipCount] = React.useState(false);
  const [varianceReason, setVarianceReason] = React.useState("");
  const [varianceNote, setVarianceNote] = React.useState("");
  const [chargedTo, setChargedTo] = React.useState<"" | "Driver" | "Company">("");
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [expenseOpen, setExpenseOpen] = React.useState(false);
  const [notice, setNotice] = React.useState("");

  // Per product: what was loaded on the lorry (morning + top-ups).
  const groups = React.useMemo(() => {
    const m = new Map<string, { productId: string; onLorry: number; cost: number }>();
    for (const r of trip.stock) {
      const g = m.get(r.productId) ?? { productId: r.productId, onLorry: 0, cost: 0 };
      const avail = Math.max(0, vanAvailableBottles(r));
      g.onLorry += avail;
      g.cost += avail * (Number(r.unitCostPerBottle) || 0);
      m.set(r.productId, g);
    }
    // Stock loaded from old counter bills was marked sold at loading; it is still on the lorry until counted.
    const billed = new Map<string, number>();
    for (const o of state.orders)
      if (o.tripId === trip.id && o.routeId)
        for (const it of o.items) billed.set(it.productId, (billed.get(it.productId) ?? 0) + it.quantity * (it.bottlesPerUnit ?? 1));
    for (const [productId, bottles] of billed) {
      const g = m.get(productId) ?? { productId, onLorry: 0, cost: 0 };
      const unit = trip.stock.find((r) => r.productId === productId)?.unitCostPerBottle ?? 0;
      g.onLorry += bottles;
      g.cost += bottles * (Number(unit) || 0);
      m.set(productId, g);
    }
    return Array.from(m.values());
  }, [trip, state.orders]);

  const [count, setCount] = React.useState<Record<string, { cs: string; btl: string; dmg: string }>>({});
  const [carryOver, setCarryOver] = React.useState(true);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const num = (v: string) => Number(v) || 0;
  const lines = groups.map((g) => {
    const p = productById.get(g.productId);
    const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
    const c = count[g.productId] ?? NOT_COUNTED;
    const good = Math.trunc(num(c.cs)) * bpc + Math.trunc(num(c.btl));
    const damaged = Math.trunc(num(c.dmg));
    // An empty line means "not counted yet", never "all sold".
    const isCounted = g.onLorry === 0 || c.cs !== "" || c.btl !== "";
    const tooMany = good + damaged > g.onLorry;
    const left = Math.min(g.onLorry, good);
    const dmg = Math.min(g.onLorry - left, damaged);
    const sold = isCounted ? g.onLorry - left - dmg : 0;
    const value = p ? Math.floor(sold / bpc) * unitPriceFor(p, "Case") + (sold % bpc) * unitPriceFor(p, "Bottle") : 0;
    const unitCost = g.onLorry > 0 ? g.cost / g.onLorry : 0;
    return { g, p, bpc, c, left, dmg, isCounted, tooMany, sold, value, cogs: sold * unitCost, damageCost: dmg * unitCost };
  });
  const toCount = lines.filter((l) => l.g.onLorry > 0);
  const uncounted = toCount.filter((l) => !l.isCounted);
  const allCounted = uncounted.length === 0;
  const totalOf = (f: (l: (typeof lines)[number]) => number) => splitCases(lines.map((l) => ({ bottles: f(l), bottlesPerCase: l.bpc })));
  const totalLoaded = totalOf((l) => l.g.onLorry);
  const totalLeft = totalOf((l) => l.left);
  const totalDamaged = lines.reduce((s, l) => s + l.dmg, 0);
  const totalSold = totalOf((l) => l.sold);
  const salesValue = lines.reduce((s, l) => s + l.value, 0);
  const expenses = trip.summary.expenses;

  const setCnt = (pid: string, patch: Partial<{ cs: string; btl: string; dmg: string }>) =>
    setCount((c) => ({ ...c, [pid]: { ...(c[pid] ?? NOT_COUNTED), ...patch } }));
  const allLeft = (l: { g: { onLorry: number }; bpc: number }) =>
    l.bpc > 1 ? { cs: String(Math.floor(l.g.onLorry / l.bpc)), btl: String(l.g.onLorry % l.bpc) } : { cs: "", btl: String(l.g.onLorry) };
  const fillRest = (fill: (l: (typeof lines)[number]) => { cs: string; btl: string }) =>
    setCount((c) => ({ ...c, ...Object.fromEntries(uncounted.map((l) => [l.g.productId, { ...l.c, ...fill(l) }])) }));

  // ── Balance sheet totals (preview; the server recomputes) ──
  const discountTotal = discounts.reduce((s, d) => s + num(d.amount), 0);
  const creditGiven = outletSales.filter((r) => r.method === "Credit").reduce((s, r) => s + num(r.amount), 0);
  const saleCheques = outletSales.filter((r) => r.method === "Cheque").reduce((s, r) => s + num(r.amount), 0);
  const collectedCash = collections.filter((r) => r.method === "Cash").reduce((s, r) => s + num(r.amount), 0);
  const collectedCheques = collections.filter((r) => r.method === "Cheque").reduce((s, r) => s + num(r.amount), 0);
  const taxPct = state.settings.taxRatePct ?? 0;
  const saleTax = Math.round(Math.max(0, salesValue - discountTotal) * taxPct) / 100;
  const netSale = Math.max(0, salesValue - discountTotal) + saleTax;
  // The trip so far (returns, exchanges, expenses, van bills) plus what this count adds. Same sum as the day summary.
  const netProfit = trip.summary.netProfit + netSale - lines.reduce((s, l) => s + l.cogs + l.damageCost, 0);
  // trip.summary.expectedCash = opening float + van cash sales + refunds/expenses so far
  const expectedCash = trip.summary.expectedCash + netSale - creditGiven - saleCheques + collectedCash;
  const counted = NOTES.reduce((s, n) => s + Number(n) * Math.round(num(notes[n] ?? "")), 0) + num(coins);
  // A typed 0 is a count too: the crew handed in nothing.
  const anyCount = coins !== "" || Object.values(notes).some((v) => v !== "");
  const variance = counted - expectedCash;

  const shopName = (id: string) => state.customers.find((c) => c.id === id && c.code !== "CUS-WALKIN")?.name ?? "";
  const cancelEntry = async (kind: "return" | "expense", entryId: string) => {
    setError("");
    setNotice("");
    const res = await cancelTripEntry(trip.id, kind, entryId);
    if (res.ok) setNotice(res.message);
    else setError(res.message);
  };

  const updRow = <T extends { key: number }>(set: React.Dispatch<React.SetStateAction<T[]>>, key: number, patch: Partial<T>) =>
    set((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const delRow = <T extends { key: number }>(set: React.Dispatch<React.SetStateAction<T[]>>, key: number) =>
    set((rows) => rows.filter((r) => r.key !== key));

  const submit = async () => {
    setError("");
    /** Open the step with the problem, so the message matches what is on screen. */
    const fail = (at: number, message: string) => {
      setStep(at);
      setError(message);
    };
    const over = lines.find((l) => l.tooMany);
    if (over)
      return fail(COUNT_STEP, `${productName(over.p)}: the count is more than the ${caseLabel(over.g.onLorry, over.p)} that can be on the lorry. Count again, without old products taken back from shops.`);
    if (!allCounted)
      return fail(COUNT_STEP, `Count ${uncounted.length === 1 ? productName(uncounted[0].p) : `the ${uncounted.length} products still marked “Not counted”`}. If everything was sold, press “All sold”.`);
    const noCheque = (r: OutletSaleRow | CollectionRow) => r.method === "Cheque" && (!r.chequeNumber || !r.bankName || !r.chequeDate);
    if (outletSales.some((r) => !r.customerId || num(r.amount) <= 0)) return fail(2, "Every credit and cheque line needs an outlet and an amount.");
    if (outletSales.some(noCheque)) return fail(2, "Enter cheque number, bank and date for every cheque.");
    if (creditGiven + saleCheques > netSale + 0.01) return fail(2, "Credit and cheque sales are more than today's sale value.");
    if (collections.some((r) => !r.customerId || num(r.amount) <= 0)) return fail(3, "Every collection line needs an outlet and an amount.");
    if (collections.some(noCheque)) return fail(3, "Enter cheque number, bank and date for every cheque.");
    if (discounts.some((d) => num(d.amount) <= 0)) return fail(3, "Enter an amount for every discount line.");
    if (discountTotal > salesValue + 0.001) return fail(3, "Discounts are more than today's sale value.");
    if (!cashDone) return fail(LAST, "Count the cash handed in (or tick “Skip the note count”).");
    if (outOfTolerance && anyCount) {
      if (!varianceReason) return fail(LAST, `Cash is ${isShort ? "short" : "over"} by ${formatCurrency(Math.abs(variance))}. Select a reason.`);
      if (isShort && !chargedTo) return fail(LAST, "Choose who bears the shortage: driver or company.");
      if (isShort && !canApproveShortage) return fail(LAST, "A supervisor must approve this shortage. Recount, or ask a supervisor to end the day.");
    }
    const cheque = (r: OutletSaleRow | CollectionRow) =>
      r.method === "Cheque" ? { chequeNumber: r.chequeNumber, bankName: r.bankName, chequeDate: r.chequeDate } : {};
    const denominations: Record<string, number> = {};
    for (const n of NOTES) if ((notes[n] ?? "") !== "") denominations[n] = Math.round(num(notes[n]));
    if (coins !== "") denominations.coins = num(coins);
    setBusy(true);
    const res = await settleTrip(trip.id, {
      products: lines.map((l) => ({ productId: l.g.productId, returnedBottles: l.left, damagedBottles: l.dmg })),
      outletSales: outletSales.map((r) => ({ customerId: r.customerId, method: r.method, amount: num(r.amount), ...cheque(r) })),
      collections: collections.map((r) => ({ customerId: r.customerId, method: r.method, amount: num(r.amount), ...cheque(r) })),
      discounts: discounts.map((d) => ({
        customerId: d.customerId || undefined,
        outletName: outlets.find((c) => c.id === d.customerId)?.name,
        amount: num(d.amount),
      })),
      ...(anyCount ? { denominations } : {}),
      ...(outOfTolerance && anyCount
        ? {
            varianceReason: varianceReason as (typeof VARIANCE_REASONS)[number],
            varianceNote: varianceNote.trim() || undefined,
            ...(isShort && chargedTo ? { shortageChargedTo: chargedTo } : {}),
          }
        : {}),
      carryOver,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onSettled?.(trip.id);
    onClose();
  };

  const steps = [
    { id: COUNT_STEP, label: "Stock count", hint: "What is left on the lorry", badge: toCount.length === 0 ? "" : allCounted ? `${splitLabel(totalSold)} sold` : "", todo: allCounted ? "" : `${uncounted.length} of ${toCount.length} to count` },
    { id: RETURNS_STEP, label: "Returns & expenses", hint: "Refunds and costs on the road", badge: tripReturns.length + tripExpenses.length ? `${tripReturns.length} ret · ${tripExpenses.length} exp` : "" },
    { id: 2, label: "Credit & cheques", hint: "Today's sales not paid in cash", badge: outletSales.length ? formatCurrency(creditGiven + saleCheques) : "" },
    { id: 3, label: "Collections", hint: "Old dues & discounts", badge: collections.length + discounts.length ? formatCurrency(collectedCash + collectedCheques) : "" },
    { id: 4, label: "Cash count", hint: "Notes handed in", badge: anyCount ? formatCurrency(counted) : "" },
  ];
  /** Nothing to hand in (all credit, or no sales) needs no note count. */
  const cashDone = anyCount || skipCount || (allCounted && Math.abs(expectedCash) <= VARIANCE_TOLERANCE);
  const LAST = steps.length - 1;
  const vanCashSales = trip.summary.expectedCash - trip.openingCash + cashRefunds + cashExpenses - exchangeCash;
  const outOfTolerance = (anyCount || !skipCount) && Math.abs(variance) > VARIANCE_TOLERANCE;
  const isShort = outOfTolerance && variance < 0;
  const addOutletSale = () => setOutletSales((r) => [...r, { key: newRowKey(), customerId: "", method: "Credit", amount: "", chequeNumber: "", bankName: "", chequeDate: localTodayIso() }]);
  const addCollection = () => setCollections((r) => [...r, { key: newRowKey(), customerId: "", method: "Cash", amount: "", chequeNumber: "", bankName: "", chequeDate: localTodayIso() }]);
  const addDiscount = () => setDiscounts((r) => [...r, { key: newRowKey(), customerId: "", amount: "" }]);
  const varianceTone = !anyCount ? "none" : Math.abs(variance) < 1 ? "ok" : variance < 0 ? "short" : "over";

  return (
    <Modal
      open
      onClose={onClose}
      size="full"
      title={`End Day & Restock · ${trip.vehicleRegistration}`}
      description={`${trip.tripNumber} · ${trip.routeName || "No route"} · ${trip.driverName}`}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* ── Left: steps ── */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {steps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${step === s.id ? "border-[var(--primary)] bg-[var(--primary)]/5 ring-1 ring-[var(--primary)]" : "border-slate-200 hover:bg-slate-50"}`}
              >
                <div className="flex items-center gap-2">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${step === s.id ? "bg-[var(--primary)] text-white" : s.badge ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                    {s.badge && step !== s.id ? "✓" : s.id + 1}
                  </span>
                  <span className="truncate text-sm font-semibold text-slate-900">{s.label}</span>
                </div>
                <p className={`mt-0.5 truncate pl-7 text-[11px] ${s.todo ? "font-semibold text-amber-700" : "text-slate-500"}`}>{s.todo || s.badge || s.hint}</p>
              </button>
            ))}
          </div>

          <ErrorBox message={error} />

          {step === COUNT_STEP && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Count what is left on the lorry</h3>
                  <p className="text-xs text-slate-500">
                    Type what you count. What is missing is billed as sold, including good products given for returns. Don&apos;t count old products taken back from shops.
                  </p>
                </div>
                {toCount.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${allCounted ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                      {toCount.length - uncounted.length} of {toCount.length} counted
                    </span>
                    {allCounted ? (
                      <Button size="sm" variant="outline" onClick={() => setCount({})}>Clear count</Button>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" onClick={() => fillRest(() => ({ cs: "", btl: "0" }))}>Rest all sold</Button>
                        <Button size="sm" variant="outline" onClick={() => fillRest(allLeft)}>Rest not sold</Button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {toCount.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500">No stock is left on this lorry to count.</p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <div className={`hidden bg-slate-50 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:grid ${COUNT_GRID}`}>
                    <span>Product</span>
                    <span className="text-right">Should be on lorry</span>
                    <span className="text-center">Good, left (cs · ea)</span>
                    <span className="text-center">Damaged (ea)</span>
                    <span className="grid grid-cols-2 gap-2 text-right"><span>Sold cs</span><span>Sold ea</span></span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {toCount.map((l) => {
                      const { g, p, bpc, c, tooMany, isCounted, sold, value } = l;
                      return (
                        <div key={g.productId} className={`grid grid-cols-2 items-center gap-3 px-4 py-3 md:gap-4 ${COUNT_GRID} ${isCounted ? "" : "bg-amber-50/40"}`}>
                          <div className="col-span-2 min-w-0 md:col-span-1">
                            <p className="truncate font-semibold text-slate-900">{productName(p)}</p>
                            <p className="text-[11px] text-slate-500">{bpc} ea / case</p>
                            {(givenByProduct.get(g.productId) ?? 0) > 0 && (
                              <p className="text-[11px] text-sky-700">{caseLabel(givenByProduct.get(g.productId) ?? 0, p)} given in exchanges, already taken off</p>
                            )}
                            {tooMany && <p className="text-xs font-medium text-rose-600">More than the {caseLabel(g.onLorry, p)} on the lorry</p>}
                          </div>
                          <p className="col-span-2 text-sm font-bold tabular-nums text-slate-900 md:col-span-1 md:text-right">
                            <span className="mr-1 text-xs font-medium text-slate-500 md:hidden">Should be on lorry</span>
                            {caseLabel(g.onLorry, p)}
                          </p>
                          <div className="col-span-2 md:col-span-1">
                            <span className="mb-1 block text-xs text-slate-500 md:hidden">Good, left on lorry</span>
                            <div className="flex items-center gap-2">
                              {bpc > 1 && <NumInput className="w-full text-base" value={c.cs} onChange={(v) => setCnt(g.productId, { cs: v })} placeholder="cs" />}
                              <NumInput className="w-full text-base" value={c.btl} onChange={(v) => setCnt(g.productId, { btl: v })} placeholder="ea" />
                            </div>
                          </div>
                          <div>
                            <span className="mb-1 block text-xs text-slate-500 md:hidden">Damaged (ea)</span>
                            <NumInput className="w-full text-base" value={c.dmg} onChange={(v) => setCnt(g.productId, { dmg: v })} placeholder="0" />
                          </div>
                          <div className="text-right text-sm tabular-nums">
                            {isCounted ? (
                              <>
                                <span className="mb-1 block text-xs text-slate-500 md:hidden">Sold (cs · ea)</span>
                                <p className="grid grid-cols-2 gap-2 font-semibold text-emerald-700">
                                  <span>{bpc > 1 ? formatNumber(Math.floor(sold / bpc)) : "—"}</span>
                                  <span>{formatNumber(bpc > 1 ? sold % bpc : sold)}</span>
                                </p>
                                {sold > 0 && <p className="text-xs text-slate-600">{formatCurrency(value)}</p>}
                              </>
                            ) : (
                              <>
                                <p className="font-semibold text-amber-700">Not counted</p>
                                <button type="button" onClick={() => setCnt(g.productId, { cs: "", btl: "0" })} className="cursor-pointer text-xs font-semibold text-[var(--primary)] hover:underline">
                                  All sold
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold tabular-nums">
                    <div className={`hidden items-center md:grid md:gap-4 ${COUNT_GRID}`}>
                      <span>Total</span>
                      <span className="text-right">{splitLabel(totalLoaded)}</span>
                      <span className="text-center">{splitLabel(totalLeft)}</span>
                      <span className="text-center">{totalDamaged ? `${formatNumber(totalDamaged)} ea` : "—"}</span>
                      <span className="grid grid-cols-2 gap-2 text-right text-emerald-700">
                        <span>{formatNumber(totalSold.cs)}</span>
                        <span>{formatNumber(totalSold.ea)}</span>
                      </span>
                    </div>
                    <div className="space-y-1 md:hidden">
                      <p className="flex justify-between"><span>Total</span><span>{splitLabel(totalLoaded)}</span></p>
                      <p className="flex justify-between"><span>Left</span><span>{splitLabel(totalLeft)}</span></p>
                      <p className="flex justify-between text-emerald-700"><span>Sold</span><span>{splitLabel(totalSold)}</span></p>
                    </div>
                    <p className="mt-1 text-right text-emerald-700">{formatCurrency(salesValue)}</p>
                  </div>
                </div>
              )}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <input type="checkbox" className="mt-1" checked={carryOver} onChange={(e) => setCarryOver(e.target.checked)} />
                <span>
                  <b>Keep leftover stock on the lorry</b> for tomorrow
                  <span className="block text-xs text-slate-500">Untick to unload it back to the warehouse.</span>
                </span>
              </label>
            </div>
          )}

          {step === 2 && (
            <StepPanel
              title="Credit & cheque sales"
              help="Outlets that took goods today but did not pay cash. Credit goes onto their account; a cheque pays their bill straight away."
              empty={outletSales.length === 0}
              emptyText="Every outlet paid in cash today."
              onAdd={addOutletSale}
              addLabel="Add outlet"
              total={creditGiven + saleCheques}
            >
              {outletSales.map((r, i) => (
                <EntryCard key={r.key} index={i} onRemove={() => delRow(setOutletSales, r.key)}>
                  <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto_10rem]">
                    <OutletSelect value={r.customerId} onChange={(v) => updRow(setOutletSales, r.key, { customerId: v })} outlets={outlets} onRegister={registerOutlet} />
                    <MethodToggle value={r.method} options={["Credit", "Cheque"]} onChange={(m) => updRow(setOutletSales, r.key, { method: m as OutletSaleRow["method"] })} />
                    <NumInput className="w-full text-base" value={r.amount} onChange={(v) => updRow(setOutletSales, r.key, { amount: v })} placeholder="Amount" />
                  </div>
                  {r.method === "Cheque" && <ChequeFields row={r} set={(k, v) => updRow(setOutletSales, r.key, { [k]: v })} />}
                </EntryCard>
              ))}
            </StepPanel>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <StepPanel
                title="Credit collection"
                help="Money outlets paid today against earlier credit — the full amount or an instalment. It is applied to their oldest bills first."
                empty={collections.length === 0}
                emptyText="No old dues collected today."
                onAdd={addCollection}
                addLabel="Add collection"
                total={collectedCash + collectedCheques}
              >
                {collections.map((r, i) => {
                  const owes = outlets.find((c) => c.id === r.customerId)?.outstandingBalance ?? 0;
                  return (
                    <EntryCard key={r.key} index={i} onRemove={() => delRow(setCollections, r.key)}>
                      <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto_10rem]">
                        <OutletSelect value={r.customerId} onChange={(v) => updRow(setCollections, r.key, { customerId: v })} outlets={outlets} onRegister={registerOutlet} />
                        <MethodToggle value={r.method} options={["Cash", "Cheque"]} onChange={(m) => updRow(setCollections, r.key, { method: m as CollectionRow["method"] })} />
                        <NumInput className="w-full text-base" value={r.amount} onChange={(v) => updRow(setCollections, r.key, { amount: v })} placeholder="Amount" />
                      </div>
                      {r.customerId && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-700">Owes {formatCurrency(owes)}</span>
                          {num(r.amount) > 0 && <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700">After: {formatCurrency(Math.max(0, owes - num(r.amount)))}</span>}
                          {owes > 0 && !num(r.amount) && (
                            <button type="button" className="cursor-pointer font-semibold text-[var(--primary)] hover:underline" onClick={() => updRow(setCollections, r.key, { amount: String(owes) })}>
                              Paid in full
                            </button>
                          )}
                          {num(r.amount) > owes && <span className="text-amber-600">Extra goes to advance</span>}
                        </div>
                      )}
                      {r.method === "Cheque" && <ChequeFields row={r} set={(k, v) => updRow(setCollections, r.key, { [k]: v })} />}
                    </EntryCard>
                  );
                })}
              </StepPanel>

              <StepPanel
                title="Discounts"
                help="Discounts given to outlets today. They come off the day's sale."
                empty={discounts.length === 0}
                emptyText="No discounts today."
                onAdd={addDiscount}
                addLabel="Add discount"
                total={discountTotal}
              >
                {discounts.map((d, i) => (
                  <EntryCard key={d.key} index={i} onRemove={() => delRow(setDiscounts, d.key)}>
                    <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_10rem]">
                      <OutletSelect value={d.customerId} onChange={(v) => updRow(setDiscounts, d.key, { customerId: v })} outlets={outlets} onRegister={registerOutlet} />
                      <NumInput className="w-full text-base" value={d.amount} onChange={(v) => updRow(setDiscounts, d.key, { amount: v })} placeholder="Amount" />
                    </div>
                  </EntryCard>
                ))}
              </StepPanel>
            </div>
          )}

          {step === RETURNS_STEP && (
            <div className="space-y-5">
              {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
              <div className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Returns</h3>
                    <p className="text-xs text-slate-500">Enter only the value of what shops gave back. It comes off the cash to hand in.</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setReturnOpen(true)}>+ Add return</Button>
                </div>
                {exchanges.length > 0 && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm">
                    <p className="font-semibold text-sky-900">Given in exchanges today</p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sky-800">
                      {exchangeByProduct.map(([pid, b]) => {
                        const p = productById.get(pid);
                        return (
                          <span key={pid}>
                            {productName(p)}: <b>{caseLabel(b, p)}</b>
                          </span>
                        );
                      })}
                    </div>
                    {(exchangeCash > 0 || exchangeCredit > 0) && (
                      <p className="mt-1 text-xs text-sky-700">
                        Price difference: {formatCurrency(exchangeCash)} collected in cash{exchangeCredit > 0 ? ` · ${formatCurrency(exchangeCredit)} on outlet credit` : ""}
                      </p>
                    )}
                  </div>
                )}
                {tripReturns.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">No returns on this trip.</p>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 text-sm">
                    {tripReturns.map((r) => !r.productId ? (
                      <div key={r.id} className="grid grid-cols-[1.2fr_2fr_1fr] items-center gap-3 px-4 py-2.5">
                        <p className="font-medium text-slate-900">{returnType(r)}</p>
                        <p className="truncate text-slate-600">{[shopName(r.partyId), r.reason].filter(Boolean).join(" · ") || "—"}</p>
                        <p className="text-right tabular-nums">{formatCurrency(r.creditAmount || (r.refundAmount ?? 0))} <span className="text-[11px] text-slate-500">{r.creditAmount > 0 ? "Shop account" : "Cash"}</span></p>
                        <div className="col-span-3 -mt-1 text-right"><CancelEntry what="return" onConfirm={() => cancelEntry("return", r.id)} /></div>
                      </div>
                    ) : (
                      <div key={r.id} className="grid grid-cols-[1.4fr_1.4fr_1fr_1fr] items-center gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{shopName(r.partyId) || "Lorry"}</p>
                          <p className="text-[11px] text-slate-400">{r.returnNumber}</p>
                        </div>
                        <p className="truncate text-slate-700">{(() => { const p = productById.get(r.productId); return `${caseLabel(r.unit === "Case" ? r.quantity * Math.max(1, p?.bottlesPerCase ?? 1) : r.quantity, p)} ${productName(p)}`; })()}</p>
                        <span className={`w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.condition === "Good" || r.condition === "Sellable" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{r.condition}</span>
                        <p className="text-right tabular-nums">
                          {(r.refundAmount ?? 0) > 0 ? <span className="text-rose-600">− {formatCurrency(r.refundAmount ?? 0)} cash</span> : r.creditAmount > 0 ? <span className="text-slate-600">{formatCurrency(r.creditAmount)} credit</span> : (r.priceDifference ?? 0) > 0 ? <span className={r.priceDiffPaid === "Cash" ? "text-emerald-600" : "text-amber-600"}>Exchanged · + {formatCurrency(r.priceDifference ?? 0)} {r.priceDiffPaid === "Cash" ? "cash" : "credit"}</span> : <span className="text-slate-500">Exchanged</span>}
                          {givenInExchange(r).length > 0 && <span className="block text-[11px] text-slate-500">Gave {givenInExchange(r).map((x) => `${caseLabel(x.bottles, productById.get(x.productId))} ${productName(productById.get(x.productId))}`).join(", ")}</span>}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Expenses</h3>
                    <p className="text-xs text-slate-500">Fuel, meals, tolls paid on the road. Cash expenses come out of the cash to hand in.</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setExpenseOpen(true)}>+ Add expense</Button>
                </div>
                {tripExpenses.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">No expenses on this trip.</p>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 text-sm">
                    {tripExpenses.map((e) => (
                      <div key={e.id} className="grid grid-cols-[1.2fr_2fr_1fr] items-center gap-3 px-4 py-2.5">
                        <p className="font-medium text-slate-900">{e.category}</p>
                        <p className="truncate text-slate-600">{e.description} · {e.paidTo}</p>
                        <p className="text-right tabular-nums">{formatCurrency(e.amount)} <span className="text-[11px] text-slate-400">{e.paymentMethod}</span></p>
                        <div className="col-span-3 -mt-1 text-right"><CancelEntry what="expense" onConfirm={() => cancelEntry("expense", e.id)} /></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                Count the cash the crew handed in, note by note. They should hand in <b className="text-slate-900">{formatCurrency(expectedCash)}</b>
                {allCounted ? "." : ", but the stock count is not finished, so this will change."}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {[...NOTES, "coins"].map((n) => {
                  const isCoins = n === "coins";
                  const v = isCoins ? coins : notes[n] ?? "";
                  const amt = isCoins ? num(coins) : Math.round(num(v)) * Number(n);
                  return (
                    <div key={n} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2">
                      <span className="w-16 shrink-0 rounded-md bg-slate-100 py-1 text-center text-sm font-bold tabular-nums text-slate-700">{isCoins ? "Coins" : n}</span>
                      <span className="text-xs text-slate-400">{isCoins ? "amount" : "×"}</span>
                      <NumInput className="w-full text-base" value={v} onChange={(x) => (isCoins ? setCoins(x) : setNotes((s) => ({ ...s, [n]: x })))} />
                      <span className="w-28 shrink-0 text-right text-sm tabular-nums text-slate-600">{amt ? formatCurrency(amt) : "—"}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
                <span className="text-sm font-semibold">Total counted</span>
                <span className="text-xl font-extrabold tabular-nums">{formatCurrency(counted)}</span>
              </div>
              {!anyCount && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800">
                  <input type="checkbox" className="mt-0.5" checked={skipCount} onChange={(e) => setSkipCount(e.target.checked)} />
                  Skip the note count and accept the expected cash ({formatCurrency(expectedCash)}). Not recommended.
                </label>
              )}
              {outOfTolerance && anyCount && (
                <div className={`space-y-3 rounded-xl border p-4 ${isShort ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                  <p className={`text-sm font-semibold ${isShort ? "text-rose-700" : "text-amber-700"}`}>
                    Cash is {isShort ? "short" : "over"} by {formatCurrency(Math.abs(variance))}. Explain the difference.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Select value={varianceReason} onChange={(e) => setVarianceReason(e.target.value)}>
                      <option value="">Reason…</option>
                      {VARIANCE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </Select>
                    <Input value={varianceNote} onChange={(e) => setVarianceNote(e.target.value)} placeholder="Note (optional)" />
                  </div>
                  {isShort && (
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="text-slate-700">Shortage charged to</span>
                      <MethodToggle value={chargedTo} options={["Driver", "Company"]} onChange={(v) => setChargedTo(v as "Driver" | "Company")} />
                    </div>
                  )}
                  {isShort && !canApproveShortage && (
                    <p className="text-xs font-medium text-rose-700">A supervisor with “Approve Cash Shortages” permission must end this day. Recount the cash or ask your supervisor.</p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <Button variant="outline" onClick={step === 0 ? onClose : () => setStep(step - 1)}>{step === 0 ? "Cancel" : "← Back"}</Button>
            {step < LAST ? (
              <Button onClick={() => setStep(step + 1)}>Next: {steps[step + 1].label} →</Button>
            ) : (
              <Button variant="emerald" onClick={submit} disabled={busy}>{busy ? "Saving…" : "End Day"}</Button>
            )}
          </div>
        </div>

        {/* ── Right: live summary ── */}
        <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Sold" value={splitLabel(totalSold)} tone="good" />
            <Stat label="Sale value" value={formatCurrency(salesValue)} />
            <Stat label="Expenses" value={formatCurrency(expenses)} />
            <Stat label="Net profit" value={formatCurrency(netProfit)} tone={netProfit < 0 ? "bad" : "good"} />
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">Cash balance</div>
            <div className="divide-y divide-slate-100">
              <BalanceRow label="Sale value" value={salesValue} />
              <BalanceRow label="Collected (cash)" value={collectedCash} sign="+" />
              <BalanceRow label="Credit given" value={creditGiven} sign="−" />
              <BalanceRow label="Discounts" value={discountTotal} sign="−" />
              {saleTax > 0 && <BalanceRow label={`Tax (${taxPct}%)`} value={saleTax} sign="+" />}
              <BalanceRow label="Cheques (sales)" value={saleCheques} sign="−" />
              {trip.openingCash > 0 && <BalanceRow label="Opening float" value={trip.openingCash} sign="+" />}
              {vanCashSales > 0.009 && <BalanceRow label="Van bills paid in cash" value={vanCashSales} sign="+" />}
              <BalanceRow label="Expenses (cash)" value={cashExpenses} sign="−" />
              <BalanceRow label="Returns" value={cashRefunds} sign="−" />
              {exchangeCash > 0 && <BalanceRow label="Price difference (exchanges)" value={exchangeCash} sign="+" />}
              <BalanceRow label="Cash expected" value={expectedCash} strong />
              {anyCount && <BalanceRow label="Cash counted" value={counted} />}
            </div>
          </div>
          {varianceTone !== "none" && (
            <div className={`rounded-xl px-4 py-3 ${varianceTone === "short" ? "bg-rose-50 text-rose-700" : varianceTone === "over" ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
              <p className="text-xs font-semibold">{varianceTone === "short" ? "Cash short" : varianceTone === "over" ? "Cash over" : "Cash is balanced"}</p>
              <p className="text-2xl font-extrabold tabular-nums">{formatCurrency(Math.abs(variance))}</p>
            </div>
          )}
          {collectedCheques > 0 && <p className="text-[11px] text-slate-500">Cheques for old dues: {formatCurrency(collectedCheques)} (not cash).</p>}
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-semibold text-slate-600">Before you end the day</p>
            {[
              { at: COUNT_STEP, done: allCounted, text: allCounted ? "Stock counted" : `Count the stock (${uncounted.length} left)` },
              { at: LAST, done: cashDone, text: !cashDone ? "Count the cash" : anyCount ? "Cash counted" : skipCount ? "Cash count skipped" : "No cash to hand in" },
            ].map((x) => (
              <button key={x.at} type="button" onClick={() => setStep(x.at)} className="mt-2 flex w-full cursor-pointer items-center gap-2 text-left text-sm hover:underline">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${x.done ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>{x.done ? "✓" : "!"}</span>
                <span className={x.done ? "text-slate-600" : "font-semibold text-slate-900"}>{x.text}</span>
              </button>
            ))}
          </div>
        </aside>
      </div>
      <VanReturnModal
        trip={returnOpen ? trip : null}
        customerId=""
        onClose={() => setReturnOpen(false)}
        onDone={(m) => {
          setReturnOpen(false);
          setNotice(m);
        }}
      />
      <TripExpenseModal trip={expenseOpen ? trip : null} onClose={() => setExpenseOpen(false)} />
    </Modal>
  );
}

function StepPanel({ title, help, empty, emptyText, onAdd, addLabel, total, children }: { title: string; help: string; empty: boolean; emptyText: string; onAdd: () => void; addLabel: string; total: number; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{help}</p>
        </div>
        {total > 0 && <span className="text-lg font-extrabold tabular-nums text-slate-900">{formatCurrency(total)}</span>}
      </div>
      {empty ? (
        <button type="button" onClick={onAdd} className="w-full cursor-pointer rounded-xl border-2 border-dashed border-slate-200 px-4 py-8 text-center hover:border-[var(--primary)] hover:bg-slate-50">
          <p className="text-sm text-slate-400">{emptyText}</p>
          <p className="mt-1 text-sm font-semibold text-[var(--primary)]">+ {addLabel}</p>
        </button>
      ) : (
        <>
          {children}
          <Button variant="outline" size="sm" onClick={onAdd}>+ {addLabel}</Button>
        </>
      )}
    </div>
  );
}

function EntryCard({ index, onRemove, children }: { index: number; onRemove: () => void; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-slate-200 p-3">
      <span className="mt-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-500">{index + 1}</span>
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
      <div className="mt-1.5"><RemoveBtn onClick={onRemove} /></div>
    </div>
  );
}

function MethodToggle({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex h-9 overflow-hidden rounded-lg border border-slate-200">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={`cursor-pointer px-3 text-sm font-medium ${value === o ? "bg-[var(--primary)] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

// ─── Fuel / trip expense ────────────────────────────────────────────────────

export function TripExpenseModal({ trip, onClose }: { trip: RouteTrip | null; onClose: () => void }) {
  if (!trip) return null;
  return <TripExpenseForm key={trip.id} trip={trip} onClose={onClose} />;
}

function TripExpenseForm({ trip, onClose }: { trip: RouteTrip; onClose: () => void }) {
  const { addTripExpense } = useErp();
  const [category, setCategory] = React.useState("Fuel");
  const [amount, setAmount] = React.useState("");
  const [note, setNote] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState("Cash");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await addTripExpense(trip.id, {
      category,
      amount: Number(amount),
      description: note || category,
      paidTo: note || category,
      paymentMethod,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="md" title={`Expenses · ${trip.vehicleRegistration}`}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox message={error} />
        <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
          <div className="mb-1 flex justify-between font-semibold text-slate-800">
            <span>Recorded on this trip</span>
            <span className="tabular-nums">{formatCurrency(trip.summary.expenses)}</span>
          </div>
          {Object.entries(trip.summary.expenseBreakdown ?? {}).length === 0 ? (
            <p className="text-slate-400">No expenses yet.</p>
          ) : (
            Object.entries(trip.summary.expenseBreakdown ?? {}).map(([k, v]) => (
              <div key={k} className="flex justify-between text-slate-600"><span>{k}</span><span className="tabular-nums">{formatCurrency(v)}</span></div>
            ))
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Type</Label>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {["Fuel", "Vehicle Maintenance", "Driver & Rep Allowance", "Tolls & Parking", "General Operating"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Amount (LKR) *</Label>
            <Input type="number" required min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label>Paid by</Label>
            <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              {["Cash", "Card", "Bank Transfer"].map((m) => <option key={m}>{m}</option>)}
            </Select>
          </div>
          <div>
            <Label>Note</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Diesel 40L" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Customer return on the road (rep) ──────────────────────────────────────

export function VanReturnModal({
  trip,
  customerId,
  onClose,
  onDone,
}: {
  trip: RouteTrip | null;
  customerId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  if (!trip) return null;
  return <VanReturnForm trip={trip} initialCustomerId={customerId} onClose={onClose} onDone={onDone} />;
}

function VanReturnForm({
  trip,
  initialCustomerId,
  onClose,
  onDone,
}: {
  trip: RouteTrip;
  initialCustomerId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { state, vanReturn } = useErp();
  // Only set when opened from a shop's van sale.
  const shop = state.customers.find((c) => c.id === initialCustomerId && c.code !== "CUS-WALKIN");
  const [type, setType] = React.useState<"Expired" | "Damaged" | "Other">("Expired");
  const [amount, setAmount] = React.useState("");
  const [note, setNote] = React.useState("");
  const [toAccount, setToAccount] = React.useState(false);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const recorded = state.returns.filter((r) => r.tripId === trip.id && !r.productId);
  const valueOf = (r: (typeof recorded)[number]) => r.creditAmount || (r.refundAmount ?? 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (value <= 0) return setError("Enter the return value.");
    setError("");
    setBusy(true);
    const res = await vanReturn(trip.id, {
      amount: value,
      settlement: toAccount ? "Credit Account" : "Cash Refund",
      type,
      customerId: shop?.id,
      note: note.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onDone(res.message);
  };

  return (
    <Modal open onClose={onClose} size="md" title={`Returns · ${shop?.name ?? trip.vehicleRegistration}`}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox message={error} />
        <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
          <div className="mb-1 flex justify-between font-semibold text-slate-800">
            <span>Recorded on this trip</span>
            <span className="tabular-nums">{formatCurrency(recorded.reduce((s, r) => s + valueOf(r), 0))}</span>
          </div>
          {recorded.length === 0 ? (
            <p className="text-slate-500">No returns yet.</p>
          ) : (
            recorded.map((r) => (
              <div key={r.id} className="flex justify-between gap-3 text-slate-600">
                <span className="truncate">{[returnType(r), r.reason].filter(Boolean).join(" · ")}</span>
                <span className="shrink-0 tabular-nums">{formatCurrency(valueOf(r))}</span>
              </div>
            ))
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Type</Label>
            <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              {["Expired", "Damaged", "Other"].map((t) => <option key={t}>{t}</option>)}
            </Select>
          </div>
          <div>
            <Label>Amount (LKR) *</Label>
            <Input type="number" inputMode="decimal" aria-label="Amount" required autoFocus min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          {shop && (
            <div>
              <Label>Take it off</Label>
              <Select aria-label="Take it off" value={toAccount ? "account" : "cash"} onChange={(e) => setToAccount(e.target.value === "account")}>
                <option value="cash">Today&apos;s cash</option>
                <option value="account">What the shop owes</option>
              </Select>
            </div>
          )}
          <div className={shop ? "" : "col-span-2"}>
            <Label>Note</Label>
            <Input aria-label="Note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 cs + 5 ea old stock" />
          </div>
        </div>
        <p className="text-xs text-slate-500">Enter the old price of what came back. Good products given in exchange are billed by the stock count.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
