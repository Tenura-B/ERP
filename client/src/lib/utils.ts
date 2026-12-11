import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind class names cleanly without style conflicts. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Return local calendar date formatted as YYYY-MM-DD without UTC day shift. */
export function localTodayIso(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatCurrency(amount: number, currency = "LKR"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: Math.abs(abs % 1) < 0.005 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${currency} ${formatted}`;
}

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-US").format(safe);
}

function parseLocalDate(isoDate: string): Date | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (match) {
    const parsed = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3])
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const fallback = new Date(isoDate);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function formatDate(isoDate: string): string {
  if (!isoDate) return "—";
  const parsed = parseLocalDate(isoDate);
  if (!parsed) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

export function formatUnitsFromBottles(
  totalBottles: number,
  bottlesPerCase: number
): string {
  const safeBottles = Math.trunc(Number.isFinite(totalBottles) ? totalBottles : 0);
  const prefix = safeBottles < 0 ? "-" : "";
  const absBottles = Math.abs(safeBottles);
  const safePerCase =
    Number.isFinite(bottlesPerCase) && bottlesPerCase > 1
      ? Math.trunc(bottlesPerCase)
      : 1;

  if (safePerCase <= 1) return `${prefix}${formatNumber(absBottles)} ea`;
  const cases = Math.floor(absBottles / safePerCase);
  const remainder = absBottles % safePerCase;
  if (cases === 0) return `${prefix}${remainder} ea`;
  if (remainder === 0) return `${prefix}${formatNumber(cases)} cs`;
  return `${prefix}${formatNumber(cases)} cs + ${remainder} ea`;
}

export function daysUntil(isoDate: string, referenceIso = ""): number {
  if (!referenceIso) return 999;
  const target = parseLocalDate(isoDate);
  const ref = parseLocalDate(referenceIso);
  if (!target || !ref) return 999;
  return Math.ceil((target.getTime() - ref.getTime()) / (1000 * 60 * 60 * 24));
}

export const DEFAULT_PAYMENT_TERMS = [
  { label: "Cash", days: 0 },
  { label: "Net 7", days: 7 },
  { label: "Net 15", days: 15 },
  { label: "Net 30", days: 30 },
];

/** Payment terms the admin defined (falls back to the built-in list); keeps a customer's current term selectable. */
export function termOptions(
  terms?: { label: string; days: number }[],
  current?: string
) {
  const list = terms?.length ? terms : DEFAULT_PAYMENT_TERMS;
  return current && !list.some((t) => t.label === current)
    ? [...list, { label: current, days: 0 }]
    : list;
}
