"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Product, RouteTrip, Vehicle } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { formatCurrency, formatNumber, localTodayIso } from "@/lib/utils";
import { vanAvailableBottles } from "@/lib/van-sales-helpers";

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

/** "3 cs + 4 btl" style label. */
export function caseLabel(bottles: number, p?: Product) {
  const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
  const cs = Math.floor(bottles / bpc);
  const ea = bottles % bpc;
  if (bpc === 1) return `${formatNumber(bottles)} btl`;
  return ea ? `${cs} cs + ${ea} btl` : `${cs} cs`;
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
  /** Open trip for this lorry (top-up), or null for a fresh load. */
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
  const [newRepOpen, setNewRepOpen] = React.useState(false);
  const [newRepName, setNewRepName] = React.useState("");
  const [repBusy, setRepBusy] = React.useState(false);
  const [driverId, setDriverId] = React.useState(vehicle.driverId || "");
  const [repIds, setRepIds] = React.useState<string[]>([]);
  const [qty, setQty] = React.useState<Record<string, string>>({});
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
        `${p.name} ${p.sku} ${p.brand}`.toLowerCase().includes(search.toLowerCase()))
  );
  const productById = new Map(state.products.map((p) => [p.id, p]));

  const casesOnBoard = (trip?.stock ?? []).reduce((s, r) => {
    const p = productById.get(r.productId);
    return s + Math.max(0, vanAvailableBottles(r)) / Math.max(1, p?.bottlesPerCase ?? 1);
  }, 0);
  const casesNew = Object.values(qty).reduce((s, v) => s + (Number(v) || 0), 0);
  const totalCases = casesOnBoard + casesNew;
  const over = totalCases > vehicle.capacityCases;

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
    const items = Object.entries(qty)
      .filter(([, v]) => Number(v) > 0)
      .map(([productId, v]) => ({ productId, unit: "Case", quantity: Number(v) }));
    if (!items.length) return setError("Enter how many cases to load.");
    for (const it of items) {
      const p = productById.get(it.productId);
      const avail = Math.floor(getProductStock(it.productId).availableBottles / Math.max(1, p?.bottlesPerCase ?? 1));
      if (it.quantity > avail) return setError(`Only ${avail} cases of ${p?.name} in the warehouse.`);
    }
    if (!trip && !driverId) return setError("Select the driver.");
    setBusy(true);
    const res = trip
      ? await loadTrip(trip.id, items)
      : await createTrip({ tripDate: localTodayIso(), vehicleId: vehicle.id, driverId, repIds, items });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={trip ? `Add More Stock · ${vehicle.registrationNumber}` : `Load Stock · ${vehicle.registrationNumber}`}
      description="Enter cases for each product. They are deducted from the warehouse right away."
    >
      <div className="space-y-4">
        <ErrorBox message={error} />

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
            {formatNumber(Math.round(totalCases))} / {vehicle.capacityCases} cases
          </div>
        </div>

        <div className="max-h-[50vh] divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
          {products.map((p) => {
            const avail = Math.floor(getProductStock(p.id).availableBottles / Math.max(1, p.bottlesPerCase));
            const want = Number(qty[p.id]) || 0;
            return (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{p.name}</div>
                  <div className={`text-[11px] ${want > avail ? "text-rose-600" : "text-slate-500"}`}>
                    {avail} cases in warehouse
                  </div>
                </div>
                <NumInput className="w-24" value={qty[p.id] ?? ""} onChange={(v) => setQty((q) => ({ ...q, [p.id]: v }))} />
                <span className="w-8 text-xs text-slate-500">cs</span>
              </div>
            );
          })}
          {products.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No products found.</p>}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || over || casesNew <= 0}>
            {busy ? "Loading…" : `Load ${formatNumber(casesNew)} Cases`}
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
  const { state } = useErp();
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
  const cs = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r) / r.bpc, 0);
  const sm = trip.summary;
  return (
    <Modal open onClose={onClose} size="xl" title={`Day Summary · ${trip.vehicleRegistration}`} description={`${trip.tripNumber} · ${trip.tripDate}`}>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Loaded" value={`${cs((r) => r.loaded).toFixed(1)} cs`} />
          <Stat label="Sold" value={`${cs((r) => r.sold).toFixed(1)} cs`} tone="good" />
          <Stat label="Left on lorry" value={`${cs((r) => r.left).toFixed(1)} cs`} />
          <Stat label="Sales" value={formatCurrency(sm.netSales)} />
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-3 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <span>Product</span><span className="text-right">Loaded</span><span className="text-right">Sold</span><span className="text-right">Left</span>
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            {rows.length === 0 && <p className="px-4 py-6 text-center text-xs text-slate-400">No stock on this trip.</p>}
            {rows.map((r) => (
              <div key={r.productId} className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-3 px-4 py-2.5 tabular-nums">
                <span className="truncate font-medium text-slate-900">{r.p?.name ?? "Product"}</span>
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
        <div className="flex justify-end border-t border-slate-100 pt-4">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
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

function EndDayForm({ trip, onClose, onSettled }: { trip: RouteTrip; onClose: () => void; onSettled?: (id: string) => void }) {
  const { state, settleTrip } = useErp();
  const productById = new Map(state.products.map((p) => [p.id, p]));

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

  const [count, setCount] = React.useState<Record<string, { cs: string; btl: string }>>({});
  const [carryOver, setCarryOver] = React.useState(true);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const num = (v: string) => Number(v) || 0;
  const lines = groups.map((g) => {
    const p = productById.get(g.productId);
    const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
    const c = count[g.productId] ?? { cs: "", btl: "" };
    const left = Math.min(g.onLorry, num(c.cs) * bpc + num(c.btl));
    const sold = g.onLorry - left;
    const value = p ? Math.floor(sold / bpc) * unitPriceFor(p, "Case") + (sold % bpc) * unitPriceFor(p, "Bottle") : 0;
    const cogs = g.onLorry > 0 ? (sold * g.cost) / g.onLorry : 0;
    return { g, p, bpc, c, left, sold, value, cogs };
  });
  const totalLoadedCs = lines.reduce((s, l) => s + l.g.onLorry / l.bpc, 0);
  const totalLeftCs = lines.reduce((s, l) => s + l.left / l.bpc, 0);
  const totalSoldCs = lines.reduce((s, l) => s + l.sold / l.bpc, 0);
  const salesValue = lines.reduce((s, l) => s + l.value, 0);
  const grossProfit = salesValue - lines.reduce((s, l) => s + l.cogs, 0);
  const expenses = trip.summary.expenses;
  const netProfit = grossProfit - expenses;

  const setCnt = (pid: string, key: "cs" | "btl", v: string) =>
    setCount((c) => ({ ...c, [pid]: { ...(c[pid] ?? { cs: "", btl: "" }), [key]: v } }));

  const submit = async () => {
    setBusy(true);
    const res = await settleTrip(trip.id, {
      products: lines.map((l) => ({ productId: l.g.productId, returnedBottles: l.left, damagedBottles: 0 })),
      collections: [],
      carryOver,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onSettled?.(trip.id);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`End Day & Restock · ${trip.vehicleRegistration}`}
      description="Enter how many cases are left on the lorry. Everything else was sold, and the net profit is worked out from that."
    >
      <div className="space-y-5">
        <ErrorBox message={error} />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Loaded" value={`${totalLoadedCs.toFixed(1)} cs`} />
          <Stat label="Left" value={`${totalLeftCs.toFixed(1)} cs`} />
          <Stat label="Sold" value={`${totalSoldCs.toFixed(1)} cs`} tone="good" />
          <Stat label="Sales" value={formatCurrency(salesValue)} />
        </div>

        {lines.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-400">Nothing was loaded on this lorry.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="hidden grid-cols-[1.8fr_.8fr_1.4fr_.8fr_.9fr] gap-3 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:grid">
              <span>Product</span>
              <span className="text-right">Loaded</span>
              <span>Left on lorry</span>
              <span className="text-right">Sold</span>
              <span className="text-right">Sales</span>
            </div>
            <div className="divide-y divide-slate-100">
              {lines.map(({ g, p, c, sold, value }) => (
                <div key={g.productId} className="grid grid-cols-2 items-center gap-3 px-4 py-3 md:grid-cols-[1.8fr_.8fr_1.4fr_.8fr_.9fr]">
                  <p className="col-span-2 truncate font-semibold text-slate-900 md:col-span-1">{p?.name ?? "Product"}</p>
                  <p className="text-sm font-bold tabular-nums text-slate-900 md:text-right">
                    <span className="mr-1 text-[10px] font-medium uppercase text-slate-400 md:hidden">Loaded</span>
                    {caseLabel(g.onLorry, p)}
                  </p>
                  <div className="col-span-2 grid grid-cols-2 gap-2 md:col-span-1">
                    <NumInput className="w-full" value={c.cs} onChange={(v) => setCnt(g.productId, "cs", v)} />
                    <NumInput className="w-full" value={c.btl} onChange={(v) => setCnt(g.productId, "btl", v)} />
                    <p className="-mt-1 text-[10px] text-slate-400">cases</p>
                    <p className="-mt-1 text-[10px] text-slate-400">bottles</p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-emerald-700 md:text-right">
                    <span className="mr-1 text-[10px] font-medium uppercase text-slate-400 md:hidden">Sold</span>
                    {caseLabel(sold, p)}
                  </p>
                  <p className="text-right text-sm tabular-nums text-slate-700">{sold > 0 ? formatCurrency(value) : "—"}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <Stat label="Gross profit" value={formatCurrency(grossProfit)} tone={grossProfit < 0 ? "bad" : "good"} />
          <Stat label="Expenses" value={formatCurrency(expenses)} />
          <Stat label="Net profit" value={formatCurrency(netProfit)} tone={netProfit < 0 ? "bad" : "good"} />
        </div>

        <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={carryOver} onChange={(e) => setCarryOver(e.target.checked)} />
          Keep the leftover stock on the lorry for tomorrow (untick to unload it back to the warehouse)
        </label>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="emerald" onClick={submit} disabled={busy}>
            {busy ? "Saving…" : `End Day · Net profit ${formatCurrency(netProfit)}`}
          </Button>
        </div>
      </div>
    </Modal>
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
  const [customerId, setCustomerId] = React.useState(initialCustomerId);
  const [productId, setProductId] = React.useState("");
  const [qty, setQty] = React.useState("");
  const [condition, setCondition] = React.useState<"Good" | "Damaged" | "Expired">("Good");
  const [settlement, setSettlement] = React.useState<"Credit Account" | "Cash Refund" | "Free Replacement">("Credit Account");
  const [originalPrice, setOriginalPrice] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !productId || !(Number(qty) > 0)) return setError("Select shop, product and bottles.");
    setBusy(true);
    const res = await vanReturn(trip.id, {
      customerId,
      productId,
      unit: "Bottle",
      quantity: Number(qty),
      condition,
      settlement,
      originalUnitPrice: settlement === "Free Replacement" && originalPrice !== "" ? Number(originalPrice) : undefined,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onDone(res.message);
  };

  return (
    <Modal open onClose={onClose} size="md" title="Take a Return" description="Returned bottles go onto the lorry and are restocked at End Day.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox message={error} />
        <div>
          <Label>Shop *</Label>
          <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">Select shop</option>
            {state.customers.filter((c) => c.active && c.code !== "CUS-WALKIN").map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label>Product *</Label>
            <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">Select product</option>
              {state.products.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>Bottles *</Label>
            <Input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div>
            <Label>Condition</Label>
            <Select value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
              <option>Good</option>
              <option>Damaged</option>
              <option>Expired</option>
            </Select>
          </div>
          <div className="col-span-2">
            <Label>Give back as</Label>
            <Select value={settlement} onChange={(e) => setSettlement(e.target.value as typeof settlement)}>
              <option value="Credit Account">Credit to shop account</option>
              <option value="Cash Refund">Cash refund</option>
              <option value="Free Replacement">Free replacement (new stock, no charge)</option>
            </Select>
          </div>
          {settlement === "Free Replacement" && (
            <div className="col-span-2">
              <Label>Price per bottle the shop originally paid (LKR)</Label>
              <Input type="number" min={0} step="0.01" value={originalPrice} onChange={(e) => setOriginalPrice(e.target.value)} placeholder="Leave blank if price has not changed" />
              <p className="mt-1 text-[11px] text-slate-500">If today&apos;s price is higher, the difference is added to the shop&apos;s account. Condition must be Damaged or Expired.</p>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Save Return</Button>
        </div>
      </form>
    </Modal>
  );
}
