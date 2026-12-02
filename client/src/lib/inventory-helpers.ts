import type { Product } from "@/types/erp";
import type { ProductStockSummary } from "@/store/erp-store";

export type StockUnitMode = "both" | "cases" | "bottles";

export interface CaseBottleSplit {
  fullCases: number;
  looseBottles: number;
  totalBottles: number;
  exactCases: number;
}

export interface BrandStockSummary {
  brand: string;
  brandColor: string;
  skuCount: number;
  onHandBottles: number;
  reservedBottles: number;
  availableBottles: number;
  fullCasesAvailable: number;
  looseBottlesAvailable: number;
  stockValue: number;
  lowStockCount: number;
}

export function splitCasesAndBottles(
  totalBottles: number,
  bottlesPerCase: number
): CaseBottleSplit {
  const safePerCase = Math.max(1, bottlesPerCase);
  const fullCases = Math.floor(totalBottles / safePerCase);
  const looseBottles = totalBottles % safePerCase;
  return {
    fullCases,
    looseBottles,
    totalBottles,
    exactCases: Number((totalBottles / safePerCase).toFixed(1)),
  };
}

export const DEFAULT_PRODUCT_CATEGORIES: readonly string[] = [
  "Carbonated Soft Drinks",
  "Ginger & Craft Sodas",
  "Bottled Water",
  "Fruit Juices & Nectars",
  "Energy & Sports Drinks",
];

const CUSTOM_CATEGORIES_KEY = "drinkflow_custom_categories";

export function loadCustomCategories(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_CATEGORIES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCustomCategory(
  category: string,
  existingCustom: string[] = []
): string[] {
  const clean = category.trim();
  if (!clean) return existingCustom;
  const seen = new Set(existingCustom.map((c) => c.toLowerCase()));
  if (seen.has(clean.toLowerCase())) return existingCustom;
  const next = [...existingCustom, clean];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return next;
}

export function getDistinctCategories(
  products: Product[],
  customCategories: string[] = []
): string[] {
  const seen = new Map<string, string>();
  for (const cat of [
    ...DEFAULT_PRODUCT_CATEGORIES,
    ...customCategories,
    ...products.map((p) => p.category),
  ]) {
    const trimmed = cat.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values());
}

export function getDistinctBrands(products: Product[]): string[] {
  return Array.from(new Set(products.map((p) => p.brand))).sort((a, b) =>
    a.localeCompare(b)
  );
}

export function getBrandStockSummaries(
  products: Product[],
  getProductStock: (productId: string) => ProductStockSummary
): BrandStockSummary[] {
  const map = new Map<string, BrandStockSummary>();

  for (const prod of products) {
    const stock = getProductStock(prod.id);
    const availCases = Math.floor(
      stock.availableBottles / Math.max(1, prod.bottlesPerCase)
    );
    const isLow = availCases <= prod.lowStockThresholdCases;

    const existing = map.get(prod.brand) ?? {
      brand: prod.brand,
      brandColor: prod.brandColor,
      skuCount: 0,
      onHandBottles: 0,
      reservedBottles: 0,
      availableBottles: 0,
      fullCasesAvailable: 0,
      looseBottlesAvailable: 0,
      stockValue: 0,
      lowStockCount: 0,
    };

    const split = splitCasesAndBottles(
      stock.availableBottles,
      prod.bottlesPerCase
    );
    existing.skuCount += 1;
    existing.onHandBottles += stock.onHandBottles;
    existing.reservedBottles += stock.reservedBottles;
    existing.availableBottles += stock.availableBottles;
    existing.fullCasesAvailable += split.fullCases;
    existing.looseBottlesAvailable += split.looseBottles;
    existing.stockValue += stock.stockValue;
    if (isLow) existing.lowStockCount += 1;

    map.set(prod.brand, existing);
  }

  return [...map.values()].sort(
    (a, b) => b.availableBottles - a.availableBottles
  );
}
