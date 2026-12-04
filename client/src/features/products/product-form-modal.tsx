"use client";

import * as React from "react";
import {
  AlertCircle,
  Boxes,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  Package,
  Plus,
  Sparkles,
  Tag,
} from "lucide-react";
import type { Customer, Product, WarehouseZone } from "@/types/erp";
import type { ActionResult, SaveProductInput } from "@/store/erp-store";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { cn, formatCurrency } from "@/lib/utils";

const BRAND_COLOR_PRESETS = [
  "#163b6b",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#0284c7",
  "#7c3aed",
  "#334155",
];

interface ProductFormState {
  id?: string;
  sku: string;
  name: string;
  brand: string;
  category: string;
  variant: string;
  bottlesPerPack: string;
  bottlesPerCarton: string;
  bottlesPerCase: string;
  purchasePricePerBottle: string;
  sellingPricePerBottle: string;
  packPrice: string;
  cartonPrice: string;
  wholesalePricePerCase: string;
  lowStockThresholdCases: string;
  openingCases: string;
  openingZone: WarehouseZone;
  openingExpiryDate: string;
  brandColor: string;
  active: boolean;
  specialCustomerId: string;
  specialCasePrice: string;
}

function buildInitialForm(product: Product | null): ProductFormState {
  if (!product) {
    return {
      sku: "",
      name: "",
      brand: "",
      category: "",
      variant: "",
      bottlesPerPack: "6",
      bottlesPerCarton: "12",
      bottlesPerCase: "",
      purchasePricePerBottle: "",
      sellingPricePerBottle: "",
      packPrice: "",
      cartonPrice: "",
      wholesalePricePerCase: "",
      lowStockThresholdCases: "",
      openingCases: "",
      openingZone: "Ambient High-Bay",
      openingExpiryDate: "",
      brandColor: "#163b6b",
      active: true,
      specialCustomerId: "",
      specialCasePrice: "",
    };
  }

  const firstOverride = Object.entries(product.customerPrices ?? {})[0];
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    brand: product.brand,
    category: product.category,
    variant: product.variant,
    bottlesPerPack: String(product.bottlesPerPack ?? 6),
    bottlesPerCarton: String(product.bottlesPerCarton ?? 12),
    bottlesPerCase: String(product.bottlesPerCase),
    purchasePricePerBottle: String(product.purchasePricePerBottle),
    sellingPricePerBottle: String(product.sellingPricePerBottle),
    packPrice:
      product.packPrice !== null && product.packPrice !== undefined
        ? String(product.packPrice)
        : "",
    cartonPrice:
      product.cartonPrice !== null && product.cartonPrice !== undefined
        ? String(product.cartonPrice)
        : "",
    wholesalePricePerCase: String(product.wholesalePricePerCase),
    lowStockThresholdCases: String(product.lowStockThresholdCases),
    openingCases: "",
    openingZone: "Ambient High-Bay",
    openingExpiryDate: "",
    brandColor: product.brandColor || "#163b6b",
    active: product.active,
    specialCustomerId: firstOverride?.[0] ?? "",
    specialCasePrice: firstOverride ? String(firstOverride[1]) : "",
  };
}

interface ProductFormModalProps {
  open: boolean;
  initialProduct: Product | null;
  categories: string[];
  existingBrands: string[];
  customers: Customer[];
  onAddCategory: (category: string) => void;
  onClose: () => void;
  onSave: (product: SaveProductInput) => Promise<ActionResult<Product>>;
  onSaved: (message: string, product?: Product) => void;
}

export function ProductFormModal({
  open,
  initialProduct,
  categories,
  existingBrands,
  customers,
  onAddCategory,
  onClose,
  onSave,
  onSaved,
}: ProductFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={initialProduct ? "Edit Beverage Product" : "Add Beverage Product"}
      description={
        initialProduct
          ? "Update product metadata, pack configuration, and pricing tiers. SKU remains permanent."
          : "Enter beverage product details. A unique permanent SKU is automatically assigned by the backend."
      }
    >
      {open && (
        <ProductFormContent
          key={initialProduct?.id ?? "new-product"}
          initialProduct={initialProduct}
          categories={categories}
          existingBrands={existingBrands}
          customers={customers}
          onAddCategory={onAddCategory}
          onClose={onClose}
          onSave={onSave}
          onSaved={onSaved}
        />
      )}
    </Modal>
  );
}

