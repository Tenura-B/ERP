"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  Clock,
  Eye,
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
import { InventoryDetailDrawer } from "@/features/inventory/inventory-detail-drawer";
import {
  getBrandStockSummaries,
  getDistinctBrands,
  getDistinctCategories,
  loadCustomCategories,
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

function productLabel(p: Product) {
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

export function InventoryView() {
  const { state, getProductStock, adjustStock, hasPermission } = useErp();
  const canWrite = hasPermission("inventory:write");
  const canManualDeduct = hasPermission("inventory:manual_deduct");
  const todayStr = useLocalTodayIso();

  const [tab, setTab] = React.useState<InventoryTab>("stock");
  const [search, setSearch] = React.useState("");
  const [brand, setBrand] = React.useState("All");
  const [category, setCategory] = React.useState("All");
  // Read localStorage only after mount so server and client HTML match.
  const [customCategories, setCustomCategories] = React.useState<string[]>([]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setCustomCategories(loadCustomCategories()), []);
  const categories = React.useMemo(
    () => getDistinctCategories(state.products, customCategories),
    [state.products, customCategories]
  );
  const [stockStatus, setStockStatus] = React.useState<"all" | "low" | "healthy">("all");
  const [unitMode, setUnitMode] = React.useState<StockUnitMode>("both");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [modalProductId, setModalProductId] = React.useState("");
  const [modalBatchId, setModalBatchId] = React.useState("");
  const [selectedProduct, setSelectedProduct] = React.useState<Product | null>(
    null
  );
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
      sortValue: (p) => productLabel(p),
      cell: (p) => (
        <div className="max-w-[260px] min-w-0">
          <p className="font-semibold text-slate-900">{productLabel(p)}</p>
          <p className="truncate text-[11px] text-slate-500">
            {p.brand} · <span className="font-mono">{p.sku}</span> ({p.bottlesPerCase} ea/cs)
          </p>
        </div>
      ),
    },
    {
      key: "available",
      header: "Available Stock",
      align: "right",
      className: "pr-6",
      sortValue: (p) => getProductStock(p.id).availableBottles,
      cell: (p) => {
        const s = getProductStock(p.id);
        const availCases = Math.floor(s.availableBottles / p.bottlesPerCase);
        const low = availCases <= p.lowStockThresholdCases;
        return (
          <div className="whitespace-nowrap">
            <StockQuantityCell
              totalBottles={s.availableBottles}
              bottlesPerCase={p.bottlesPerCase}
              unitMode={unitMode}
              highlightTone={low ? "danger" : "emerald"}
            />
            {s.reservedBottles > 0 && (
              <p className="text-[11px] font-medium text-amber-700 tabular-nums">
                {formatNumber(s.reservedBottles)} ea reserved
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "expiry",
      header: "FEFO Expiry",
      className: "pl-6",
      cell: (p) => {
        const s = getProductStock(p.id);
        if (!s.earliestExpiry) return "—";
        const d = daysUntil(s.earliestExpiry, todayStr);
        return (
          <span
            className={
              d <= 30
                ? "font-medium text-amber-700 whitespace-nowrap"
                : "text-slate-600 whitespace-nowrap"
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
      className: "pr-6",
      sortValue: (p) => getProductStock(p.id).stockValue,
      cell: (p) => (
        <span className="tabular-nums font-semibold text-slate-900 whitespace-nowrap">
          {formatCurrency(getProductStock(p.id).stockValue)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "pl-6",
      cell: (p) => {
        const s = getProductStock(p.id);
        const availCases = Math.floor(s.availableBottles / p.bottlesPerCase);
        if (availCases <= 0) {
          return (
            <div className="whitespace-nowrap">
              <StatusBadge status="Out of Stock" />
            </div>
          );
        }
        if (availCases <= p.lowStockThresholdCases) {
          return (
            <div className="whitespace-nowrap">
              <StatusBadge status="Low Stock" />
            </div>
          );
        }
        return (
          <div className="whitespace-nowrap">
            <StatusBadge status="Healthy" />
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "",
      align: "right" as const,
      cell: (p: Product) => (
        <div
          className="flex items-center justify-end gap-1.5 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          {canWrite && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => openAdjustModal(p.id, "")}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Adjust
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            title="Inspect stock, batches & movements"
            onClick={() => setSelectedProduct(p)}
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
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
          {b.quarantined && (
            <p className="text-[11px] font-semibold text-rose-600">Quarantined</p>
          )}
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
            {prod ? productLabel(prod) : b.productId}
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
              {b.reservedBottles} ea reserved · {b.damagedBottles} dmg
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
            {prod ? productLabel(prod) : m.productId}
          </span>
        );
      },
    },
    {
      key: "qty",
      header: "Qty (Ea)",
      align: "right",
      className: "pr-6",
      cell: (m) => (
        <span
          className={
            m.quantityBottles >= 0
              ? "font-semibold text-emerald-700 tabular-nums whitespace-nowrap"
              : "font-semibold text-rose-600 tabular-nums whitespace-nowrap"
          }
        >
          {m.quantityBottles > 0 ? `+${m.quantityBottles}` : m.quantityBottles}
        </span>
      ),
    },
    {
      key: "ref",
      header: "Reference & Note",
      className: "pl-6",
      cell: (m) => (
        <div className="max-w-[260px]">
          <span className="font-mono text-[11px] font-semibold text-slate-700">
            {m.reference}
          </span>
          <p className="truncate text-[11px] text-slate-500">{m.note}</p>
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
          value={`${formatNumber(summary.totalBottles)} ea`}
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
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 min-w-0">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.brandColor }}
                  />
                  <span className="truncate">{b.brand}</span>
                </span>
                <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
                  {b.skuCount} SKU
                </span>
              </div>
              <p className="mt-1.5 truncate text-xs font-bold text-slate-900 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.availableBottles)} ea`
                  : `${formatNumber(b.fullCasesAvailable)} cs`}
              </p>
              <p className="truncate text-[10px] text-slate-500 tabular-nums">
                {unitMode === "bottles"
                  ? `${formatNumber(b.fullCasesAvailable)} full cs`
                  : `${formatNumber(b.availableBottles)} ea avail`}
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
              onRowClick={(p) => setSelectedProduct(p)}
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
        canManualDeduct={canManualDeduct}
        getProductStock={getProductStock}
        onClose={() => setModalOpen(false)}
        onSubmit={adjustStock}
        onPosted={(msg) => setFeedback(msg)}
      />

      <InventoryDetailDrawer
        product={selectedProduct}
        canWrite={canWrite}
        onClose={() => setSelectedProduct(null)}
        onAdjust={(productId, batchId) => openAdjustModal(productId, batchId ?? "")}
      />
    </div>
  );
}
