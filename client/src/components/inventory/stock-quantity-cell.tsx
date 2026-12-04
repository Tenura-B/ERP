"use client";

import { splitCasesAndBottles, type StockUnitMode } from "@/lib/inventory-helpers";
import { cn, formatNumber } from "@/lib/utils";

interface StockQuantityCellProps {
  totalBottles: number;
  bottlesPerCase: number;
  unitMode: StockUnitMode;
  highlightTone?: "default" | "emerald" | "amber" | "danger";
}

export function StockQuantityCell({
  totalBottles,
  bottlesPerCase,
  unitMode,
  highlightTone = "default",
}: StockQuantityCellProps) {
  const { fullCases, looseBottles } = splitCasesAndBottles(
    totalBottles,
    bottlesPerCase
  );

  const primaryTone =
    highlightTone === "danger"
      ? "text-rose-600"
      : highlightTone === "emerald"
        ? "text-emerald-700"
        : highlightTone === "amber"
          ? "text-amber-700"
          : "text-slate-900";

  if (unitMode === "cases") {
    return (
      <div className="text-right tabular-nums whitespace-nowrap">
        <p className={cn("font-semibold", primaryTone)}>
          {formatNumber(fullCases)} cs
          {looseBottles > 0 ? ` + ${looseBottles} ea` : ""}
        </p>
        <p className="text-[11px] text-slate-400">
          {bottlesPerCase} ea/case
        </p>
      </div>
    );
  }

  if (unitMode === "bottles") {
    return (
      <div className="text-right tabular-nums whitespace-nowrap">
        <p className={cn("font-semibold", primaryTone)}>
          {formatNumber(totalBottles)} ea
        </p>
        <p className="text-[11px] text-slate-400">
          {formatNumber(fullCases)} full cs
        </p>
      </div>
    );
  }

  return (
    <div className="text-right tabular-nums whitespace-nowrap">
      <p className={cn("font-semibold", primaryTone)}>
        {formatNumber(fullCases)} cs
        {looseBottles > 0 ? ` + ${looseBottles} ea` : ""}
      </p>
      <p className="text-[11px] text-slate-400">
        {formatNumber(totalBottles)} bottles
      </p>
    </div>
  );
}
