"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  Clock,
  Layers,
  Plus,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type {
  InventoryBatch,
  Product,
  StockMovement,
} from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { StockFilterBar } from "@/components/inventory/stock-filter-bar";
import { StockQuantityCell } from "@/components/inventory/stock-quantity-cell";
import { StockAdjustmentModal } from "@/features/inventory/stock-adjustment-modal";
import {
  getBrandStockSummaries,
  getDistinctBrands,
  getDistinctCategories,
  loadCustomCategories,
  splitCasesAndBottles,
  type StockUnitMode,
} from "@/lib/inventory-helpers";
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatNumber,
} from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";

type InventoryTab = "stock" | "batches" | "movements";

export function InventoryView() {
  const { state, getProductStock, adjustStock, hasPermission } = useErp();
  const canWrite = hasPermission("inventory:write");
  const todayStr = useLocalTodayIso();

  const [tab, setTab] = React.useState<InventoryTab>("stock");
  const [search, setSearch] = React.useState("");
  const [brand, setBrand] = React.useState("All");
  const [category, setCategory] = React.useState("All");
  const categories = React.useMemo(
    () => getDistinctCategories(state.products, loadCustomCategories()),
    [state.products]
  );
  const [stockStatus, setStockStatus] = React.useState<"all" | "low" | "healthy">("all");
  const [unitMode, setUnitMode] = React.useState<StockUnitMode>("both");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [modalProductId, setModalProductId] = React.useState("");
  const [modalBatchId, setModalBatchId] = React.useState("");
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const openAdjustModal = (targetProductId = "", targetBatchId = "") => {
    setModalProductId(targetProductId);
    setModalBatchId(targetBatchId);
    setModalOpen(true);
  };

  const summary = React.useMemo(() => {
    let totalValue = 0;
    let totalBottles = 0;
    let lowCount = 0;

    for (const p of state.products) {
      const s = getProductStock(p.id);
      totalValue += s.stockValue;
      totalBottles += s.onHandBottles;
      if (
        p.active &&
        Math.floor(s.availableBottles / Math.max(1, p.bottlesPerCase)) <=
          p.lowStockThresholdCases
      ) {
        lowCount += 1;
      }
    }

    const expiringCount = todayStr
      ? state.batches.filter(
          (b) => b.onHandBottles > 0 && daysUntil(b.expiryDate, todayStr) <= 30
        ).length
      : 0;

    return { totalValue, totalBottles, lowCount, expiringCount };
  }, [state.products, state.batches, getProductStock, todayStr]);

  const brands = React.useMemo(
    () => getDistinctBrands(state.products),
    [state.products]
  );

  const brandSummaries = React.useMemo(
    () => getBrandStockSummaries(state.products, getProductStock),
    [state.products, getProductStock]
  );

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (brand !== "All" && p.brand !== brand) return false;
      if (category !== "All" && p.category !== category) return false;
      if (stockStatus !== "all") {
        const s = getProductStock(p.id);
        const availCases = Math.floor(s.availableBottles / p.bottlesPerCase);
        const isLow = availCases <= p.lowStockThresholdCases;
        if (stockStatus === "low" && !isLow) return false;
        if (stockStatus === "healthy" && isLow) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q)
      );
    });
  }, [state.products, search, brand, category, stockStatus, getProductStock]);

  const fefoBatches = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...state.batches]
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
      .filter((b) => {
        const prod = state.products.find((p) => p.id === b.productId);
        if (brand !== "All" && prod?.brand !== brand) return false;
        if (category !== "All" && prod?.category !== category) return false;
        if (!q) return true;
        return (
          b.batchNumber.toLowerCase().includes(q) ||
          (prod?.name.toLowerCase().includes(q) ?? false) ||
          (prod?.brand.toLowerCase().includes(q) ?? false)
        );
      });
  }, [state.batches, state.products, search, brand, category]);

  const filteredMovements = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.movements.filter((m) => {
      const prod = state.products.find((p) => p.id === m.productId);
      if (brand !== "All" && prod?.brand !== brand) return false;
      if (!q) return true;
      return (
        m.reference.toLowerCase().includes(q) ||
        m.note.toLowerCase().includes(q) ||
        (prod?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.movements, state.products, search, brand]);

  const stockColumns: ColumnDef<Product>[] = [
    {
      key: "product",
      header: "Product & Brand",
      sortValue: (p) => p.name,
      cell: (p) => (
        <div>
          <p className="font-semibold text-slate-900">{p.name}</p>
          <p className="text-[11px] text-slate-500">
            {p.brand} · <span className="font-mono">{p.sku}</span> ({p.bottlesPerCase} btl/cs)
          </p>
        </div>
      ),
    },
    {
      key: "onHand",
      header: "On Hand",
      align: "right",
      sortValue: (p) => getProductStock(p.id).onHandBottles,
      cell: (p) => (
        <StockQuantityCell
          totalBottles={getProductStock(p.id).onHandBottles}
          bottlesPerCase={p.bottlesPerCase}
          unitMode={unitMode}
        />
      ),
    },
    {
      key: "caseSplit",
      header: "Full Cases / Loose Btl",
      align: "right",
      cell: (p) => {
        const s = getProductStock(p.id);
        const split = splitCasesAndBottles(s.availableBottles, p.bottlesPerCase);
        return (
          <div className="tabular-nums text-right">
            <p className="font-medium text-slate-800">
              {formatNumber(split.fullCases)} full cs
            </p>
            <p className="text-[11px] text-slate-400">
              {split.looseBottles} loose btl
            </p>
          </div>
        );
      },
    },
    {
      key: "reserved",
      header: "Reserved (Orders)",
      align: "right",
      cell: (p) => (
        <StockQuantityCell
          totalBottles={getProductStock(p.id).reservedBottles}
          bottlesPerCase={p.bottlesPerCase}
          unitMode={unitMode}
          highlightTone="amber"
        />
      ),
    },
    {
      key: "available",
      header: "Available to Sell",
      align: "right",
      sortValue: (p) => getProductStock(p.id).availableBottles,
      cell: (p) => {
        const s = getProductStock(p.id);
        const availCases = Math.floor(s.availableBottles / p.bottlesPerCase);
        const low = availCases <= p.lowStockThresholdCases;
        return (
          <StockQuantityCell
            totalBottles={s.availableBottles}
            bottlesPerCase={p.bottlesPerCase}
            unitMode={unitMode}
            highlightTone={low ? "danger" : "emerald"}
          />
        );
      },
    },
    {
      key: "expiry",
      header: "Earliest FEFO Expiry",
      cell: (p) => {
        const s = getProductStock(p.id);
        if (!s.earliestExpiry) return "—";
        const d = daysUntil(s.earliestExpiry, todayStr);
        return (
          <span
            className={
              d <= 30
                ? "font-medium text-amber-700"
                : "text-slate-600"
            }
          >
            {formatDate(s.earliestExpiry)}
          </span>
        );
      },
    },
    {
      key: "value",
      header: "Valuation",
      align: "right",
      sortValue: (p) => getProductStock(p.id).stockValue,
      cell: (p) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {formatCurrency(getProductStock(p.id).stockValue)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Alert Status",
      cell: (p) => {
        const s = getProductStock(p.id);
        const availCases = Math.floor(s.availableBottles / p.bottlesPerCase);
        if (availCases <= 0) return <StatusBadge status="Out of Stock" />;
        if (availCases <= p.lowStockThresholdCases) {
          return <StatusBadge status="Low Stock" />;
        }
        return <StatusBadge status="Healthy" />;
      },
    },
    ...(canWrite
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (p: Product) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openAdjustModal(p.id, "")}
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ];

  const batchColumns: ColumnDef<InventoryBatch>[] = [
    {
      key: "batch",
      header: "FEFO Priority / Batch",
      cell: (b) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">
            {b.batchNumber}
          </p>
          <p className="text-[11px] text-slate-500">{b.warehouseZone}</p>
        </div>
      ),
    },
    {
      key: "product",
      header: "Beverage SKU",
      cell: (b) => {
        const prod = state.products.find((p) => p.id === b.productId);
        return (
          <span className="font-medium text-slate-800">
            {prod?.name ?? b.productId}
          </span>
        );
      },
    },
    {
      key: "expiry",
      header: "Expiry Date",
      sortValue: (b) => b.expiryDate,
      cell: (b) => {
        const d = daysUntil(b.expiryDate, todayStr);
        return (
          <div className="flex items-center gap-2">
            <span className="text-slate-700">{formatDate(b.expiryDate)}</span>
            {d <= 14 ? (
              <StatusBadge status="Critical" />
            ) : d <= 30 ? (
              <StatusBadge status="Expiring Soon" />
            ) : (
              <StatusBadge status="Healthy" />
            )}
          </div>
        );
      },
    },
    {
      key: "qty",
      header: "On Hand / Reserved",
      align: "right",
      cell: (b) => {
        const prod = state.products.find((p) => p.id === b.productId);
        const perCase = prod?.bottlesPerCase ?? 12;
        return (
          <div className="text-right">
            <StockQuantityCell
              totalBottles={b.onHandBottles}
              bottlesPerCase={perCase}
              unitMode={unitMode}
            />
            <p className="text-[11px] text-slate-400 tabular-nums">
              {b.reservedBottles} btl reserved · {b.damagedBottles} dmg
            </p>
          </div>
        );
      },
    },
    ...(canWrite
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (b: InventoryBatch) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openAdjustModal(b.productId, b.id)}
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ];

  const movementColumns: ColumnDef<StockMovement>[] = [
    {
      key: "time",
      header: "Timestamp",
      cell: (m) => (
        <span className="font-mono text-[11px] text-slate-500">
          {m.timestamp.replace("T", " ").slice(0, 16)}
        </span>
      ),
    },
    {
      key: "type",
      header: "Movement Type",
      cell: (m) => (
        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
          {m.type}
        </span>
      ),
    },
    {
      key: "product",
      header: "Product",
      cell: (m) => {
        const prod = state.products.find((p) => p.id === m.productId);
        return (
          <span className="font-medium text-slate-800">
            {prod?.name ?? m.productId}
          </span>
        );
      },
    },
    {
      key: "qty",
      header: "Qty (Bottles)",
      align: "right",
      cell: (m) => (
        <span
          className={
            m.quantityBottles >= 0
              ? "font-semibold text-emerald-700 tabular-nums"
              : "font-semibold text-rose-600 tabular-nums"
          }
        >
          {m.quantityBottles > 0 ? `+${m.quantityBottles}` : m.quantityBottles}
        </span>
      ),
    },
    {
      key: "ref",
      header: "Reference & Note",
      cell: (m) => (
        <div>
          <span className="font-mono text-[11px] font-semibold text-slate-700">
            {m.reference}
          </span>
          <p className="text-[11px] text-slate-500">{m.note}</p>
        </div>
      ),
    },
    {
      key: "by",
      header: "Staff",
      cell: (m) => <span className="text-slate-600">{m.performedBy}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Central Warehouse Inventory"
        description={`${state.settings.warehouseName} — Real-time stock, FEFO batch tracking, reservations, and movement audit log.`}
        actions={
          canWrite ? (
            <Button onClick={() => openAdjustModal("", "")}>
              <Plus className="h-4 w-4" />
              Stock Adjustment / Write-Off
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Inventory Valuation"
          value={formatCurrency(summary.totalValue)}
          sublabel="Central warehouse cost value"
          icon={Boxes}
          tone="navy"
        />
        <KpiCard
          title="Total Units On Hand"
          value={`${formatNumber(summary.totalBottles)} btl`}
          sublabel="Across active beverage batches"
          icon={Layers}
          tone="emerald"
        />
        <KpiCard
          title="Low Stock Alerts"
          value={`${summary.lowCount} SKUs`}
          sublabel="Below reorder threshold"
          sublabelTone={summary.lowCount > 0 ? "negative" : "positive"}
          icon={AlertTriangle}
          tone="rose"
        />
        <KpiCard
          title="FEFO Expiring ≤ 30d"
          value={`${summary.expiringCount} Batches`}
          sublabel="Prioritized for dispatch"
          icon={Clock}
          tone="amber"
        />
      </div>

      {/* Brand Stock Rollup Pills */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {brandSummaries.map((b) => {
          const active = brand === b.brand;
          return (
            <button
              key={b.brand}
              type="button"
              onClick={() => setBrand(active ? "All" : b.brand)}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                active
                  ? "border-[#163b6b] bg-blue-50/70"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 truncate">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.brandColor }}
                  />
                  {b.brand}
                </span>
                <span className="text-[10px] text-slate-400">
                  {b.skuCount} SKU
                </span>
              </div>
              <p className="mt-1.5 text-xs font-bold text-slate-900 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.availableBottles)} btl`
                  : `${formatNumber(b.fullCasesAvailable)} cs`}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.fullCasesAvailable)} full cs`
                  : `${formatNumber(b.availableBottles)} btl avail`}
              </p>
            </button>
          );
        })}
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col gap-3">
            <Tabs
              active={tab}
              onChange={setTab}
              tabs={[
                { id: "stock", label: "Stock Availability", count: filteredProducts.length },
                { id: "batches", label: "Batches & FEFO", count: fefoBatches.length },
                { id: "movements", label: "Movement History", count: filteredMovements.length },
              ]}
            />
            <StockFilterBar
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search SKU, batch, brand, or reference..."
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
          </div>

          {tab === "stock" && (
            <DataTable
              data={filteredProducts}
              columns={stockColumns}
              keyExtractor={(p) => p.id}
            />
          )}
          {tab === "batches" && (
            <DataTable
              data={fefoBatches}
              columns={batchColumns}
              keyExtractor={(b) => b.id}
            />
          )}
          {tab === "movements" && (
            <DataTable
              data={filteredMovements}
              columns={movementColumns}
              keyExtractor={(m) => m.id}
            />
          )}
        </CardContent>
      </Card>

      <StockAdjustmentModal
        open={modalOpen}
        initialProductId={modalProductId}
        initialBatchId={modalBatchId}
        products={state.products}
        batches={state.batches}
        getProductStock={getProductStock}
        onClose={() => setModalOpen(false)}
        onSubmit={adjustStock}
        onPosted={(msg) => setFeedback(msg)}
      />
    </div>
  );
}
