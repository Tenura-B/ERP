"use client";

interface DeliveryDonutChartProps {
  onTime: number;
  delayed: number;
  failed: number;
}

export function DeliveryDonutChart({
  onTime,
  delayed,
  failed,
}: DeliveryDonutChartProps) {
  const rawTotal = onTime + delayed + failed;
  const total = rawTotal || 1;
  const pct = rawTotal === 0 ? 0 : Math.round((onTime / rawTotal) * 100);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const onTimeLen = (onTime / total) * circumference;
  const delayedLen = (delayed / total) * circumference;
  const failedLen = (failed / total) * circumference;

  return (
    <div className="flex items-center gap-5">
      <div className="relative h-28 w-28 shrink-0">
        <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
          <circle
            cx="55"
            cy="55"
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="12"
          />
          {onTime > 0 && (
            <circle
              cx="55"
              cy="55"
              r={radius}
              fill="none"
              stroke="#10b981"
              strokeWidth="12"
              strokeDasharray={`${onTimeLen} ${circumference}`}
            />
          )}
          {delayed > 0 && (
            <circle
              cx="55"
              cy="55"
              r={radius}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="12"
              strokeDasharray={`${delayedLen} ${circumference}`}
              strokeDashoffset={-onTimeLen}
            />
          )}
          {failed > 0 && (
            <circle
              cx="55"
              cy="55"
              r={radius}
              fill="none"
              stroke="#f43f5e"
              strokeWidth="12"
              strokeDasharray={`${failedLen} ${circumference}`}
              strokeDashoffset={-(onTimeLen + delayedLen)}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-bold text-slate-900 tabular-nums">
            {rawTotal === 0 ? "—" : `${pct}%`}
          </span>
          <span className="text-[10px] font-medium text-slate-500">
            {rawTotal === 0 ? "No Stops" : "On Time"}
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            On Time
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {onTime}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Delayed / Partial
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {delayed}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Failed
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {failed}
          </span>
        </div>
      </div>
    </div>
  );
}
