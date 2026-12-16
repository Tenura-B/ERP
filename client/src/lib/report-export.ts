/**
 * Report helpers: period presets, grouping buckets and a real .xlsx exporter.
 * All date maths is on "YYYY-MM-DD" strings (UTC) so it never shifts with timezone.
 */

export type PeriodPreset = "today" | "week" | "month" | "year" | "all" | "custom";
export type Grouping = "day" | "week" | "month" | "year";

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Monday of the week containing `iso`. */
export function weekStart(iso: string): string {
  const d = parse(iso);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - dow);
  return toIso(d);
}

export function periodRange(preset: PeriodPreset, today: string): { from: string; to: string } {
  if (!today) return { from: "", to: "" };
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "week": {
      const from = weekStart(today);
      const end = parse(from);
      end.setUTCDate(end.getUTCDate() + 6);
      return { from, to: toIso(end) };
    }
    case "month": {
      const y = Number(today.slice(0, 4));
      const m = Number(today.slice(5, 7));
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${pad(last)}` };
    }
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    default:
      return { from: "", to: "" };
  }
}

export function bucketKey(date: string, grouping: Grouping): string {
  if (grouping === "day") return date;
  if (grouping === "week") return weekStart(date);
  if (grouping === "month") return date.slice(0, 7);
  return date.slice(0, 4);
}

export function bucketLabel(key: string, grouping: Grouping): string {
  if (grouping === "week") return `Week of ${key}`;
  return key;
}

export function inRange(date: string | null | undefined, from: string, to: string): boolean {
  if (!date) return !from && !to;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

// ─── Excel export ────────────────────────────────────────────────────────

export interface SheetColumn {
  header: string;
  key: string;
  width?: number;
  /** "money" = LKR #,##0.00 · "int" = #,##0 · "text" (default) */
  type?: "money" | "int" | "text";
  /** Sum this column in a totals row. */
  total?: boolean;
}

export interface SheetSpec {
  name: string;
  columns: SheetColumn[];
  rows: object[];
  title?: string;
}

const MONEY_FMT = '#,##0.00;[Red]-#,##0.00';
const INT_FMT = "#,##0";

export async function exportWorkbook(opts: {
  filename: string;
  /** Rows for the Summary sheet: label / value pairs (period, filters, headline totals). */
  summary: [string, string | number][];
  summaryTitle: string;
  sheets: SheetSpec[];
}): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Samsons Distributing OS";
  wb.created = new Date();

  const HEAD_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF163B6B" } } as const;
  const TOTAL_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } } as const;

  // Summary sheet
  const sum = wb.addWorksheet("Summary");
  sum.columns = [{ width: 34 }, { width: 40 }];
  const t = sum.addRow([opts.summaryTitle]);
  t.font = { bold: true, size: 14 };
  sum.addRow([]);
  for (const [label, value] of opts.summary) {
    const r = sum.addRow([label, value]);
    r.getCell(1).font = { bold: true };
    if (typeof value === "number") {
      r.getCell(2).numFmt = MONEY_FMT;
      r.getCell(2).alignment = { horizontal: "left" };
    }
  }

  for (const spec of opts.sheets) {
    const ws = wb.addWorksheet(spec.name.slice(0, 31));
    ws.columns = spec.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? Math.max(12, c.header.length + 4),
    }));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = HEAD_FILL;
    head.alignment = { vertical: "middle" };
    head.height = 22;
    ws.views = [{ state: "frozen", ySplit: 1 }];

    for (const row of spec.rows) ws.addRow(row);

    spec.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      if (c.type === "money") col.numFmt = MONEY_FMT;
      else if (c.type === "int") col.numFmt = INT_FMT;
      if (c.type === "money" || c.type === "int") col.alignment = { horizontal: "right" };
    });

    if (spec.rows.length && spec.columns.some((c) => c.total)) {
      const totals: Record<string, string | number> = {};
      spec.columns.forEach((c, i) => {
        if (i === 0) totals[c.key] = "TOTAL";
        if (c.total) totals[c.key] = spec.rows.reduce((a, r) => a + (Number((r as Record<string, unknown>)[c.key]) || 0), 0);
      });
      const tr = ws.addRow(totals);
      tr.font = { bold: true };
      tr.fill = TOTAL_FILL;
      tr.border = { top: { style: "thin", color: { argb: "FF94A3B8" } } };
    }
    if (spec.rows.length) {
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: spec.columns.length } };
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = opts.filename;
  a.click();
  URL.revokeObjectURL(url);
}
