"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { useErp } from "@/store/erp-store";
import { formatCurrency, localTodayIso } from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";

type RangeKey = "12M" | "30D" | "7D";

interface SeriesPoint {
  label: string;
  sublabel: string;
  current: number;
}

function addDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

function toIsoDate(date: Date): string {
  return localTodayIso(date);
}

export function SalesPerformanceChart() {
  const { state } = useErp();
  const [range, setRange] = React.useState<RangeKey>("12M");
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const gradId = React.useId();
  const todayIso = useLocalTodayIso();

  const data: SeriesPoint[] = React.useMemo(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
    if (!match) return [];
    const today = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));

    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const validOrders = state.orders
      .filter((o) => o.orderType === "Sales Order" && o.status !== "Cancelled")
      .map((o) => {
        const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
        if (linked?.status === "Voided") {
          return { orderDate: o.orderDate, netAmount: 0 };
        }
        const credit = linked ? linked.creditNoteAmount : 0;
        return {
          orderDate: o.orderDate,
          netAmount: Math.max(0, o.totalAmount - credit),
        };
      });

    const sumBetween = (startIso: string, endIso: string) =>
      validOrders
        .filter((o) => o.orderDate >= startIso && o.orderDate <= endIso)
        .reduce((s, o) => s + o.netAmount, 0);

    if (range === "7D") {
      return Array.from({ length: 7 }, (_, i) => {
        const curDate = addDays(today, i - 6);
        const curIso = toIsoDate(curDate);
        return {
          label: curDate.toLocaleDateString("en-US", { weekday: "short" }),
          sublabel: curDate.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          current: sumBetween(curIso, curIso),
        };
      });
    }

    if (range === "30D") {
      return Array.from({ length: 6 }, (_, i) => {
        const curEnd = addDays(today, (i - 5) * 5);
        const curStart = addDays(curEnd, -4);
        return {
          label: curStart.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          }),
          sublabel: `${curStart.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })} – ${curEnd.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}`,
          current: sumBetween(toIsoDate(curStart), toIsoDate(curEnd)),
        };
      });
    }

    // 12M monthly breakdown (Jan..Dec rolling 12 months ending current month)
    return Array.from({ length: 12 }, (_, i) => {
      const mOffset = i - 11;
      const curMonth = new Date(today.getFullYear(), today.getMonth() + mOffset, 1);
      const curStart = new Date(curMonth.getFullYear(), curMonth.getMonth(), 1);
      const curEnd = new Date(curMonth.getFullYear(), curMonth.getMonth() + 1, 0);
      return {
        label: curMonth.toLocaleDateString("en-US", { month: "short" }),
        sublabel: curMonth.toLocaleDateString("en-US", {
          month: "short",
          year: "numeric",
        }),
        current: sumBetween(toIsoDate(curStart), toIsoDate(curEnd)),
      };
    });
  }, [state.orders, state.invoices, range, todayIso]);

  const width = 680;
  const height = 250;
  const padLeft = 52;
  const padRight = 22;
  const padTop = 34;
  const padBottom = 30;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const rawMax = Math.max(...data.map((d) => d.current), 0);
  const maxVal = rawMax > 0 ? rawMax * 1.18 : 10000;

  const getX = (idx: number) =>
    padLeft +
    (data.length <= 1 ? chartW / 2 : (idx / (data.length - 1)) * chartW);
  const getY = (val: number) => padTop + chartH - (val / maxVal) * chartH;

  const currentPts = data.map(
    (d, i) => `${getX(i).toFixed(1)},${getY(d.current).toFixed(1)}`
  );
  const areaPts =
    data.length > 0
      ? `${getX(0).toFixed(1)},${padTop + chartH} ${currentPts.join(" ")} ${getX(data.length - 1).toFixed(1)},${padTop + chartH}`
      : "";

  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1];

  const formatTick = (val: number) => {
    if (val === 0) return "0";
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
    return `${Math.round(val)}`;
  };

  // Highlight hovered point, or default to the latest non-zero point like the reference callout
  const defaultFocusIdx = React.useMemo(() => {
    if (rawMax === 0) return null;
    for (let i = data.length - 1; i >= 0; i -= 1) {
      if (data[i].current > 0) return i;
    }
    return data.length > 0 ? data.length - 1 : null;
  }, [data, rawMax]);

  const activeIdx = hoveredIdx !== null ? hoveredIdx : defaultFocusIdx;
  const activePoint = activeIdx !== null ? data[activeIdx] : null;
  const activeX = activeIdx !== null ? getX(activeIdx) : 0;
  const activeY = activePoint ? getY(activePoint.current) : 0;

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="pb-2">
        <div>
          <CardTitle>Sales Report</CardTitle>
          <p className="mt-0.5 text-xs text-slate-500">
            Wholesale sales revenue computed from sales orders
          </p>
        </div>
        <Select
          aria-label="Select sales report timeframe"
          value={range}
          onChange={(e) => {
            setHoveredIdx(null);
            setRange(e.target.value as RangeKey);
          }}
          className="h-8 w-32 text-xs font-medium text-slate-700"
        >
          <option value="12M">Monthly</option>
          <option value="30D">Last 30 Days</option>
          <option value="7D">Weekly</option>
        </Select>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col justify-center">
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label="Sales report revenue chart"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#163b6b" stopOpacity="0.22" />
                <stop offset="75%" stopColor="#10b981" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#163b6b" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {ticks.map((t) => {
              const y = padTop + chartH - t * chartH;
              return (
                <g key={t}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#f1f5f9"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10.5"
                    fill="#94a3b8"
                  >
                    {formatTick(t * maxVal)}
                  </text>
                </g>
              );
            })}

            <polygon points={areaPts} fill={`url(#${gradId})`} />

            <polyline
              fill="none"
              stroke="#163b6b"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={currentPts.join(" ")}
            />

            {data.map((d, i) => {
              const x = getX(i);
              const sliceW = data.length > 1 ? chartW / (data.length - 1) : chartW;
              return (
                <g
                  key={`${d.label}-${i}`}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={x - sliceW / 2}
                    y={padTop}
                    width={sliceW}
                    height={chartH + 22}
                    fill="transparent"
                  />
                  <text
                    x={x}
                    y={height - 6}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight={activeIdx === i ? "600" : "400"}
                    fill={activeIdx === i ? "#163b6b" : "#64748b"}
                  >
                    {d.label}
                  </text>
                </g>
              );
            })}

            {activePoint && activeIdx !== null && (
              <g className="pointer-events-none">
                <circle
                  cx={activeX}
                  cy={activeY}
                  r={5}
                  fill="#163b6b"
                  stroke="#ffffff"
                  strokeWidth="2.2"
                />
              </g>
            )}
          </svg>

          {activePoint && activeIdx !== null && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-lg bg-[#163b6b] px-3 py-1.5 text-white shadow-md tabular-nums transition-all duration-150"
              style={{
                left: `${(activeX / width) * 100}%`,
                top: `${((activeY - 12) / height) * 100}%`,
              }}
            >
              <p className="text-[10px] text-slate-300 leading-tight">
                {activePoint.sublabel}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs font-bold leading-tight whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {formatCurrency(activePoint.current)}
              </p>
              <span className="absolute left-1/2 -bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 bg-[#163b6b]" />
            </div>
          )}

          {rawMax === 0 && (
            <p className="mt-2 text-center text-xs text-slate-400">
              No sales orders recorded yet. Create orders in Sales &amp; Orders to
              populate revenue trends.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
