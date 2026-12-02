"use client";

import * as React from "react";
import {
  Archive,
  Edit2,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Tag,
  Trash2,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Product } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { StockFilterBar } from "@/components/inventory/stock-filter-bar";
import { StockQuantityCell } from "@/components/inventory/stock-quantity-cell";
import { ProductFormModal } from "@/features/products/product-form-modal";
import { BarcodeLabelModal } from "@/features/products/barcode-label-modal";
import {
  getBrandStockSummaries,
  getDistinctBrands,
  getDistinctCategories,
  loadCustomCategories,
  saveCustomCategory,
  type StockUnitMode,
} from "@/lib/inventory-helpers";
import { formatCurrency, formatNumber } from "@/lib/utils";

export function ProductsView() {
  const {
    state,
    getProductStock,
    saveProduct,
    archiveProduct,
    deleteProduct,
    hasPermission,
  } = useErp();
  const canWrite = hasPermission("products:write");

  const [search, setSearch] = React.useState("");
  const [brand, setBrand] = React.useState<string>("All");
  const [category, setCategory] = React.useState<string>("All");
  const [stockStatus, setStockStatus] = React.useState<"all" | "low" | "healthy">("all");
  const [unitMode, setUnitMode] = React.useState<StockUnitMode>("both");
  const [customCategories, setCustomCategories] = React.useState<string[]>(() =>
    loadCustomCategories()
  );
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] = React.useState<Product | null>(null);
  const [labelProduct, setLabelProduct] = React.useState<Product | null>(null);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const brands = React.useMemo(
    () => getDistinctBrands(state.products),
    [state.products]
  );

  const categories = React.useMemo(
    () => getDistinctCategories(state.products, customCategories),
    [state.products, customCategories]
  );

  const brandSummaries = React.useMemo(
    () => getBrandStockSummaries(state.products, getProductStock),
    [state.products, getProductStock]
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (brand !== "All" && p.brand !== brand) return false;
      if (category !== "All" && p.category !== category) return false;
      if (stockStatus !== "all") {
        const stock = getProductStock(p.id);
        const availCases = Math.floor(stock.availableBottles / p.bottlesPerCase);
        const isLow = availCases <= p.lowStockThresholdCases;
        if (stockStatus === "low" && !isLow) return false;
        if (stockStatus === "healthy" && isLow) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [state.products, search, brand, category, stockStatus, getProductStock]);

  const handleAddCategory = React.useCallback((cat: string) => {
    setCustomCategories((prev) => saveCustomCategory(cat, prev));
  }, []);

  const openCreate = () => {
    setEditingProduct(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditingProduct(p);
    setModalOpen(true);
  };

  const columns: ColumnDef<Product>[] = [
    {
      key: "name",
      header: "Beverage Product",
      sortValue: (r) => r.name,
      cell: (r) => (
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
            style={{ backgroundColor: r.brandColor }}
          >
            {r.brand.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <p className="font-semibold text-slate-900">{r.name}</p>
            <p className="text-[11px] text-slate-500">
              {r.brand} · {r.variant} · {r.category}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "sku",
      header: "SKU / Barcode",
      sortValue: (r) => r.sku,
      cell: (r) => (
        <div className="font-mono text-[11px]">
          <p className="font-semibold text-slate-800">{r.sku}</p>
          <p className="text-slate-400">{r.barcode}</p>
        </div>
      ),
    },
    {
      key: "conversion",
      header: "Case Config",
      align: "center",
      cell: (r) => (
        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
          1 case = {r.bottlesPerCase} btl
        </span>
      ),
    },
    {
      key: "purchase",
      header: "Cost / Btl",
      align: "right",
      sortValue: (r) => r.purchasePricePerBottle,
      cell: (r) => (
        <span className="tabular-nums text-slate-600">
          {formatCurrency(r.purchasePricePerBottle)}
        </span>
      ),
    },
    {
      key: "selling",
      header: "Bottle / Case Price",
      align: "right",
      sortValue: (r) => r.wholesalePricePerCase,
      cell: (r) => (
        <div className="tabular-nums text-right">
          <p className="font-semibold text-slate-900">
            {formatCurrency(r.wholesalePricePerCase)} / cs
          </p>
          <p className="text-[11px] text-slate-500">
            {formatCurrency(r.sellingPricePerBottle)} / btl
          </p>
        </div>
      ),
    },
    {
      key: "availability",
      header:
        unitMode === "bottles"
          ? "Available (Bottles)"
          : unitMode === "cases"
            ? "Available (Cases)"
            : "Available (Cases / Bottles)",
      align: "right",
      sortValue: (r) => getProductStock(r.id).availableBottles,
      cell: (r) => {
        const stock = getProductStock(r.id);
        const availCases = Math.floor(stock.availableBottles / r.bottlesPerCase);
        const low = availCases <= r.lowStockThresholdCases;
        return (
          <StockQuantityCell
            totalBottles={stock.availableBottles}
            bottlesPerCase={r.bottlesPerCase}
            unitMode={unitMode}
            highlightTone={low ? "danger" : "emerald"}
          />
        );
      },
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div className="flex items-center gap-1.5">
          <StatusBadge status={r.active ? "Active" : "Inactive"} />
          {r.customerPrices && Object.keys(r.customerPrices).length > 0 && (
            <span
              title="Has customer-specific wholesale pricing"
              className="rounded bg-amber-50 p-1 text-amber-700"
            >
              <Tag className="h-3 w-3" />
            </span>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right" as const,
      cell: (r: Product) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Print barcode label"
            onClick={() => setLabelProduct(r)}
          >
            <Printer className="h-3.5 w-3.5 text-slate-600" />
            Labels
          </Button>
          {canWrite && (
            <>
              <Button variant="ghost" size="sm" onClick={() => openEdit(r)}>
                <Edit2 className="h-3.5 w-3.5" />
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busyId === r.id}
                title={r.active ? "Archive product" : "Reactivate product"}
                onClick={async () => {
                  setBusyId(r.id);
                  try {
                    setFeedback(await archiveProduct(r.id, !r.active));
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                {r.active ? (
                  <Archive className="h-3.5 w-3.5 text-amber-600" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5 text-emerald-600" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busyId === r.id}
                title="Delete unused product"
                onClick={async () => {
                  setBusyId(r.id);
                  try {
                    setFeedback(await deleteProduct(r.id));
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const totalBrands = new Set(state.products.map((p) => p.brand)).size;
  const activeCount = state.products.filter((p) => p.active).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product Management"
        description="Manage beverage SKUs, custom categories, bottle-to-case conversions, and wholesale/customer pricing."
        actions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Beverage Product
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Total Beverage SKUs"
          value={String(state.products.length)}
          sublabel={`${activeCount} active catalog items`}
          icon={Package}
          tone="navy"
        />
        <KpiCard
          title="Brands & Categories"
          value={`${totalBrands} Brands`}
          sublabel={`${categories.length} beverage categories`}
          icon={Tag}
          tone="emerald"
        />
        <KpiCard
          title="Customer Price Rules"
          value={String(
            state.products.filter(
              (p) => p.customerPrices && Object.keys(p.customerPrices).length > 0
            ).length
          )}
          sublabel="Products with custom account pricing"
          icon={Tag}
          tone="amber"
        />
      </div>

      {/* Brand Availability Quick Filter Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setBrand("All")}
          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            brand === "All"
              ? "border-[#163b6b] bg-[#163b6b] text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          All Brands ({state.products.length})
        </button>
        {brandSummaries.map((b) => {
          const active = brand === b.brand;
          return (
            <button
              key={b.brand}
              type="button"
              onClick={() => setBrand(active ? "All" : b.brand)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                active
                  ? "border-[#163b6b] bg-blue-50 text-[#163b6b] font-semibold"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: b.brandColor }}
              />
              <span>{b.brand}</span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.availableBottles)} btl`
                  : unitMode === "cases"
                    ? `${formatNumber(b.fullCasesAvailable)} cs`
                    : `${formatNumber(b.fullCasesAvailable)} cs / ${formatNumber(b.availableBottles)} btl`}
              </span>
            </button>
          );
        })}
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <StockFilterBar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search SKU, barcode, brand, category, name..."
            brands={brands}
            brand={brand}
            onBrandChange={setBrand}
            categories={categories}
            category={category}
            onCategoryChange={setCategory}
            stockStatus={stockStatus}
            onStockStatusChange={setStockStatus}
            unitMode={unitMode}
            onUnitModeChange={setUnitMode}
          />

          <DataTable
            data={filtered}
            columns={columns}
            keyExtractor={(r) => r.id}
          />
        </CardContent>
      </Card>

      <ProductFormModal
        open={modalOpen}
        initialProduct={editingProduct}
        categories={categories}
        existingBrands={brands}
        customers={state.customers}
        onAddCategory={handleAddCategory}
        onClose={() => setModalOpen(false)}
        onSave={saveProduct}
        onSaved={(msg) => setFeedback({ ok: true, message: msg })}
      />

      <BarcodeLabelModal
        open={Boolean(labelProduct)}
        product={labelProduct}
        onClose={() => setLabelProduct(null)}
      />
    </div>
  );
}
