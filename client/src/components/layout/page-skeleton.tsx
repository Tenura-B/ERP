import { cn } from "@/lib/utils";

function Bar({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70", className)} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Bar className="h-6 w-48" />
          <Bar className="h-3 w-72" />
        </div>
        <Bar className="h-9 w-32" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <Bar className="h-3 w-24" />
              <Bar className="h-8 w-8 rounded-full" />
            </div>
            <Bar className="h-7 w-32" />
            <Bar className="h-3 w-20" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
          <Bar className="h-4 w-40" />
          <div className="flex h-56 items-end gap-3">
            {[40, 65, 50, 80, 60, 90, 70, 55, 75, 45].map((h, i) => (
              <Bar key={i} className="flex-1" />
            ))}
          </div>
        </div>
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <Bar className="h-4 w-32" />
          <Bar className="mx-auto h-40 w-40 rounded-full" />
          <Bar className="h-3 w-full" />
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <Bar className="h-4 w-36" />
        {Array.from({ length: 5 }).map((_, i) => (
          <Bar key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  );
}
