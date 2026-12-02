"use client";

import * as React from "react";
import { formatCurrency, formatNumber } from "@/lib/utils";

export interface TopProductSlice {
  id: string;
  name: string;
  units: number;
  revenue: number;
}

// DrinkFlow ERP brand palette (navy, emerald, blue, sky, slate)
const PIE_PALETTE = [
  "#163b6b",
  "#10b981",
  "#2563eb",
  "#38bdf8",
  "#94a3b8",
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildWedgePath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.99) {
    return [
      `M ${cx} ${cy - r}`,
      `A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r}`,
      "Z",
    ].join(" ");
  }
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = sweep > 180 ? 1 : 0;
  return [
    `M ${cx} ${cy}`,
    `L ${start.x.toFixed(2)} ${start.y.toFixed(2)}`,
    `A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function TopProductsPieChart({ items }: { items: TopProductSlice[] }) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);

  const totalRevenue = items.reduce((sum, item) => sum + item.revenue, 0);

  if (items.length === 0 || totalRevenue <= 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
        No sales orders recorded for this period yet.
      </div>
    );
  }

  const slices = items.map((item, idx) => {
    const priorRevenue = items
      .slice(0, idx)
      .reduce((sum, prev) => sum + prev.revenue, 0);
    const pct = Math.round((item.revenue / totalRevenue) * 100);
    const startAngle = (priorRevenue / totalRevenue) * 360;
    const sweep = (item.revenue / totalRevenue) * 360;
    const endAngle = startAngle + sweep;
    return {
      ...item,
      pct,
      color: PIE_PALETTE[idx % PIE_PALETTE.length],
      path: buildWedgePath(90, 90, 76, startAngle, endAngle),
    };
  });

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="relative mx-auto flex h-48 w-48 items-center justify-center">
        <svg
          viewBox="0 0 180 180"
          className="h-full w-full overflow-visible"
          role="img"
          aria-label="Top revenue products pie chart"
        >
          {slices.map((slice, idx) => {
            const isHovered = hoveredIdx === idx;
            return (
              <path
                key={slice.id}
                d={slice.path}
                fill={slice.color}
                stroke="#ffffff"
                strokeWidth="1.5"
                opacity={hoveredIdx === null || isHovered ? 1 : 0.72}
                transform={isHovered ? "scale(1.03)" : undefined}
                style={{ transformOrigin: "90px 90px" }}
                className="transition-all duration-150 cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}
        </svg>

        {activeSlice && (
          <div className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#163b6b] px-2.5 py-1.5 text-[11px] text-white shadow-md tabular-nums">
            <p className="font-semibold">{activeSlice.name}</p>
            <p className="text-slate-200">
              {formatCurrency(activeSlice.revenue)} · {formatNumber(activeSlice.units)} btl
            </p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-1">
        {slices.map((slice, idx) => (
          <div
            key={slice.id}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="flex items-center gap-2 text-xs cursor-pointer rounded-md px-1 py-0.5 hover:bg-slate-50"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: slice.color }}
            />
            <span className="truncate text-slate-600">{slice.name}</span>
            <span className="ml-auto shrink-0 font-semibold text-slate-900 tabular-nums">
              {slice.pct}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
