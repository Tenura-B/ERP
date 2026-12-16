"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  CalendarX,
  ClipboardCheck,
  Loader2,
  MinusCircle,
  PackagePlus,
} from "lucide-react";
import type { InventoryBatch, Product } from "@/types/erp";
import type { ActionResult, ProductStockSummary } from "@/store/erp-store";
import { splitCasesAndBottles } from "@/lib/inventory-helpers";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { cn, formatNumber } from "@/lib/utils";

type AdjustType =
  | "ADJUSTMENT"
  | "PURCHASE_RECEIPT"
  | "DAMAGED_WRITEOFF"
  | "EXPIRED_WRITEOFF"
  | "MANUAL_DEDUCTION";

const ACTION_OPTIONS: {
  id: AdjustType;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  toneClass: string;
}[] = [
  {
    id: "ADJUSTMENT",
    label: "Stock Count",
    desc: "Enter what you counted; system fixes the difference",
    icon: ClipboardCheck,
    toneClass: "text-[#163b6b]",
  },
  {
    id: "PURCHASE_RECEIPT",
    label: "Receive Stock",
    desc: "Add stock that arrived without a PO",
    icon: PackagePlus,
    toneClass: "text-emerald-700",
  },
  {
    id: "DAMAGED_WRITEOFF",
    label: "Write Off Damaged",
    desc: "Remove broken or leaking bottles",
    icon: AlertTriangle,
    toneClass: "text-amber-700",
  },
  {
    id: "EXPIRED_WRITEOFF",
    label: "Write Off Expired",
    desc: "Remove past-expiry stock",
    icon: CalendarX,
    toneClass: "text-rose-700",
  },
  {
    id: "MANUAL_DEDUCTION",
    label: "Manual Deduction",
    desc: "Admin: remove stock for any other reason",
    icon: MinusCircle,
    toneClass: "text-slate-700",
  },
];

const CYCLE_COUNT_NOTE = "Physical warehouse cycle count variance";

const QUICK_NOTES: Record<AdjustType, string[]> = {
  ADJUSTMENT: [
    "Physical warehouse cycle count variance",
    "Unrecorded sample / promo bottles",
    "Bin recount reconciliation",
  ],
  PURCHASE_RECEIPT: [
    "Opening warehouse inventory load",
    "Direct bottler delivery without PO",
  ],
  DAMAGED_WRITEOFF: [
    "Forklift / pallet handling breakage",
    "Transit crush / leaking bottles",
  ],
  EXPIRED_WRITEOFF: [
    "Batch exceeded sell-by / expiry date",
    "FEFO shelf-life quarantine clearance",
  ],
  MANUAL_DEDUCTION: [
    "Internal use / staff consumption",
    "Correction of a wrong stock entry",
  ],
};

interface StockAdjustmentModalProps {
  open: boolean;
  initialProductId?: string;
  initialBatchId?: string;
  products: Product[];
  batches: InventoryBatch[];
  /** Admin or inventory:manual_deduct: shows the Manual Deduction option. */
  canManualDeduct?: boolean;
  getProductStock: (productId: string) => ProductStockSummary;
  onClose: () => void;
  onSubmit: (input: {
    productId: string;
    batchId?: string;
    type: AdjustType;
    deltaBottles: number;
    batchNumber?: string;
    expiryDate?: string;
    note: string;
  }) => Promise<ActionResult>;
  onPosted: (message: string) => void;
}

function splitLabel(bottles: number, perCase: number) {
  const { fullCases, looseBottles } = splitCasesAndBottles(bottles, perCase);
  return looseBottles > 0
    ? `${formatNumber(fullCases)} cs ${looseBottles} ea`
    : `${formatNumber(fullCases)} cs`;
}

