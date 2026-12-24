import type { ErpState, ReturnRecord, RouteTrip, VanStockItem } from "@/types/erp";

export const OPEN_TRIP_STATUSES = ["Planned", "Loaded", "On Route", "Returned"];

/** Number of the lorry's next trip that day (1 when nothing is loaded yet). */
export function nextLoadNumber(trip: RouteTrip | null | undefined): number {
  return (trip?.loads?.length ?? 0) + 1;
}

/** Good bottles that should still be on the lorry. */
export function vanAvailableBottles(row: VanStockItem): number {
  return row.loadedBottles + row.returnGoodBottles - row.soldBottles;
}

/** Bottles put on the lorry (loads + good returns), whether or not already sold. */
export function vanLoadedBottles(row: VanStockItem): number {
  return row.loadedBottles + row.returnGoodBottles;
}

/** Whole cases and loose bottles (ea) over several products, never a decimal such as "3.2 cs". */
export function splitCases(lines: { bottles: number; bottlesPerCase?: number | null }[]): { cs: number; ea: number } {
  let cs = 0;
  let ea = 0;
  for (const l of lines) {
    const bpc = Math.max(1, l.bottlesPerCase ?? 1);
    if (bpc === 1) {
      ea += l.bottles;
      continue;
    }
    cs += Math.floor(l.bottles / bpc);
    ea += l.bottles % bpc;
  }
  return { cs, ea };
}

/** "3 cs + 4 ea" */
export function splitLabel({ cs, ea }: { cs: number; ea: number }): string {
  if (!ea) return `${cs.toLocaleString("en-US")} cs`;
  return cs ? `${cs.toLocaleString("en-US")} cs + ${ea.toLocaleString("en-US")} ea` : `${ea.toLocaleString("en-US")} ea`;
}

/** Kind of a value-only return: "Expired", "Damaged" or "Other". */
export function returnType(r: ReturnRecord): string {
  return r.condition === "Not Recorded" ? "Other" : r.condition;
}

/** What the shop was given for a return. Older records only swapped the same product. */
export function givenInExchange(r: ReturnRecord): { productId: string; bottles: number }[] {
  if (r.replacementItems?.length) return r.replacementItems;
  return r.productId && (r.replacementBottles ?? 0) > 0 ? [{ productId: r.productId, bottles: r.replacementBottles ?? 0 }] : [];
}

export interface VehiclePerformance {
  vehicleId: string;
  registration: string;
  trips: number;
  salesCount: number;
  sales: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  tripExpenses: number;
  otherVehicleCosts: number;
  stockLoss: number;
  netProfit: number;
}

/**
 * Per-vehicle van-sales P&L for trips whose date starts with `datePrefix`
 * ("2026-12" for a month, "2026-12-04" for a day, "" for all).
 * Vehicle costs = trip expenses + other expenses booked against the vehicle
 * (fuel, maintenance…) in the same period.
 */
export function computeVehiclePerformance(
  state: ErpState,
  datePrefix: string
): VehiclePerformance[] {
  const trips = (state.routeTrips ?? []).filter(
    (t) => t.status !== "Cancelled" && t.tripDate.startsWith(datePrefix)
  );
  const byVehicle = new Map<string, VehiclePerformance>();
  const ensure = (vehicleId: string, registration: string) => {
    let row = byVehicle.get(vehicleId);
    if (!row) {
      row = {
        vehicleId,
        registration,
        trips: 0,
        salesCount: 0,
        sales: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        tripExpenses: 0,
        otherVehicleCosts: 0,
        stockLoss: 0,
        netProfit: 0,
      };
      byVehicle.set(vehicleId, row);
    }
    return row;
  };

  for (const t of trips) {
    const row = ensure(t.vehicleId, t.vehicleRegistration);
    row.trips += 1;
    row.salesCount += t.summary.salesCount;
    row.sales += t.summary.sales;
    row.netSales += t.summary.netSales;
    row.cogs += t.summary.cogs;
    row.grossProfit += t.summary.grossProfit;
    row.tripExpenses += t.summary.expenses;
    row.stockLoss += t.summary.stockLoss;
  }

  for (const e of state.expenses) {
    if (!e.vehicleId || e.tripId || !e.date.startsWith(datePrefix)) continue;
    const reg =
      state.vehicles.find((v) => v.id === e.vehicleId)?.registrationNumber ??
      "Vehicle";
    ensure(e.vehicleId, reg).otherVehicleCosts += e.amount;
  }

  for (const row of byVehicle.values()) {
    row.netProfit =
      row.grossProfit - row.tripExpenses - row.otherVehicleCosts - row.stockLoss;
  }
  return Array.from(byVehicle.values()).sort((a, b) => b.netSales - a.netSales);
}

/** The open trip the given user is crew on (for the rep screen). */
export function findActiveTripForUser(
  trips: RouteTrip[] | undefined,
  userId: string
): RouteTrip | undefined {
  return (trips ?? []).find(
    (t) =>
      ["Loaded", "On Route"].includes(t.status) &&
      t.reps.some((r) => r.userId === userId)
  );
}
