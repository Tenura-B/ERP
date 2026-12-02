"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Boxes,
  CalendarX,
  ClipboardCheck,
  Loader2,
  PackagePlus,
} from "lucide-react";
import type { InventoryBatch, Product, WarehouseZone } from "@/types/erp";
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
  | "EXPIRED_WRITEOFF";

const ZONES: WarehouseZone[] = [
  "Chilled Beverage Bay",
  "Ambient High-Bay",
  "Water & Juice Rack",
  "Quarantine Zone",
];

const ACTION_OPTIONS: {
  id: AdjustType;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  toneClass: string;
}[] = [
  {
    id: "ADJUSTMENT",
    label: "Cycle Count",
    desc: "Fix + / - count variance",
    icon: ClipboardCheck,
    toneClass: "text-[#163b6b]",
  },
  {
    id: "PURCHASE_RECEIPT",
    label: "Direct Receipt",
    desc: "Load stock without PO",
    icon: PackagePlus,
    toneClass: "text-emerald-700",
  },
  {
    id: "DAMAGED_WRITEOFF",
    label: "Damaged Write-Off",
    desc: "Record broken bottles",
    icon: AlertTriangle,
    toneClass: "text-amber-700",
  },
  {
    id: "EXPIRED_WRITEOFF",
    label: "Expired Write-Off",
    desc: "Remove past-expiry stock",
    icon: CalendarX,
    toneClass: "text-rose-700",
  },
];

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
};

interface StockAdjustmentModalProps {
  open: boolean;
  initialProductId?: string;
  initialBatchId?: string;
  products: Product[];
  batches: InventoryBatch[];
  getProductStock: (productId: string) => ProductStockSummary;
  onClose: () => void;
  onSubmit: (input: {
    productId: string;
    batchId?: string;
    warehouseZone: WarehouseZone;
    type: AdjustType;
    deltaBottles: number;
    batchNumber?: string;
    expiryDate?: string;
    note: string;
  }) => Promise<ActionResult>;
  onPosted: (message: string) => void;
}