const SKU_BRAND_ALIASES: Record<string, string> = {
  COCACOLA: "COKE",
  COCA: "COKE",
  COKE: "COKE",
  SPRITE: "SPRT",
};

function skuFormatPreview(brand: string, name: string, variant: string): string {
  const source = brand.trim() || name.trim();
  const normalizedFull = source.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const firstWord = source
    .split(/[\s-]+/)[0]
    ?.toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const brandCode =
    SKU_BRAND_ALIASES[normalizedFull] ||
    (firstWord ? SKU_BRAND_ALIASES[firstWord] : undefined) ||
    (firstWord || normalizedFull || "BRAND").slice(0, 4);

  const text = `${variant} ${name}`;
  const match = /(\d+(?:\.\d+)?)\s*(ml|ltr|litres|litre|cl|l)\b/i.exec(text);
  let volumeCode = "SIZE";
  if (match) {
    const numeric = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(numeric) && numeric > 0) {
      volumeCode =
        unit === "ml"
          ? String(Math.round(numeric))
          : unit === "cl"
            ? String(Math.round(numeric * 10))
            : String(Math.round(numeric * 1000));
    }
  } else {
    const fallbackDigits = /\d+/.exec(text);
    if (fallbackDigits) volumeCode = fallbackDigits[0];
  }

  return `BEV-${brandCode || "BRAND"}-${volumeCode}`;
}

