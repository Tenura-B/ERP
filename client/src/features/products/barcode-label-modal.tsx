"use client";

import * as React from "react";
import { Printer } from "lucide-react";
import type { Product } from "@/types/erp";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { BarcodeSvg } from "@/components/ui/barcode-svg";
import { formatCurrency } from "@/lib/utils";

interface BarcodeLabelModalProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
}

export function BarcodeLabelModal({
  open,
  product,
  onClose,
}: BarcodeLabelModalProps) {
  const [copies, setCopies] = React.useState(6);
  const [showPrice, setShowPrice] = React.useState(true);
  const [showCaseConfig, setShowCaseConfig] = React.useState(true);

  if (!product) return null;

  const safeCopies = Math.min(60, Math.max(1, copies));

  return (
    <Modal
      open={open}
      onClose={onClose}
      printable={true}
      size="xl"
      title={`Print Product Labels — ${product.name}`}
      description="Printable warehouse & shelf labels containing product name, permanent SKU, and scannable barcode."
    >
      <div className="space-y-4">
        {/* Controls (hidden during print) */}
        <div className="no-print flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-28">
              <Label htmlFor="label-copies">Label Copies</Label>
              <Input
                id="label-copies"
                type="number"
                min={1}
                max={60}
                value={copies}
                onChange={(e) =>
                  setCopies(Math.min(60, Math.max(1, Number(e.target.value) || 1)))
                }
              />
            </div>

            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Show unit &amp; case price
            </label>

            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showCaseConfig}
                onChange={(e) => setShowCaseConfig(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Show pack size
            </label>
          </div>

          <Button type="button" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print {safeCopies} {safeCopies === 1 ? "Label" : "Labels"}
          </Button>
        </div>

        {/* Printable Label Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2 print:gap-2">
          {Array.from({ length: safeCopies }).map((_, index) => (
            <div
              key={index}
              className="break-inside-avoid rounded-lg border border-slate-300 bg-white p-3.5 text-slate-900 shadow-2xs print:shadow-none"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {product.brand} · {product.category}
                  </p>
                  <p className="truncate text-sm font-bold text-slate-900">
                    {product.name}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {product.variant}
                    {showCaseConfig ? ` · ${product.bottlesPerCase} btl/cs` : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-800">
                  {product.sku}
                </span>
              </div>

              <div className="mt-2.5 flex flex-col items-center rounded border border-slate-100 bg-white px-2 py-1.5">
                <BarcodeSvg value={product.barcode} height={42} className="h-14 w-full max-w-[240px]" />
              </div>

              {showPrice && (
                <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[11px] text-slate-700 tabular-nums">
                  <span>Retail: {formatCurrency(product.sellingPricePerBottle)} / btl</span>
                  <span className="font-semibold">
                    Case: {formatCurrency(product.wholesalePricePerCase)}
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