export function StockAdjustmentModal({
  open,
  initialProductId = "",
  initialBatchId = "",
  products,
  batches,
  getProductStock,
  onClose,
  onSubmit,
  onPosted,
}: StockAdjustmentModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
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
  getProductStock,
  onClose,
  onSubmit,
  onPosted,
}: Omit<StockAdjustmentModalProps, "open">) {
  const [productId, setProductId] = React.useState(initialProductId);
  const [actionType, setActionType] = React.useState<AdjustType>("ADJUSTMENT");
  const [direction, setDirection] = React.useState<"add" | "deduct">("add");
  const [batchId, setBatchId] = React.useState(initialBatchId);
  const [zone, setZone] = React.useState<string>("");
  const [unit, setUnit] = React.useState<"Case" | "Bottle">("Case");
  const [qty, setQty] = React.useState("");
  const [batchNumber, setBatchNumber] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [note, setNote] = React.useState("");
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

  const isDeduct =
    actionType === "DAMAGED_WRITEOFF" ||
    actionType === "EXPIRED_WRITEOFF" ||
    (actionType === "ADJUSTMENT" && direction === "deduct");

  const selectedBatch = React.useMemo(
    () => productBatches.find((b) => b.id === batchId) ?? null,
    [productBatches, batchId]
  );

  const isCreatingNewBatch = !isDeduct && !batchId;

  const qtyNum = Number(qty);
  const hasValidQty = qty !== "" && Number.isInteger(qtyNum) && qtyNum >= 1;
  const bottlesPerCase = Math.max(1, selectedProduct?.bottlesPerCase ?? 12);
  const absBottles = hasValidQty
    ? unit === "Case"
      ? qtyNum * bottlesPerCase
      : qtyNum
    : 0;
  const signedDelta = isDeduct ? -absBottles : absBottles;

  const productStock = React.useMemo(
    () => (selectedProduct ? getProductStock(selectedProduct.id) : null),
    [selectedProduct, getProductStock]
  );

  const batchAvailable = selectedBatch
    ? Math.max(0, selectedBatch.onHandBottles - selectedBatch.reservedBottles)
    : 0;

  const overDeductError =
    isDeduct && selectedBatch && hasValidQty && absBottles > batchAvailable
      ? `Cannot deduct ${absBottles} bottles from batch ${selectedBatch.batchNumber}. Only ${batchAvailable} unreserved bottles available (${selectedBatch.reservedBottles} reserved for orders).`
      : null;

  const handleSelectAction = (nextType: AdjustType) => {
    setError(null);
    setActionType(nextType);
    if (nextType === "PURCHASE_RECEIPT") {
      setDirection("add");
    } else if (
      nextType === "DAMAGED_WRITEOFF" ||
      nextType === "EXPIRED_WRITEOFF"
    ) {
      setDirection("deduct");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedProduct) {
      setError("Please select a beverage product.");
      return;
    }
    if (!hasValidQty) {
      setError("Please enter a valid whole quantity of at least 1.");
      return;
    }
    if (isDeduct && !batchId) {
      setError(
        "Please select the existing batch to deduct or write off stock from."
      );
      return;
    }
    if (overDeductError) {
      setError(overDeductError);
      return;
    }
    if (isCreatingNewBatch && !zone) {
      setError("Please select a warehouse zone for the new batch.");
      return;
    }
    if (!note.trim()) {
      setError("Please enter an audit note explaining this stock movement.");
      return;
    }

    const effectiveZone = (selectedBatch?.warehouseZone ??
      zone) as WarehouseZone;

    setSubmitting(true);
    const res = await onSubmit({
      productId: selectedProduct.id,
      batchId: batchId || undefined,
      warehouseZone: effectiveZone,
      type: actionType,
      deltaBottles: signedDelta,
      batchNumber: isCreatingNewBatch ? batchNumber.trim() || undefined : undefined,
      expiryDate: isCreatingNewBatch ? expiryDate || undefined : undefined,
      note: note.trim(),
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
  const beforeSplit = splitCasesAndBottles(beforeTotalBottles, bottlesPerCase);
  const afterSplit = splitCasesAndBottles(
    Math.max(0, afterTotalBottles),
    bottlesPerCase
  );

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
          1. Movement Type
        </Label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {ACTION_OPTIONS.map((opt) => {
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

        {actionType === "ADJUSTMENT" && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-medium text-slate-600">
              Adjustment Direction:
            </span>
            <button
              type="button"
              onClick={() => setDirection("add")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                direction === "add"
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Add Stock (+ Found)
            </button>
            <button
              type="button"
              onClick={() => setDirection("deduct")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                direction === "deduct"
                  ? "border-rose-600 bg-rose-50 text-rose-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <ArrowDownRight className="h-3.5 w-3.5" />
              Deduct Stock (- Shortage)
            </button>
          </div>
        )}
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
                  {p.name} ({p.brand} · {p.bottlesPerCase} btl/cs)
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="adj-batch">
              {isDeduct ? "Deduct From Batch *" : "Target Batch (Optional)"}
            </Label>
            <Select
              id="adj-batch"
              required={isDeduct}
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
                  : isDeduct
                    ? "Select batch to deduct from..."
                    : "+ Create New Batch"}
              </option>
              {productBatches.map((b) => {
                const avail = Math.max(0, b.onHandBottles - b.reservedBottles);
                return (
                  <option
                    key={b.id}
                    value={b.id}
                    disabled={isDeduct && avail <= 0}
                  >
                    {b.batchNumber} · Exp {b.expiryDate} ·{" "}
                    {b.onHandBottles} btl on hand ({avail} avail)
                  </option>
                );
              })}
            </Select>
            {isDeduct && selectedProduct && productBatches.length === 0 && (
              <p className="mt-1 text-[11px] font-medium text-rose-600">
                No inventory batches exist for this product to deduct from.
              </p>
            )}
          </div>

          {selectedBatch ? (
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="text-slate-600">
                Zone:{" "}
                <strong className="text-slate-900">
                  {selectedBatch.warehouseZone}
                </strong>{" "}
                · Exp{" "}
                <span className="font-mono">{selectedBatch.expiryDate}</span>
              </span>
              <span className="font-mono text-slate-700">
                On Hand: <strong>{selectedBatch.onHandBottles}</strong> ·
                Reserved: <strong>{selectedBatch.reservedBottles}</strong> ·
                Unreserved:{" "}
                <strong className="text-emerald-700">{batchAvailable}</strong>
              </span>
            </div>
          ) : (
            isCreatingNewBatch && (
              <>
                <div>
                  <Label htmlFor="adj-zone">Warehouse Zone *</Label>
                  <Select
                    id="adj-zone"
                    required
                    value={zone}
                    onChange={(e) => setZone(e.target.value)}
                  >
                    <option value="">Select warehouse zone...</option>
                    {ZONES.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </Select>
                </div>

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
            3. Quantity &amp; Audit Justification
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
                  ? `Cases (${bottlesPerCase} btl)`
                  : "Individual Bottles"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="adj-qty">
              Quantity ({unit === "Case" ? "Cases" : "Bottles"}) *
            </Label>
            <Input
              id="adj-qty"
              type="number"
              min={1}
              step={1}
              required
              value={qty}
              onChange={(e) => {
                setQty(e.target.value);
                setError(null);
              }}
              placeholder={unit === "Case" ? "e.g. 5" : "e.g. 12"}
            />
          </div>

          <div className="flex flex-col justify-end">
            <div
              className={cn(
                "rounded-lg border px-3 py-2 text-xs",
                overDeductError
                  ? "border-rose-300 bg-rose-50 text-rose-800"
                  : hasValidQty && selectedProduct
                    ? isDeduct
                      ? "border-amber-200 bg-amber-50/70 text-amber-900"
                      : "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                    : "border-slate-200 bg-slate-50 text-slate-500"
              )}
            >
              {overDeductError ? (
                <span>{overDeductError}</span>
              ) : selectedProduct && hasValidQty ? (
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Impact:{" "}
                    <span className="tabular-nums">
                      {signedDelta > 0 ? `+${signedDelta}` : signedDelta} bottles
                    </span>{" "}
                    ({qtyNum} {unit}
                    {qtyNum > 1 ? "s" : ""})
                  </p>
                  <p className="text-[11px] opacity-90">
                    Total Product Stock:{" "}
                    <strong>
                      {beforeSplit.fullCases} cs {beforeSplit.looseBottles} btl
                    </strong>{" "}
                    →{" "}
                    <strong>
                      {afterSplit.fullCases} cs {afterSplit.looseBottles} btl
                    </strong>{" "}
                    ({formatNumber(Math.max(0, afterTotalBottles))} btl)
                  </p>
                </div>
              ) : (
                <span>
                  Select product and quantity to preview bottle &amp; case stock
                  impact.
                </span>
              )}
            </div>
          </div>
        </div>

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
            (isDeduct && productBatches.length === 0)
          }
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowUpDown className="h-4 w-4" />
          )}
          {submitting ? "Posting Movement..." : "Post Stock Movement"}
        </Button>
      </div>
    </form>
  );
}
