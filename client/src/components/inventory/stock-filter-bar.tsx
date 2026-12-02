"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { Input, Select } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import type { StockUnitMode } from "@/lib/inventory-helpers";

interface UnitModeToggleProps {
  value: StockUnitMode;
  onChange: (mode: StockUnitMode) => void;
  size?: "sm" | "xs";
}

const UNIT_OPTIONS: { id: StockUnitMode; label: string }[] = [
  { id: "both", label: "Both" },
  { id: "cases", label: "Cases" },
  { id: "bottles", label: "Bottles" },
];

export function UnitModeToggle({
  value,
  onChange,
  size = "sm",
}: UnitModeToggleProps) {
  return (
    <div
      className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0"
      role="group"
      aria-label="Stock unit view"
    >
      {UNIT_OPTIONS.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={cn(
              "rounded-md font-medium transition-colors cursor-pointer",
              size === "xs" ? "px-2 py-1 text-[11px]" : "px-2.5 py-1 text-xs",
              active
                ? "bg-[#163b6b] text-white shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface StockFilterBarProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  brands: string[];
  brand: string;
  onBrandChange: (val: string) => void;
  categories?: string[];
  category?: string;
  onCategoryChange?: (val: string) => void;
  stockStatus?: "all" | "low" | "healthy";
  onStockStatusChange?: (val: "all" | "low" | "healthy") => void;
  unitMode: StockUnitMode;
  onUnitModeChange: (mode: StockUnitMode) => void;
}

export function StockFilterBar({
  search,
  onSearchChange,
  searchPlaceholder = "Search product, SKU, or brand...",
  brands,
  brand,
  onBrandChange,
  categories,
  category,
  onCategoryChange,
  stockStatus,
  onStockStatusChange,
  unitMode,
  onUnitModeChange,
}: StockFilterBarProps) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2.5">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="pl-9"
          />
        </div>

        <Select
          aria-label="Filter by brand"
          value={brand}
          onChange={(e) => onBrandChange(e.target.value)}
          className="w-full sm:w-44"
        >
          <option value="All">All Brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </Select>

        {categories && onCategoryChange && (
          <Select
            aria-label="Filter by category"
            value={category ?? "All"}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full sm:w-52"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}

        {stockStatus && onStockStatusChange && (
          <Select
            aria-label="Filter by stock status"
            value={stockStatus}
            onChange={(e) =>
              onStockStatusChange(e.target.value as "all" | "low" | "healthy")
            }
            className="w-full sm:w-40"
          >
            <option value="all">All Stock Levels</option>
            <option value="low">Low / Out of Stock</option>
            <option value="healthy">Healthy Stock</option>
          </Select>
        )}
      </div>

      <div className="flex items-center gap-2 self-start xl:self-auto">
        <span className="text-[11px] font-medium text-slate-500">View in:</span>
        <UnitModeToggle value={unitMode} onChange={onUnitModeChange} />
      </div>
    </div>
  );
}