function CountResult({
  batch,
  hasQty,
  counted,
  delta,
  overError,
  bottlesPerCase,
  productBefore,
  productAfter,
}: {
  batch: InventoryBatch | null;
  hasQty: boolean;
  counted: number;
  delta: number;
  overError: string | null;
  bottlesPerCase: number;
  productBefore: number;
  productAfter: number;
}) {
  if (!batch || !hasQty) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        Select a batch and enter the quantity you counted to see the result.
      </div>
    );
  }
  if (overError) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
        <span>{overError}</span>
      </div>
    );
  }
  const system = batch.onHandBottles;
  const tone =
    delta === 0
      ? { box: "border-slate-200 bg-slate-50", chip: "bg-slate-200 text-slate-700", text: "text-slate-700" }
      : delta < 0
        ? { box: "border-amber-200 bg-amber-50/60", chip: "bg-amber-100 text-amber-800", text: "text-amber-700" }
        : { box: "border-emerald-200 bg-emerald-50/60", chip: "bg-emerald-100 text-emerald-800", text: "text-emerald-700" };
  const verdict =
    delta === 0
      ? "Matches system"
      : delta < 0
        ? `Shortage of ${formatNumber(-delta)} ea`
        : `Surplus of ${formatNumber(delta)} ea`;

  return (
    <div className={cn("space-y-3 rounded-xl border px-4 py-3", tone.box)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800">
          Count result · Batch <span className="font-mono">{batch.batchNumber}</span>
        </p>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", tone.chip)}>
          {verdict}
        </span>
      </div>

      <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white text-center">
        {[
          { label: "System says", value: system, cls: "text-slate-900" },
          { label: "You counted", value: counted, cls: "text-slate-900" },
          { label: "Difference", value: delta, cls: tone.text, signed: true },
        ].map((c) => (
          <div key={c.label} className="px-2 py-2.5">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {c.label}
            </p>
            <p className={cn("mt-0.5 text-base font-bold tabular-nums", c.cls)}>
              {c.signed && c.value > 0 ? "+" : ""}
              {formatNumber(c.value)}
              <span className="ml-0.5 text-[10px] font-medium text-slate-400">ea</span>
            </p>
            {!c.signed && (
              <p className="text-[10px] text-slate-500">
                {splitLabel(c.value, bottlesPerCase)}
              </p>
            )}
          </div>
        ))}
      </div>

      <p className="text-[11px] text-slate-600">
        {delta === 0
          ? "Nothing to post: the count equals the system quantity."
          : `After posting, this batch becomes ${formatNumber(counted)} ea. `}
        {productBefore !== productAfter && (
          <>
            All batches of this product:{" "}
            <strong>{splitLabel(productBefore, bottlesPerCase)}</strong> →{" "}
            <strong>{splitLabel(productAfter, bottlesPerCase)}</strong> (
            {formatNumber(productAfter)} ea).
          </>
        )}
      </p>
    </div>
  );
}

