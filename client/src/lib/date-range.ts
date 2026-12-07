export type DateRange = { from?: string; to?: string };

export type PeriodPreset =
  | "today"
  | "week"
  | "month"
  | "last_month"
  | "year"
  | "all"
  | "custom";

export const PERIOD_OPTIONS: { value: PeriodPreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "year", label: "This Year" },
  { value: "all", label: "All Time" },
  { value: "custom", label: "Custom" },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Resolve a preset into an inclusive YYYY-MM-DD range relative to `today`. */
export function resolvePeriod(
  preset: PeriodPreset,
  today: string,
  custom: DateRange = {}
): DateRange {
  if (!today) return {};
  const t = new Date(`${today}T00:00:00Z`);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "week": {
      const offset = (t.getUTCDay() + 6) % 7; // Monday start
      return { from: iso(new Date(t.getTime() - offset * 86400000)), to: today };
    }
    case "month":
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: today };
    case "last_month":
      return {
        from: iso(new Date(Date.UTC(y, m - 1, 1))),
        to: iso(new Date(Date.UTC(y, m, 0))),
      };
    case "year":
      return { from: `${y}-01-01`, to: today };
    case "custom":
      return custom;
    default:
      return {};
  }
}

export function inDateRange(date: string, range: DateRange): boolean {
  const d = date.slice(0, 10);
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
}
