"use client";

import * as React from "react";
import { Minus, Plus, RotateCcw, Search, Truck } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Product } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { formatCurrency } from "@/lib/utils";
import { vanAvailableBottles } from "@/lib/van-sales-helpers";
import { caseLabel, unitPriceFor, VanReturnModal } from "./trip-modals";

type Pay = "Cash" | "Credit";
interface Qty {
  cs: number;
  btl: number;
}

function Stepper({
  value,
  onChange,
  max,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  max: number;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={`Less ${label}`}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-white text-slate-700 disabled:opacity-40"
        disabled={value <= 0}
        onClick={() => onChange(Math.max(0, value - 1))}
      >
        <Minus className="h-4 w-4" />
      </button>
      <div className="w-10 text-center">
        <div className="text-base font-bold tabular-nums leading-none">{value}</div>
        <div className="text-[10px] text-slate-500">{label}</div>
      </div>
      <button
        type="button"
        aria-label={`More ${label}`}
        className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--primary)] text-white disabled:opacity-40"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function VanSalesView() {
  const { state, hasPermission, vanSale } = useErp();
  const userId = state.activeUserId;
  const canManage = hasPermission("trips:write");

  const myTrips = (state.routeTrips ?? []).filter(
    (t) =>
      ["Loaded", "On Route"].includes(t.status) &&
      (canManage || t.reps.length === 0 || t.reps.some((r) => r.userId === userId))
  );
  const [pickedTripId, setTripId] = React.useState("");
  const trip =
    myTrips.find((t) => t.id === pickedTripId) ??
    myTrips.find((t) => t.reps.some((r) => r.userId === userId)) ??
    myTrips[0];

  const [customerId, setCustomerId] = React.useState("");
  const [cart, setCart] = React.useState<Record<string, Qty>>({});
  const [pay, setPay] = React.useState<Pay>("Cash");
  const [search, setSearch] = React.useState("");
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [returnOpen, setReturnOpen] = React.useState(false);

  const productById = new Map(state.products.map((p) => [p.id, p]));
  const customers = state.customers.filter((c) => c.active && c.code !== "CUS-WALKIN");
  const customer = customers.find((c) => c.id === customerId);

  if (!trip) {
    return (
      <div className="space-y-6">
        <PageHeader title="My Van" description="Sell from your lorry." />
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Truck className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-700">Your lorry is not loaded yet</p>
            <p className="text-xs text-slate-500">Ask the admin to load stock onto your lorry.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Stock on the lorry per product
  const onLorry = new Map<string, number>();
  for (const r of trip.stock) {
    onLorry.set(r.productId, (onLorry.get(r.productId) ?? 0) + Math.max(0, vanAvailableBottles(r)));
  }
  const lorryProducts = Array.from(onLorry.entries())
    .map(([pid, bottles]) => ({ p: productById.get(pid), bottles }))
    .filter((x): x is { p: Product; bottles: number } => !!x.p)
    .filter(({ p }) => !search || p.name.toLowerCase().includes(search.toLowerCase()));

  const bpc = (p: Product) => Math.max(1, p.bottlesPerCase);
  const q = (pid: string): Qty => cart[pid] ?? { cs: 0, btl: 0 };
  const setQ = (pid: string, next: Qty) => setCart((c) => ({ ...c, [pid]: next }));

  const disc = Math.min(50, customer?.customDiscountPct ?? 0) / 100;
  const lineTotal = (p: Product, x: Qty) =>
    (unitPriceFor(p, "Case", customerId) * x.cs + unitPriceFor(p, "Bottle", customerId) * x.btl) * (1 - disc);
  const cartLines = Object.entries(cart).filter(([, x]) => x.cs + x.btl > 0);
  const total = cartLines.reduce((s, [pid, x]) => {
    const p = productById.get(pid);
    return p ? s + lineTotal(p, x) : s;
  }, 0);

  const submit = async () => {
    if (!customerId) return setMsg({ ok: false, text: "Select the shop first." });
    const items = cartLines.flatMap(([productId, x]) => [
      ...(x.cs > 0 ? [{ productId, unit: "Case", quantity: x.cs }] : []),
      ...(x.btl > 0 ? [{ productId, unit: "Bottle", quantity: x.btl }] : []),
    ]);
    if (!items.length) return setMsg({ ok: false, text: "Add products with the + buttons." });
    setBusy(true);
    const res = await vanSale(trip.id, { customerId, paymentMethod: pay, items });
    setBusy(false);
    setMsg({ ok: res.ok, text: res.message });
    if (res.ok) {
      setCart({});
      setCustomerId("");
    }
  };

  const todaysBills = state.orders.filter((o) => o.tripId === trip.id);

  return (
    <div className="space-y-4">
      <PageHeader
        title="My Van"
        description={`${trip.vehicleRegistration} · ${trip.driverName}`}
        actions={
          <div className="flex items-center gap-2">
            {myTrips.length > 1 && (
              <Select className="h-9 w-40" value={trip.id} onChange={(e) => setTripId(e.target.value)} aria-label="Lorry">
                {myTrips.map((t) => <option key={t.id} value={t.id}>{t.vehicleRegistration}</option>)}
              </Select>
            )}
            <Button variant="outline" onClick={() => setReturnOpen(true)}>
              <RotateCcw className="mr-1.5 h-4 w-4" /> Return
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-3 gap-2">
        {[
          ["Sold today", formatCurrency(trip.summary.netSales)],
          ["Bills", String(trip.summary.salesCount)],
          ["Cash in bag", formatCurrency(trip.summary.expectedCash)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl border border-[var(--border)] bg-white p-3 text-center">
            <div className="text-[11px] text-slate-500">{l}</div>
            <div className="text-base font-bold tabular-nums">{v}</div>
          </div>
        ))}
      </div>

      {msg && (
        <div className={`rounded-lg border px-3.5 py-2.5 text-sm font-medium ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          {msg.text}
        </div>
      )}

      <Card>
        <CardContent className="space-y-3 p-4">
          <div>
            <Label>1. Shop</Label>
            <Select value={customerId} onChange={(e) => { setCustomerId(e.target.value); setMsg(null); }} className="h-11 text-base">
              <option value="">Select shop…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.outstandingBalance > 0 ? ` (owes ${formatCurrency(c.outstandingBalance)})` : ""}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>2. Products</Label>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input className="pl-8" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
              {lorryProducts.map(({ p, bottles }) => {
                const x = q(p.id);
                const used = x.cs * bpc(p) + x.btl;
                const left = bottles - used;
                return (
                  <div key={p.id} className={`flex flex-wrap items-center gap-3 px-3 py-2.5 ${used > 0 ? "bg-emerald-50/50" : ""}`}>
                    <div className="min-w-[140px] flex-1">
                      <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatCurrency(unitPriceFor(p, "Case", customerId))}/case · {caseLabel(Math.max(0, left), p)} left
                      </div>
                    </div>
                    <Stepper label="cases" value={x.cs} max={Math.floor((bottles - x.btl) / bpc(p))} onChange={(v) => setQ(p.id, { ...x, cs: v })} />
                    {bpc(p) > 1 && (
                      <Stepper label="btl" value={x.btl} max={bottles - x.cs * bpc(p)} onChange={(v) => setQ(p.id, { ...x, btl: v })} />
                    )}
                  </div>
                );
              })}
              {lorryProducts.length === 0 && <p className="py-6 text-center text-xs text-slate-400">The lorry is empty.</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Today&apos;s Bills</h3>
          <div className="space-y-1.5 text-sm">
            {todaysBills.map((o) => (
              <div key={o.id} className="flex justify-between">
                <span className="truncate pr-2">{state.customers.find((c) => c.id === o.customerId)?.name} <span className="text-xs text-slate-400">· {o.paymentType}</span></span>
                <span className="tabular-nums font-medium">{formatCurrency(o.totalAmount)}</span>
              </div>
            ))}
            {todaysBills.length === 0 && <p className="text-xs text-slate-400">No sales yet.</p>}
          </div>
        </CardContent>
      </Card>

      {/* Checkout bar, pinned to the bottom of the screen */}
      <div className="sticky bottom-0 z-30 -mx-4 border-t border-[var(--border)] bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1">
            <div className="text-[11px] text-slate-500">3. Total {disc > 0 ? `(${Math.round(disc * 100)}% off)` : ""}</div>
            <div className="text-xl font-bold tabular-nums">{formatCurrency(total)}</div>
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5">
            {(["Cash", "Credit"] as Pay[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPay(m)}
                className={`rounded-md px-4 py-2 text-sm font-semibold ${pay === m ? "bg-[var(--primary)] text-white" : "text-slate-600"}`}
              >
                {m}
              </button>
            ))}
          </div>
          <Button size="lg" variant="emerald" onClick={submit} disabled={busy || total <= 0}>
            {busy ? "Saving…" : "Complete Sale"}
          </Button>
        </div>
      </div>

      {returnOpen && (
        <VanReturnModal
          trip={trip}
          customerId={customerId}
          onClose={() => setReturnOpen(false)}
          onDone={(text) => {
            setReturnOpen(false);
            setMsg({ ok: true, text });
          }}
        />
      )}
    </div>
  );
}