function MovementResult({
  actionType,
  batch,
  hasQty,
  delta,
  overError,
  bottlesPerCase,
  productBefore,
  productAfter,
  hasProduct,
}: {
  actionType: AdjustType;
  batch: InventoryBatch | null;
  hasQty: boolean;
  delta: number;
  overError: string | null;
  bottlesPerCase: number;
  productBefore: number;
  productAfter: number;
  hasProduct: boolean;
}) {
  const isReceive = actionType === "PURCHASE_RECEIPT";
  const ready = hasProduct && hasQty && (isReceive || batch);
  if (!ready) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        {isReceive
          ? "Select a product and enter the quantity received to see the result."
          : "Select a product, batch and quantity to see the result."}
      </div>
    );
  }
  if (overError) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
        <span>{overError}</span>
      </div>
    );
  }
  const now = batch?.onHandBottles ?? 0;
  const after = now + delta;
  const abs = Math.abs(delta);
  const tone = isReceive
    ? { box: "border-emerald-200 bg-emerald-50/60", chip: "bg-emerald-100 text-emerald-800", text: "text-emerald-700" }
    : actionType === "DAMAGED_WRITEOFF"
      ? { box: "border-amber-200 bg-amber-50/60", chip: "bg-amber-100 text-amber-800", text: "text-amber-700" }
      : actionType === "MANUAL_DEDUCTION"
        ? { box: "border-slate-300 bg-slate-50", chip: "bg-slate-200 text-slate-800", text: "text-slate-700" }
        : { box: "border-rose-200 bg-rose-50/60", chip: "bg-rose-100 text-rose-800", text: "text-rose-700" };
  const verdict = isReceive
    ? `Adding ${formatNumber(abs)} ea`
    : actionType === "DAMAGED_WRITEOFF"
      ? `Writing off ${formatNumber(abs)} ea as damaged`
      : actionType === "MANUAL_DEDUCTION"
        ? `Deducting ${formatNumber(abs)} ea`
        : `Writing off ${formatNumber(abs)} ea as expired`;
  const cols = [
    { label: batch ? "Batch now" : "New batch", value: now, cls: "text-slate-900", split: true },
    { label: "Change", value: delta, cls: tone.text, signed: true },
    { label: "Batch after", value: after, cls: "text-slate-900", split: true },
  ];

  return (
    <div className={cn("space-y-3 rounded-xl border px-4 py-3", tone.box)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800">
          Result ·{" "}
          {batch ? (
            <>
              Batch <span className="font-mono">{batch.batchNumber}</span>
            </>
          ) : (
            "A new batch will be created"
          )}
        </p>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", tone.chip)}>
          {verdict}
        </span>
      </div>

      <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white text-center">
        {cols.map((c) => (
          <div key={c.label} className="px-2 py-2.5">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {c.label}
            </p>
            <p className={cn("mt-0.5 text-base font-bold tabular-nums", c.cls)}>
              {c.signed && c.value > 0 ? "+" : ""}
              {formatNumber(c.value)}
              <span className="ml-0.5 text-[10px] font-medium text-slate-400">ea</span>
            </p>
            {c.split && (
              <p className="text-[10px] text-slate-500">
                {splitLabel(c.value, bottlesPerCase)}
              </p>
            )}
          </div>
        ))}
      </div>

      <p className="text-[11px] text-slate-600">
        All batches of this product:{" "}
        <strong>{splitLabel(productBefore, bottlesPerCase)}</strong> →{" "}
        <strong>{splitLabel(productAfter, bottlesPerCase)}</strong> (
        {formatNumber(productAfter)} ea).
        {batch && !isReceive && (
          <>
            {" "}
            Unreserved in this batch:{" "}
            {formatNumber(
              Math.max(0, batch.onHandBottles - batch.reservedBottles)
            )}{" "}
            ea.
          </>
        )}
      </p>
    </div>
  );
}

export function StockAdjustmentModal({
  open,
  initialProductId = "",
  initialBatchId = "",
  products,
  batches,
  canManualDeduct = false,
  getProductStock,
  onClose,
  onSubmit,
  onPosted,
}: StockAdjustmentModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      title="Warehouse Stock Adjustment & Write-Off"
      description="Post audited additions, physical cycle-count corrections, or damaged/expired removals to batches and movement ledger."
    >
      {open && (
        <StockAdjustmentContent
          key={`${initialProductId}-${initialBatchId}-${open ? "open" : "closed"}`}
          initialProductId={initialProductId}
          initialBatchId={initialBatchId}
          products={products}
          batches={batches}
          canManualDeduct={canManualDeduct}
          getProductStock={getProductStock}
          onClose={onClose}
          onSubmit={onSubmit}
          onPosted={onPosted}
        />
      )}
    </Modal>
  );
}

