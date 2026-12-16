"use client";

import * as React from "react";
import {
  Archive,
  Edit2,
  Package,
  Plus,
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
import {
  RowActionMenu,
  type RowActionItem,
} from "@/components/ui/table-controls";
import { StockFilterBar } from "@/components/inventory/stock-filter-bar";
import { StockQuantityCell } from "@/components/inventory/stock-quantity-cell";
import { ProductFormModal } from "@/features/products/product-form-modal";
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
  // Read localStorage only after mount so server and client HTML match.
  const [customCategories, setCustomCategories] = React.useState<string[]>([]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setCustomCategories(loadCustomCategories()), []);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] = React.useState<Product | null>(null);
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
        <div className="flex items-center gap-2.5 max-w-[240px]">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
            style={{ backgroundColor: r.brandColor }}
          >
            {r.brand.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{r.name}</p>
            <p className="truncate text-[11px] text-slate-500">
              {r.brand} · {r.variant} · {r.category}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "sku",
      header: "SKU / Pack",
      sortValue: (r) => r.sku,
      cell: (r) => (
        <div className="max-w-[160px] font-mono text-[11px]">
          <p className="truncate font-semibold text-slate-800">{r.sku}</p>
          <p className="truncate text-slate-400">
            {r.bottlesPerCase} ea/cs
          </p>
        </div>
      ),
    },
    {
      key: "purchase",
      header: "Cost / Ea",
      align: "right",
      sortValue: (r) => r.purchasePricePerBottle,
      cell: (r) => (
        <span className="tabular-nums text-slate-600 whitespace-nowrap">
          {formatCurrency(r.purchasePricePerBottle)}
        </span>
      ),
    },
    {
      key: "selling",
      header: "Price",
      align: "right",
      sortValue: (r) => r.wholesalePricePerCase,
      cell: (r) => (
        <div className="tabular-nums text-right whitespace-nowrap">
          <p className="font-semibold text-slate-900">
            {formatCurrency(r.wholesalePricePerCase)} / cs
          </p>
          <p className="text-[11px] text-slate-500">
            {formatCurrency(r.sellingPricePerBottle)} / ea
          </p>
        </div>
      ),
    },
    {
      key: "availability",
      header:
        unitMode === "bottles"
          ? "Available (Ea)"
          : unitMode === "cases"
            ? "Available (Cases)"
            : "Available Stock",
      align: "right",
      className: "pr-6",
      sortValue: (r) => getProductStock(r.id).availableBottles,
      cell: (r) => {
        const stock = getProductStock(r.id);
        const availCases = Math.floor(stock.availableBottles / r.bottlesPerCase);
        const low = availCases <= r.lowStockThresholdCases;
        return (
          <div className="whitespace-nowrap">
            <StockQuantityCell
              totalBottles={stock.availableBottles}
              bottlesPerCase={r.bottlesPerCase}
              unitMode={unitMode}
              highlightTone={low ? "danger" : "emerald"}
            />
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      className: "pl-6",
      cell: (r) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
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
    ...(canWrite
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (r: Product) => {
              const menuItems: RowActionItem[] = [
                {
                  label: r.active ? "Archive Product" : "Reactivate Product",
                  icon: r.active ? (
                    <Archive className="h-3.5 w-3.5" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  ),
                  tone: r.active ? "amber" : "emerald",
                  onClick: async () => {
                    setBusyId(r.id);
                    try {
                      setFeedback(await archiveProduct(r.id, !r.active));
                    } finally {
                      setBusyId(null);
                    }
                  },
                },
                {
                  label: "Delete Product",
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  tone: "danger",
                  onClick: async () => {
                    setBusyId(r.id);
                    try {
                      setFeedback(await deleteProduct(r.id));
                    } finally {
                      setBusyId(null);
                    }
                  },
                },
              ];

              return (
                <RowActionMenu
                  disabled={busyId === r.id}
                  menuLabel="More product actions"
                  primaryAction={{
                    label: "Edit",
                    icon: <Edit2 className="h-3.5 w-3.5" />,
                    variant: "outline",
                    onClick: () => openEdit(r),
                  }}
                  items={menuItems}
                />
              );
            },
          },
        ]
      : []),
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
              className={`inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                active
                  ? "border-[#163b6b] bg-blue-50 text-[#163b6b] font-semibold"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: b.brandColor }}
              />
              <span className="truncate max-w-[140px]">{b.brand}</span>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.availableBottles)} ea`
                  : unitMode === "cases"
                    ? `${formatNumber(b.fullCasesAvailable)} cs`
                    : `${formatNumber(b.fullCasesAvailable)} cs / ${formatNumber(b.availableBottles)} ea`}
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
            searchPlaceholder="Search SKU, brand, category, or name..."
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
    </div>
  );
}
