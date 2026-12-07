"use client";

import * as React from "react";
import {
  ArrowUpDown,
  Boxes,
  Clock,
  Layers,
  Package,
  ShieldAlert,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Product } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { splitCasesAndBottles } from "@/lib/inventory-helpers";
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatNumber,
} from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";

interface InventoryDetailDrawerProps {
  product: Product | null;
  canWrite: boolean;
  onClose: () => void;
  onAdjust: (productId: string, batchId?: string) => void;
}

/**
 * Slide-over SKU inspector displaying stock breakdown, packaging/pricing rules,
 * FEFO batch allocations, and recent movements without crowding the inventory table.
 */
export function InventoryDetailDrawer({
  product,
  canWrite,
  onClose,
  onAdjust,
}: InventoryDetailDrawerProps) {
  const { state, getProductStock } = useErp();
  const todayStr = useLocalTodayIso();

  if (!product) return null;

  const stock = getProductStock(product.id);
  const perCase = Math.max(1, product.bottlesPerCase);
  const onHandSplit = splitCasesAndBottles(stock.onHandBottles, perCase);
  const availSplit = splitCasesAndBottles(stock.availableBottles, perCase);
  const alertStatus =
    availSplit.fullCases <= 0 && stock.availableBottles <= 0
      ? "Out of Stock"
      : availSplit.fullCases <= product.lowStockThresholdCases
        ? "Low Stock"
        : "Healthy";

  const productBatches = state.batches
    .filter((b) => b.productId === product.id)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  const productMovements = state.movements
    .filter((m) => m.productId === product.id)
    .slice(0, 12);

  return (
    <Modal
      open={Boolean(product)}
      onClose={onClose}
      variant="drawer"
      title={product.name}
      description={`${product.brand} · ${product.variant} · ${product.category}`}
    >
      <div className="space-y-5">
        {/* Top Identification & Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
              style={{ backgroundColor: product.brandColor }}
            >
              {product.brand.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-slate-900">
                {product.sku}
              </p>
              <p className="text-[11px] text-slate-500">
                {product.brand} · {product.category}
              </p>
            </div>
            <StatusBadge status={alertStatus} />
          </div>

          {canWrite && (
            <Button
              size="sm"
              onClick={() => {
                onClose();
                onAdjust(product.id, "");
              }}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Adjust Stock
            </Button>
          )}
        </div>

        {/* 4-Card Stock Breakdown */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              On Hand
            </p>
            <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
              {formatNumber(onHandSplit.fullCases)} cs
              {onHandSplit.looseBottles > 0
                ? ` + ${onHandSplit.looseBottles} ea`
                : ""}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {formatNumber(stock.onHandBottles)} total ea
            </p>
          </div>

          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700/80">
              Reserved
            </p>
            <p className="mt-1 text-sm font-bold text-amber-700 tabular-nums">
              {formatNumber(stock.reservedBottles)} ea
            </p>
            <p className="text-[11px] text-amber-700/75 tabular-nums">
              {formatNumber(Math.floor(stock.reservedBottles / perCase))} full cs
            </p>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              alertStatus === "Out of Stock" || alertStatus === "Low Stock"
                ? "border-rose-200 bg-rose-50/40"
                : "border-emerald-200 bg-emerald-50/40"
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Available
            </p>
            <p
              className={`mt-1 text-sm font-bold tabular-nums ${
                alertStatus === "Healthy"
                  ? "text-emerald-700"
                  : "text-rose-700"
              }`}
            >
              {formatNumber(availSplit.fullCases)} cs
              {availSplit.looseBottles > 0
                ? ` + ${availSplit.looseBottles} ea`
                : ""}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {formatNumber(stock.availableBottles)} sellable ea
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Valuation
            </p>
            <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
              {formatCurrency(stock.stockValue)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {stock.earliestExpiry
                ? `Next exp ${formatDate(stock.earliestExpiry)}`
                : "No active expiry"}
            </p>
          </div>
        </div>

        {(stock.damagedBottles > 0 || stock.quarantinedBottles > 0) && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-800">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Non-sellable units:{" "}
              <strong>{formatNumber(stock.quarantinedBottles)} ea</strong> in
              quarantine ·{" "}
              <strong>{formatNumber(stock.damagedBottles)} ea</strong> recorded
              damaged.
            </span>
          </div>
        )}

        {/* Packaging, Pricing & Reorder Rules */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <Package className="h-3.5 w-3.5 text-[#163b6b]" />
            Packaging, Pricing &amp; Reorder Policy
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-slate-400">Case Config</p>
              <p className="font-semibold text-slate-800 tabular-nums">
                1 case = {perCase} ea
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Reorder Point</p>
              <p className="font-semibold text-slate-800 tabular-nums">
                {formatNumber(product.lowStockThresholdCases)} cases
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Unit Cost</p>
              <p className="font-semibold text-slate-800 tabular-nums">
                {formatCurrency(product.purchasePricePerBottle)} / ea
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Wholesale / Case</p>
              <p className="font-semibold text-slate-900 tabular-nums">
                {formatCurrency(product.wholesalePricePerCase)} / cs
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {formatCurrency(product.sellingPricePerBottle)} / ea
              </p>
            </div>
          </div>
        </section>

        {/* Active FEFO Batches */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
              <Layers className="h-3.5 w-3.5 text-[#163b6b]" />
              FEFO Batches ({productBatches.length})
            </div>
            <span className="text-[11px] text-slate-400">
              Sorted earliest expiry first
            </span>
          </div>

          {productBatches.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">
              No batches recorded for this SKU yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {productBatches.map((b) => {
                const split = splitCasesAndBottles(b.onHandBottles, perCase);
                const d = daysUntil(b.expiryDate, todayStr);
                return (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {b.batchNumber}
                        </span>
                        <StatusBadge
                          status={
                            d <= 14
                              ? "Critical"
                              : d <= 30
                                ? "Expiring Soon"
                                : "Healthy"
                          }
                        />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {b.quarantined ? "Quarantined · " : ""}Exp {formatDate(b.expiryDate)}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right tabular-nums whitespace-nowrap">
                        <p className="font-semibold text-slate-900">
                          {formatNumber(split.fullCases)} cs
                          {split.looseBottles > 0
                            ? ` + ${split.looseBottles} ea`
                            : ""}
                          {" "}
                          <span className="font-normal text-slate-500">
                            ({formatNumber(b.onHandBottles)} ea)
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {formatNumber(b.reservedBottles)} reserved ·{" "}
                          {formatNumber(b.damagedBottles)} dmg
                        </p>
                      </div>
                      {canWrite && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            onClose();
                            onAdjust(product.id, b.id);
                          }}
                        >
                          <ArrowUpDown className="h-3 w-3" />
                          Adjust
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Movement Audit */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <Clock className="h-3.5 w-3.5 text-[#163b6b]" />
            Recent Stock Movements ({productMovements.length})
          </div>

          {productMovements.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-4 text-xs text-slate-400">
              <Boxes className="h-5 w-5 text-slate-300" />
              <span>No stock movements logged for this SKU.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {productMovements.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {m.type}
                      </span>
                      <span className="font-mono text-[11px] text-slate-600">
                        {m.reference}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {m.note} · {m.performedBy}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums whitespace-nowrap">
                    <p
                      className={
                        m.quantityBottles >= 0
                          ? "font-semibold text-emerald-700"
                          : "font-semibold text-rose-600"
                      }
                    >
                      {m.quantityBottles > 0
                        ? `+${formatNumber(m.quantityBottles)}`
                        : formatNumber(m.quantityBottles)}{" "}
                      ea
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">
                      {m.timestamp.replace("T", " ").slice(0, 16)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