function StockAdjustmentContent({
  initialProductId = "",
  initialBatchId = "",
  products,
  batches,
  canManualDeduct = false,
  getProductStock,
  onClose,
  onSubmit,
  onPosted,
}: Omit<StockAdjustmentModalProps, "open">) {
  const [productId, setProductId] = React.useState(initialProductId);
  const [actionType, setActionType] = React.useState<AdjustType>("ADJUSTMENT");
  const [batchId, setBatchId] = React.useState(initialBatchId);
  const [unit, setUnit] = React.useState<"Case" | "Bottle">("Case");
  const [qty, setQty] = React.useState("");
  const [batchNumber, setBatchNumber] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [note, setNote] = React.useState("");
  const isCycleCount = actionType === "ADJUSTMENT";
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const selectedProduct = React.useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId]
  );

  const productBatches = React.useMemo(
    () =>
      batches
        .filter((b) => b.productId === productId)
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    [batches, productId]
  );

  const selectedBatch = React.useMemo(
    () => productBatches.find((b) => b.id === batchId) ?? null,
    [productBatches, batchId]
  );

  const qtyNum = Number(qty);
  // A stock count may legitimately be 0; every other movement needs >= 1.
  const hasValidQty =
    qty !== "" && Number.isInteger(qtyNum) && qtyNum >= (isCycleCount ? 0 : 1);
  const bottlesPerCase = Math.max(1, selectedProduct?.bottlesPerCase ?? 12);
  const absBottles = hasValidQty
    ? unit === "Case"
      ? qtyNum * bottlesPerCase
      : qtyNum
    : 0;
  // Stock count: qty is the counted total; the system works out the difference.
  const signedDelta = isCycleCount
    ? selectedBatch && hasValidQty
      ? absBottles - selectedBatch.onHandBottles
      : 0
    : actionType === "PURCHASE_RECEIPT"
      ? absBottles
      : -absBottles;
  const isDeduct = signedDelta < 0;
  const isCreatingNewBatch =
    actionType === "PURCHASE_RECEIPT" && !batchId;

  const productStock = React.useMemo(
    () => (selectedProduct ? getProductStock(selectedProduct.id) : null),
    [selectedProduct, getProductStock]
  );

  const batchAvailable = selectedBatch
    ? Math.max(0, selectedBatch.onHandBottles - selectedBatch.reservedBottles)
    : 0;

  const overDeductError =
    isDeduct && selectedBatch && hasValidQty && -signedDelta > batchAvailable
      ? isCycleCount
        ? `Cannot count below the ${selectedBatch.reservedBottles} bottles reserved for orders in batch ${selectedBatch.batchNumber}.`
        : `Cannot deduct ${-signedDelta} bottles from batch ${selectedBatch.batchNumber}. Only ${batchAvailable} unreserved bottles available (${selectedBatch.reservedBottles} reserved for orders).`
      : null;

  const handleSelectAction = (nextType: AdjustType) => {
    setError(null);
    setActionType(nextType);
    setQty("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedProduct) {
      setError("Please select a beverage product.");
      return;
    }
    if (!hasValidQty) {
      setError(
        isCycleCount
          ? "Please enter the counted quantity (0 or more)."
          : "Please enter a valid whole quantity of at least 1."
      );
      return;
    }
    if (actionType !== "PURCHASE_RECEIPT" && !batchId) {
      setError(
        isCycleCount
          ? "Please select the batch you counted."
          : "Please select the existing batch to write off stock from."
      );
      return;
    }
    if (isCycleCount && signedDelta === 0) {
      setError("The counted quantity matches the system. Nothing to adjust.");
      return;
    }
    if (overDeductError) {
      setError(overDeductError);
      return;
    }
    if (!isCycleCount && !note.trim()) {
      setError("Please enter an audit note explaining this stock movement.");
      return;
    }

    setSubmitting(true);
    const res = await onSubmit({
      productId: selectedProduct.id,
      batchId: batchId || undefined,
      type: actionType,
      deltaBottles: signedDelta,
      batchNumber: isCreatingNewBatch ? batchNumber.trim() || undefined : undefined,
      expiryDate: isCreatingNewBatch ? expiryDate || undefined : undefined,
      note: isCycleCount ? note.trim() || CYCLE_COUNT_NOTE : note.trim(),
    });
    setSubmitting(false);

    if (!res.ok) {
      setError(res.message || "Failed to post stock adjustment.");
      return;
    }

    onPosted(res.message);
    onClose();
  };

  const beforeTotalBottles = productStock?.onHandBottles ?? 0;
  const afterTotalBottles = beforeTotalBottles + signedDelta;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Step 1: Operation Type Visual Selector */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          1. What do you want to do?
        </Label>
        <div
          className={cn(
            "grid grid-cols-1 gap-2 sm:grid-cols-2",
            canManualDeduct ? "lg:grid-cols-5" : "lg:grid-cols-4"
          )}
        >
          {ACTION_OPTIONS.filter(
            (opt) => opt.id !== "MANUAL_DEDUCTION" || canManualDeduct
          ).map((opt) => {
            const Icon = opt.icon;
            const active = actionType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectAction(opt.id)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-all cursor-pointer",
                  active
                    ? "border-[#163b6b] bg-blue-50/70 ring-1 ring-[#163b6b]/20 shadow-2xs"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className={cn("h-4 w-4 shrink-0", opt.toneClass)} />
                  <span className="text-xs font-semibold text-slate-900">
                    {opt.label}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{opt.desc}</p>
              </button>
            );
          })}
        </div>

      </div>

      {/* Step 2: Product & Target Batch */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <Boxes className="h-4 w-4 text-[#163b6b]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            2. Product &amp; Batch Target
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="adj-product">Beverage Product *</Label>
            <Select
              id="adj-product"
              required
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setBatchId("");
                setError(null);
              }}
            >
              <option value="">Select beverage product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.variant ? ` ${p.variant}` : ""} ({p.brand} · {p.sku} · {p.bottlesPerCase} ea/cs)
                </option>
              ))}
            </Select>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="adj-batch">
              {isCycleCount
                ? "Batch Being Counted *"
                : actionType === "PURCHASE_RECEIPT"
                  ? "Target Batch (Optional)"
                  : "Write Off From Batch *"}
            </Label>
            <Select
              id="adj-batch"
              required={actionType !== "PURCHASE_RECEIPT"}
              disabled={!selectedProduct}
              value={batchId}
              onChange={(e) => {
                setBatchId(e.target.value);
                setError(null);
              }}
            >
              <option value="">
                {!selectedProduct
                  ? "Select a product first..."
                  : actionType === "PURCHASE_RECEIPT"
                    ? "+ Create New Batch"
                    : isCycleCount
                      ? "Select batch to count..."
                      : actionType === "MANUAL_DEDUCTION"
                        ? "Select batch to deduct from..."
                        : "Select batch to write off from..."}
              </option>
              {productBatches.map((b) => {
                const avail = Math.max(0, b.onHandBottles - b.reservedBottles);
                return (
                  <option
                    key={b.id}
                    value={b.id}
                    disabled={
                      (actionType === "DAMAGED_WRITEOFF" ||
                        actionType === "EXPIRED_WRITEOFF" ||
                        actionType === "MANUAL_DEDUCTION") &&
                      avail <= 0
                    }
                  >
                    {b.batchNumber} · Exp {b.expiryDate} ·{" "}
                    {splitLabel(b.onHandBottles, bottlesPerCase)} on hand (
                    {b.onHandBottles} ea) · {splitLabel(avail, bottlesPerCase)} avail
                  </option>
                );
              })}
            </Select>
            {actionType !== "PURCHASE_RECEIPT" && selectedProduct && productBatches.length === 0 && (
              <p className="mt-1 text-[11px] font-medium text-rose-600">
                No inventory batches exist for this product to deduct from.
              </p>
            )}
          </div>

          {selectedBatch ? (
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="text-slate-600">
                Exp{" "}
                <span className="font-mono">{selectedBatch.expiryDate}</span>
              </span>
              <span className="font-mono text-slate-700">
                On Hand:{" "}
                <strong>
                  {splitLabel(selectedBatch.onHandBottles, bottlesPerCase)} (
                  {selectedBatch.onHandBottles} ea)
                </strong>{" "}
                · Reserved:{" "}
                <strong>
                  {splitLabel(selectedBatch.reservedBottles, bottlesPerCase)} (
                  {selectedBatch.reservedBottles} ea)
                </strong>{" "}
                · Unreserved:{" "}
                <strong className="text-emerald-700">
                  {splitLabel(batchAvailable, bottlesPerCase)} ({batchAvailable} ea)
                </strong>
              </span>
            </div>
          ) : (
            isCreatingNewBatch && (
              <>
                <div>
                  <Label htmlFor="adj-batch-num">New Batch Number</Label>
                  <Input
                    id="adj-batch-num"
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    placeholder="Optional (auto-assigned if blank)"
                  />
                </div>

                <div>
                  <Label htmlFor="adj-expiry">Batch Expiry Date</Label>
                  <Input
                    id="adj-expiry"
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                </div>
              </>
            )
          )}
        </div>
      </section>

      {/* Step 3: Quantity & Audit Note */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            {isCycleCount ? "3. Quantity" : "3. Quantity & Audit Justification"}
          </h3>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(["Case", "Bottle"] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnit(u)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer",
                  unit === u
                    ? "bg-[#163b6b] text-white"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {u === "Case"
                  ? `Cases (${bottlesPerCase} ea)`
                  : "Individual Bottles"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="adj-qty">
              {isCycleCount ? "Counted on shelf" : "Quantity"} (
              {unit === "Case" ? "Cases" : "Bottles"}) *
            </Label>
            <Input
              id="adj-qty"
              type="number"
              min={isCycleCount ? 0 : 1}
              step={1}
              required
              value={qty}
              onChange={(e) => {
                setQty(e.target.value);
                setError(null);
              }}
              placeholder={
                isCycleCount
                  ? "Total you counted"
                  : unit === "Case"
                    ? "e.g. 5"
                    : "e.g. 12"
              }
            />
          </div>

        </div>

        {isCycleCount && (
          <CountResult
            batch={selectedBatch}
            hasQty={hasValidQty}
            counted={absBottles}
            delta={signedDelta}
            overError={overDeductError}
            bottlesPerCase={bottlesPerCase}
            productBefore={beforeTotalBottles}
            productAfter={Math.max(0, afterTotalBottles)}
          />
        )}
        {!isCycleCount && (
          <MovementResult
            actionType={actionType}
            batch={selectedBatch}
            hasQty={hasValidQty}
            delta={signedDelta}
            overError={overDeductError}
            bottlesPerCase={bottlesPerCase}
            productBefore={beforeTotalBottles}
            productAfter={Math.max(0, afterTotalBottles)}
            hasProduct={Boolean(selectedProduct)}
          />
        )}

        {!isCycleCount && (
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="adj-note" className="mb-0">
              Audit Note *
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_NOTES[actionType].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNote(preset)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>
          <Textarea
            id="adj-note"
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe why stock is being added, adjusted, damaged, or written off..."
          />
        </div>
        )}
      </section>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            submitting ||
            !selectedProduct ||
            Boolean(overDeductError) ||
            (actionType !== "PURCHASE_RECEIPT" && productBatches.length === 0) ||
            (isCycleCount && Boolean(selectedBatch) && hasValidQty && signedDelta === 0)
          }
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowUpDown className="h-4 w-4" />
          )}
          {submitting
            ? "Posting Movement..."
            : isCycleCount && selectedBatch && hasValidQty
              ? signedDelta === 0
                ? "Count Matches. Nothing to Post"
                : `Post Adjustment (${signedDelta > 0 ? "+" : "−"}${formatNumber(Math.abs(signedDelta))} ea)`
              : hasValidQty && selectedProduct && signedDelta !== 0
                ? actionType === "PURCHASE_RECEIPT"
                  ? `Receive Stock (+${formatNumber(signedDelta)} ea)`
                  : actionType === "DAMAGED_WRITEOFF"
                    ? `Write Off Damaged (−${formatNumber(-signedDelta)} ea)`
                    : actionType === "EXPIRED_WRITEOFF"
                      ? `Write Off Expired (−${formatNumber(-signedDelta)} ea)`
                      : actionType === "MANUAL_DEDUCTION"
                        ? `Deduct Stock (−${formatNumber(-signedDelta)} ea)`
                        : "Post Stock Movement"
                : "Post Stock Movement"}
        </Button>
      </div>
    </form>
  );
}