function ProductFormContent({
  initialProduct,
  categories,
  existingBrands,
  customers,
  onAddCategory,
  onClose,
  onSave,
  onSaved,
}: Omit<ProductFormModalProps, "open">) {
  const [form, setForm] = React.useState<ProductFormState>(() =>
    buildInitialForm(initialProduct)
  );
  const [creatingCategory, setCreatingCategory] = React.useState(false);
  const [newCategoryName, setNewCategoryName] = React.useState("");
  const [categoryError, setCategoryError] = React.useState<string | null>(null);
  const [showCustomerPricing, setShowCustomerPricing] = React.useState(
    () => Boolean(initialProduct && Object.keys(initialProduct.customerPrices ?? {}).length > 0)
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const bottlesPerCaseNum = Number(form.bottlesPerCase);
  const costNum = Number(form.purchasePricePerBottle);
  const sellNum = Number(form.sellingPricePerBottle);
  const casePriceNum = Number(form.wholesalePricePerCase);

  const hasValidCost =
    form.purchasePricePerBottle !== "" && Number.isFinite(costNum) && costNum >= 0;
  const hasValidSell =
    form.sellingPricePerBottle !== "" && Number.isFinite(sellNum) && sellNum >= 0;
  const hasValidCaseQty =
    form.bottlesPerCase !== "" && Number.isFinite(bottlesPerCaseNum) && bottlesPerCaseNum >= 1;
  const hasValidCasePrice =
    form.wholesalePricePerCase !== "" && Number.isFinite(casePriceNum) && casePriceNum >= 0;

  const caseCost =
    hasValidCost && hasValidCaseQty ? costNum * bottlesPerCaseNum : null;
  const bottleMarginPct =
    hasValidCost && hasValidSell && sellNum > 0
      ? ((sellNum - costNum) / sellNum) * 100
      : null;
  const wholesaleMarginPct =
    caseCost !== null && hasValidCasePrice && casePriceNum > 0
      ? ((casePriceNum - caseCost) / casePriceNum) * 100
      : null;
  const effectivePerBottleWholesale =
    hasValidCasePrice && hasValidCaseQty ? casePriceNum / bottlesPerCaseNum : null;

  const handleConfirmNewCategory = () => {
    const clean = newCategoryName.trim();
    if (!clean) {
      setCategoryError("Enter a category name.");
      return;
    }
    if (clean.length < 2) {
      setCategoryError("Category name must be at least 2 characters.");
      return;
    }
    onAddCategory(clean);
    setForm((prev) => ({ ...prev, category: clean }));
    setNewCategoryName("");
    setCategoryError(null);
    setCreatingCategory(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!form.category.trim()) {
      setSubmitError("Please select an existing category or create a new one.");
      return;
    }
    if (!Number.isInteger(bottlesPerCaseNum) || bottlesPerCaseNum < 1) {
      setSubmitError("Bottles per case must be a whole number of at least 1.");
      return;
    }
    const lowThresholdNum = Number(form.lowStockThresholdCases);
    if (
      form.lowStockThresholdCases === "" ||
      !Number.isInteger(lowThresholdNum) ||
      lowThresholdNum < 0
    ) {
      setSubmitError("Low stock alert threshold must be 0 or more cases.");
      return;
    }
    if (!hasValidCost || !hasValidSell || !hasValidCasePrice) {
      setSubmitError("Please enter valid numeric pricing values.");
      return;
    }

    const openingCasesNum =
      form.openingCases.trim() === "" ? 0 : Number(form.openingCases);
    if (!Number.isInteger(openingCasesNum) || openingCasesNum < 0) {
      setSubmitError("Opening stock cases must be a whole number of 0 or more.");
      return;
    }

    const customerPrices: Record<string, number> = {};
    if (form.specialCustomerId && Number(form.specialCasePrice) > 0) {
      customerPrices[form.specialCustomerId] = Number(form.specialCasePrice);
    }

    const bottlesPerPackNum = Math.max(1, Math.trunc(Number(form.bottlesPerPack) || 6));
    const bottlesPerCartonNum = Math.max(
      1,
      Math.trunc(Number(form.bottlesPerCarton) || 12)
    );
    const packPriceVal =
      form.packPrice.trim() !== "" && Number(form.packPrice) >= 0
        ? Number(form.packPrice)
        : null;
    const cartonPriceVal =
      form.cartonPrice.trim() !== "" && Number(form.cartonPrice) >= 0
        ? Number(form.cartonPrice)
        : null;

    setSubmitting(true);
    const res = await onSave({
      id: form.id,
      sku: form.id ? form.sku.trim() : undefined,
      name: form.name.trim(),
      brand: form.brand.trim(),
      category: form.category.trim(),
      variant: form.variant.trim(),
      bottlesPerPack: bottlesPerPackNum,
      bottlesPerCarton: bottlesPerCartonNum,
      bottlesPerCase: bottlesPerCaseNum,
      purchasePricePerBottle: costNum,
      sellingPricePerBottle: sellNum,
      packPrice: packPriceVal,
      cartonPrice: cartonPriceVal,
      wholesalePricePerCase: casePriceNum,
      lowStockThresholdCases: lowThresholdNum,
      brandColor: form.brandColor || "#163b6b",
      active: form.active,
      customerPrices,
      ...(!form.id && openingCasesNum > 0
        ? {
            openingCases: openingCasesNum,
            openingZone: form.openingZone,
            openingExpiryDate: form.openingExpiryDate.trim() || undefined,
          }
        : {}),
    });
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.message || "Could not save product.");
      return;
    }

    onSaved(res.message, res.data);
    onClose();
  };

  const previewInitials =
    form.brand.trim().slice(0, 2).toUpperCase() ||
    form.name.trim().slice(0, 2).toUpperCase() ||
    "DF";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Live Preview Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/75 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-xs"
            style={{ backgroundColor: form.brandColor }}
          >
            {previewInitials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {form.name.trim() || "New Beverage SKU"}
            </p>
            <p className="truncate text-xs text-slate-500">
              {[
                form.brand.trim() || "Brand",
                form.variant.trim() || "Pack variant",
                form.category || "Category not selected",
              ].join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasValidCaseQty && (
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700">
              1 case = {bottlesPerCaseNum} ea
            </span>
          )}
          <span
            className={cn(
              "rounded-md px-2 py-1 text-[11px] font-semibold",
              form.active
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "bg-slate-200 text-slate-600"
            )}
          >
            {form.active ? "Active" : "Inactive"}
          </span>
        </div>
      </div>

      {/* Section 1: Product Identity & Category */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
          <Package className="h-4 w-4 text-[#163b6b]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            Product Identity &amp; Category
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="prod-name">Product Name *</Label>
            <Input
              id="prod-name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Coca-Cola 1.5L PET"
            />
          </div>

          <div>
            <Label htmlFor="prod-brand">Brand *</Label>
            <Input
              id="prod-brand"
              required
              list="drinkflow-brand-options"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              placeholder="e.g. Coca-Cola, Fanta, Sprite"
            />
            <datalist id="drinkflow-brand-options">
              {existingBrands.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-2">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Label htmlFor="prod-category" className="mb-0">
                Beverage Category *
              </Label>
              {!creatingCategory && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryError(null);
                    setCreatingCategory(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-[#163b6b] hover:bg-blue-50 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  New Category
                </button>
              )}
            </div>

            {creatingCategory ? (
              <div className="space-y-1.5 rounded-lg border border-blue-200 bg-blue-50/50 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    autoFocus
                    value={newCategoryName}
                    onChange={(e) => {
                      setNewCategoryName(e.target.value);
                      if (categoryError) setCategoryError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleConfirmNewCategory();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setCreatingCategory(false);
                        setCategoryError(null);
                      }
                    }}
                    placeholder="Enter new category name (e.g. Sparkling Tea)"
                    className="flex-1 min-w-[200px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleConfirmNewCategory}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Add Category
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCreatingCategory(false);
                      setNewCategoryName("");
                      setCategoryError(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                {categoryError && (
                  <p className="text-[11px] font-medium text-rose-600">
                    {categoryError}
                  </p>
                )}
              </div>
            ) : (
              <Select
                id="prod-category"
                required
                value={form.category}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__create__") {
                    setCategoryError(null);
                    setCreatingCategory(true);
                    return;
                  }
                  setForm({ ...form, category: val });
                }}
              >
                <option value="">Select category...</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__create__">+ Create new category...</option>
              </Select>
            )}
          </div>

          <div>
            <Label htmlFor="prod-variant">Variant / Pack Size *</Label>
            <Input
              id="prod-variant"
              required
              value={form.variant}
              onChange={(e) => setForm({ ...form, variant: e.target.value })}
              placeholder="e.g. 1.5L PET Bottle, 330ml Can"
            />
          </div>

          <div>
            <Label>Brand Badge Color</Label>
            <div className="flex h-9 items-center gap-2">
              {BRAND_COLOR_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Select color ${hex}`}
                  onClick={() => setForm({ ...form, brandColor: hex })}
                  className={cn(
                    "h-6 w-6 rounded-full border-2 transition cursor-pointer",
                    form.brandColor.toLowerCase() === hex
                      ? "border-slate-900 scale-110"
                      : "border-transparent hover:scale-105"
                  )}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                aria-label="Custom brand color"
                value={form.brandColor}
                onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
                className="h-7 w-7 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Label htmlFor="prod-sku" className="mb-0">
                Permanent SKU
              </Label>
              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                {form.id ? (
                  <>
                    <Lock className="h-2.5 w-2.5" />
                    Permanent
                  </>
                ) : (
                  <>
                    <Sparkles className="h-2.5 w-2.5 text-[#163b6b]" />
                    Auto-generated
                  </>
                )}
              </span>
            </div>
            <Input
              id="prod-sku"
              readOnly
              tabIndex={-1}
              value={
                form.id
                  ? form.sku
                  : skuFormatPreview(form.brand, form.name, form.variant)
              }
              className="bg-slate-50 font-mono text-slate-600 cursor-default"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {form.id
                ? "Original SKU is retained permanently across all purchases and sales."
                : "Generated uniquely by the backend on save from Brand + Pack Size (auto-suffixed if a collision exists)."}
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Packaging & Inventory Rules */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
          <Boxes className="h-4 w-4 text-[#163b6b]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            Packaging &amp; Inventory Rules
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="prod-bottles-per-case">Units per Case *</Label>
            <Input
              id="prod-bottles-per-case"
              type="number"
              min={1}
              step={1}
              required
              value={form.bottlesPerCase}
              onChange={(e) =>
                setForm({ ...form, bottlesPerCase: e.target.value })
              }
              placeholder="e.g. 12"
            />
          </div>

          <div>
            <Label htmlFor="prod-bottles-per-carton">Units per Carton</Label>
            <Input
              id="prod-bottles-per-carton"
              type="number"
              min={1}
              step={1}
              value={form.bottlesPerCarton}
              onChange={(e) =>
                setForm({ ...form, bottlesPerCarton: e.target.value })
              }
              placeholder="e.g. 12"
            />
          </div>

          <div>
            <Label htmlFor="prod-bottles-per-pack">Units per Pack</Label>
            <Input
              id="prod-bottles-per-pack"
              type="number"
              min={1}
              step={1}
              value={form.bottlesPerPack}
              onChange={(e) =>
                setForm({ ...form, bottlesPerPack: e.target.value })
              }
              placeholder="e.g. 6"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="prod-low-stock">Low Stock Alert (Cases) *</Label>
            <Input
              id="prod-low-stock"
              type="number"
              min={0}
              step={1}
              required
              value={form.lowStockThresholdCases}
              onChange={(e) =>
                setForm({ ...form, lowStockThresholdCases: e.target.value })
              }
              placeholder="e.g. 25"
            />
          </div>

          <div>
            <Label htmlFor="prod-status">Catalog Status</Label>
            <Select
              id="prod-status"
              value={form.active ? "active" : "inactive"}
              onChange={(e) =>
                setForm({ ...form, active: e.target.value === "active" })
              }
            >
              <option value="active">Active (Sellable)</option>
              <option value="inactive">Inactive (Archived)</option>
            </Select>
          </div>
        </div>

        {!form.id && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-3.5 sm:grid-cols-3">
            <div>
              <Label htmlFor="prod-opening-cases">Opening Stock (Cases)</Label>
              <Input
                id="prod-opening-cases"
                type="number"
                min={0}
                step={1}
                value={form.openingCases}
                onChange={(e) =>
                  setForm({ ...form, openingCases: e.target.value })
                }
                placeholder="e.g. 50 (optional)"
              />
              {Number(form.openingCases) > 0 && hasValidCaseQty && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700 tabular-nums">
                  Adds {Number(form.openingCases) * bottlesPerCaseNum} bottles to
                  inventory
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="prod-opening-zone">Storage Zone</Label>
              <Select
                id="prod-opening-zone"
                disabled={!(Number(form.openingCases) > 0)}
                value={form.openingZone}
                onChange={(e) =>
                  setForm({
                    ...form,
                    openingZone: e.target.value as WarehouseZone,
                  })
                }
              >
                <option value="Ambient High-Bay">Ambient High-Bay</option>
                <option value="Chilled Beverage Bay">Chilled Beverage Bay</option>
                <option value="Water & Juice Rack">Water &amp; Juice Rack</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="prod-opening-expiry">Batch Expiry Date</Label>
              <Input
                id="prod-opening-expiry"
                type="date"
                disabled={!(Number(form.openingCases) > 0)}
                value={form.openingExpiryDate}
                onChange={(e) =>
                  setForm({ ...form, openingExpiryDate: e.target.value })
                }
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Optional (defaults to +180 days)
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Pricing & Margins */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#163b6b]" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Pricing &amp; Margins
            </h3>
          </div>
          {hasValidSell && hasValidCaseQty && (
            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  wholesalePricePerCase: String(
                    Math.round(sellNum * bottlesPerCaseNum)
                  ),
                }))
              }
              className="text-[11px] font-medium text-[#163b6b] hover:underline cursor-pointer"
            >
              Calculate Case Price ({bottlesPerCaseNum} × {sellNum})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="prod-cost">Purchase Cost / Bottle (LKR) *</Label>
            <Input
              id="prod-cost"
              type="number"
              min={0}
              step="0.01"
              required
              value={form.purchasePricePerBottle}
              onChange={(e) =>
                setForm({ ...form, purchasePricePerBottle: e.target.value })
              }
              placeholder="e.g. 250"
            />
          </div>

          <div>
            <Label htmlFor="prod-sell">Selling Price / Bottle (LKR) *</Label>
            <Input
              id="prod-sell"
              type="number"
              min={0}
              step="0.01"
              required
              value={form.sellingPricePerBottle}
              onChange={(e) =>
                setForm({ ...form, sellingPricePerBottle: e.target.value })
              }
              placeholder="e.g. 320"
            />
          </div>

          <div>
            <Label htmlFor="prod-wholesale">Wholesale Case Price (LKR) *</Label>
            <Input
              id="prod-wholesale"
              type="number"
              min={0}
              step="0.01"
              required
              value={form.wholesalePricePerCase}
              onChange={(e) =>
                setForm({ ...form, wholesalePricePerCase: e.target.value })
              }
              placeholder="e.g. 3600"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="prod-pack-price">Pack Price (LKR, optional)</Label>
            <Input
              id="prod-pack-price"
              type="number"
              min={0}
              step="0.01"
              value={form.packPrice}
              onChange={(e) =>
                setForm({ ...form, packPrice: e.target.value })
              }
              placeholder="Auto-calculated from unit price if blank"
            />
          </div>
          <div>
            <Label htmlFor="prod-carton-price">Carton Price (LKR, optional)</Label>
            <Input
              id="prod-carton-price"
              type="number"
              min={0}
              step="0.01"
              value={form.cartonPrice}
              onChange={(e) =>
                setForm({ ...form, cartonPrice: e.target.value })
              }
              placeholder="Auto-calculated from case price if blank"
            />
          </div>
        </div>

        {(caseCost !== null ||
          bottleMarginPct !== null ||
          wholesaleMarginPct !== null) && (
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs sm:grid-cols-3">
            <div>
              <span className="text-slate-500">Est. Case Cost: </span>
              <span className="font-semibold text-slate-800 tabular-nums">
                {caseCost !== null ? formatCurrency(caseCost) : "—"}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Bottle Margin: </span>
              {bottleMarginPct !== null ? (
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    bottleMarginPct >= 0 ? "text-emerald-700" : "text-rose-600"
                  )}
                >
                  {bottleMarginPct.toFixed(1)}% (
                  {formatCurrency(sellNum - costNum)}/ea)
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
            <div>
              <span className="text-slate-500">Case Margin: </span>
              {wholesaleMarginPct !== null ? (
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    wholesaleMarginPct >= 0
                      ? "text-emerald-700"
                      : "text-rose-600"
                  )}
                >
                  {wholesaleMarginPct.toFixed(1)}% (
                  {effectivePerBottleWholesale !== null
                    ? `${formatCurrency(effectivePerBottleWholesale)}/ea`
                    : ""}
                  )
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>
        )}

        {/* Collapsible Customer-Specific Pricing */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowCustomerPricing((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <Tag className="h-3.5 w-3.5 text-slate-400" />
            Optional Customer-Specific Case Pricing
            {showCustomerPricing ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showCustomerPricing && (
            <div className="mt-2.5 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="prod-special-cust">Customer Account</Label>
                <Select
                  id="prod-special-cust"
                  value={form.specialCustomerId}
                  onChange={(e) =>
                    setForm({ ...form, specialCustomerId: e.target.value })
                  }
                >
                  <option value="">None</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.category})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="prod-special-price">Special Case Price (LKR)</Label>
                <Input
                  id="prod-special-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.specialCasePrice}
                  onChange={(e) =>
                    setForm({ ...form, specialCasePrice: e.target.value })
                  }
                  placeholder="Enter negotiated case rate"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting
            ? "Saving..."
            : form.id
              ? "Save Changes"
              : "Create Product"}
        </Button>
      </div>
    </form>
  );
}
