"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type KpiTone = "emerald" | "blue" | "amber" | "purple" | "navy" | "rose";

const toneStyles: Record<
  KpiTone,
  { iconBg: string; iconText: string; stroke: string }
> = {
  emerald: {
    iconBg: "bg-emerald-50",
    iconText: "text-emerald-600",
    stroke: "#10b981",
  },
  blue: {
    iconBg: "bg-sky-50",
    iconText: "text-sky-600",
    stroke: "#0284c7",
  },
  amber: {
    iconBg: "bg-amber-50",
    iconText: "text-amber-600",
    stroke: "#f59e0b",
  },
  purple: {
    iconBg: "bg-violet-50",
    iconText: "text-violet-600",
    stroke: "#7c3aed",
  },
  navy: {
    iconBg: "bg-blue-50",
    iconText: "text-[#163b6b]",
    stroke: "#163b6b",
  },
  rose: {
    iconBg: "bg-rose-50",
    iconText: "text-rose-600",
    stroke: "#e11d48",
  },
};

interface KpiCardProps {
  title: string;
  value: string;
  sublabel?: string;
  sublabelTone?: "positive" | "negative" | "neutral";
  icon: LucideIcon;
  tone?: KpiTone;
  sparkline?: number[];
}

export function KpiCard({
  title,
  value,
  sublabel,
  sublabelTone = "neutral",
  icon: Icon,
  tone = "emerald",
  sparkline,
}: KpiCardProps) {
  const palette = toneStyles[tone];

  const points = React.useMemo(() => {
    if (!sparkline || sparkline.length < 2) return null;
    const min = Math.min(...sparkline);
    const max = Math.max(...sparkline);
    const range = max - min || 1;
    const width = 64;
    const height = 28;
    const pts = sparkline.map((v, idx) => {
      const x = (idx / (sparkline.length - 1)) * width;
      const y = height - ((v - min) / range) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      polyline: pts.join(" "),
      area: `0,${height} ${pts.join(" ")} ${width},${height}`,
      width,
      height,
    };
  }, [sparkline]);

  return (
    <Card className="p-4 sm:p-5 flex items-center justify-between gap-3">
      <div
        className={cn(
          "flex gap-3 min-w-0 flex-1",
          sublabel ? "items-start" : "items-center"
        )}
      >
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            palette.iconBg,
            palette.iconText
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-slate-500 leading-snug">{title}</p>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums break-words">
            {value}
          </p>
          {sublabel && (
            <p
              className={cn(
                "mt-1 text-[11px] font-medium leading-snug break-words",
                sublabelTone === "positive" && "text-emerald-600",
                sublabelTone === "negative" && "text-rose-600",
                sublabelTone === "neutral" && "text-slate-500"
              )}
            >
              {sublabel}
            </p>
          )}
        </div>
      </div>
      {points && (
        <svg
          width={points.width}
          height={points.height}
          viewBox={`0 0 ${points.width} ${points.height}`}
          className="shrink-0 hidden sm:block"
          aria-hidden="true"
        >
          <polygon points={points.area} fill={palette.stroke} fillOpacity="0.12" />
          <polyline
            fill="none"
            stroke={palette.stroke}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points.polyline}
          />
        </svg>
      )}
    </Card>
  );
}
