import type {
  Cheque,
  Customer,
  Driver,
  ErpState,
  Product,
  RoutePlan,
  RouteTrip,
  SalesInvoice,
  SalesOrder,
  Vehicle,
} from "@/types/erp";
import { vanAvailableBottles } from "@/lib/van-sales-helpers";

export type RouteRunStatus =
  | "On Route"
  | "Loaded"
  | "Planned"
  | "Returned"
  | "Completed"
  | "Scheduled"
  | "Idle";

export interface StopStat {
  orders: SalesOrder[];
  orderValue: number;
  due: number;
  overdue: boolean;
  chequesPending: number;
}

export interface LoadLine {
  productId: string;
  name: string;
  bottlesPerCase: number;
  needed: number;
  onLorry: number;
  topUp: number;
}

export interface CollectionLine {
  invoice: SalesInvoice;
  customer?: Customer;
  due: number;
  overdue: boolean;
}

export interface RouteBrief {
  route: RoutePlan;
  vehicle?: Vehicle;
  driver?: Driver;
  outlets: Customer[];
  openTrip?: RouteTrip;
  dayTrip?: RouteTrip;
  status: RouteRunStatus;
  deliveries: SalesOrder[];
  deliveryValue: number;
  lateDeliveries: number;
  collections: CollectionLine[];
  collectionValue: number;
  overdueValue: number;
  loadLines: LoadLine[];
  neededCases: number;
  onLorryCases: number;
  topUpCases: number;
  capacityCases: number;
  unpinned: number;
  overCredit: Customer[];
  stopStats: Map<string, StopStat>;
  /** Cheques from this route's outlets, newest first. */
  cheques: Cheque[];
  chequesPendingValue: number;
  chequesPendingCount: number;
  chequesReturnedValue: number;
  progress: number;
  completedToday: number;
}

const OPEN_TRIP = ["Planned", "Loaded", "On Route", "Returned"];
const TO_DELIVER = ["Confirmed", "Pending Confirmation", "Partially Delivered", "Dispatched"];
const DONE = ["Completed", "Delivered"];
const OPEN_INVOICE = ["Unpaid", "Partially Paid", "Overdue"];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function weekdayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : WEEKDAYS[d.getDay()];
}

/**
 * A lorry can run different routes on different weekdays, so a trip belongs to a route when
 * it used that lorry and is named for the route. Older "Daily Route" trips fall back to the weekday.
 */
export function tripOnRoute(t: RouteTrip, route: RoutePlan): boolean {
  // Chosen explicitly when the trip started (may be a one-off day change or a borrowed lorry).
  if (t.routeName === route.name) return true;
  if (!route.vehicleId || t.vehicleId !== route.vehicleId) return false;
  if (t.routeName && t.routeName !== "Daily Route") return false;
  return !route.dayOfWeek || weekdayOf(t.tripDate) === route.dayOfWeek;
}

/** The active route a lorry runs on a given date (its weekday route, else an "Any day" route). */
export function routeForVehicleOn(routes: RoutePlan[], vehicleId: string, date: string): RoutePlan | undefined {
  const day = date ? weekdayOf(date) : "";
  const mine = routes.filter((r) => r.vehicleId === vehicleId && r.active);
  return mine.find((r) => r.dayOfWeek === day) ?? mine.find((r) => !r.dayOfWeek) ?? (day ? undefined : mine[0]);
}

export function bottlesPerUnit(p: Product | undefined, unit: string): number {
  if (!p) return 1;
  if (unit === "Case") return Math.max(1, p.bottlesPerCase);
  if (unit === "Carton") return Math.max(1, p.bottlesPerCarton ?? p.bottlesPerCase);
  if (unit === "Pack") return Math.max(1, p.bottlesPerPack ?? 1);
  return 1;
}

export function invoiceDue(inv: SalesInvoice): number {
  return Math.max(0, inv.totalAmount - inv.paidAmount - (inv.creditNoteAmount ?? 0));
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function routeDistanceKm(outlets: Customer[]): number {
  const pts = outlets.flatMap((c) =>
    c.latitude != null && c.longitude != null ? [{ lat: c.latitude, lng: c.longitude }] : []
  );
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += distanceKm(pts[i - 1], pts[i]);
  return d;
}

/** Everything the office needs to know about one route before the lorry leaves. */
export function buildRouteBrief(state: ErpState, route: RoutePlan, date: string): RouteBrief {
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const vehicle = state.vehicles.find((v) => v.id === route.vehicleId);
  const driver =
    state.drivers.find((d) => d.id === vehicle?.driverId) ??
    state.drivers.find((d) => d.vehicleId === vehicle?.id);
  const outlets = state.customers
    .filter((c) => c.routeId === route.id)
    .sort((a, b) => (a.stopOrder ?? 0) - (b.stopOrder ?? 0));
  const outletIds = new Set(outlets.map((c) => c.id));
  const customerById = new Map(outlets.map((c) => [c.id, c]));

  const trips = (state.routeTrips ?? []).filter((t) => tripOnRoute(t, route));
  const openTrip = trips.find((t) => OPEN_TRIP.includes(t.status));
  const dayTrip = trips.find((t) => t.tripDate === date);

  const deliveries = state.orders.filter(
    (o) =>
      outletIds.has(o.customerId) &&
      TO_DELIVER.includes(o.status) &&
      o.channel !== "POS" &&
      (!o.deliveryDate || o.deliveryDate <= date)
  );
  const completedToday = state.orders.filter(
    (o) => outletIds.has(o.customerId) && DONE.includes(o.status) && o.deliveryDate === date
  ).length;

  const stopStats = new Map<string, StopStat>();
  const stat = (id: string) => {
    let s = stopStats.get(id);
    if (!s) {
      s = { orders: [], orderValue: 0, due: 0, overdue: false, chequesPending: 0 };
      stopStats.set(id, s);
    }
    return s;
  };

  // Load sheet: bottles needed for the run
  const needed = new Map<string, number>();
  let deliveryValue = 0;
  let lateDeliveries = 0;
  for (const o of deliveries) {
    deliveryValue += o.totalAmount;
    if (o.deliveryDate && o.deliveryDate < date) lateDeliveries++;
    const s = stat(o.customerId);
    s.orders.push(o);
    s.orderValue += o.totalAmount;
    for (const it of o.items) {
      const p = productById.get(it.productId);
      const per = it.bottlesPerUnit ?? bottlesPerUnit(p, it.unit);
      const qty = Math.max(0, it.quantity - (it.deliveredQty ?? 0));
      needed.set(it.productId, (needed.get(it.productId) ?? 0) + qty * per);
    }
  }

  // What is physically on the lorry now (open trip, or stock kept from the last trip)
  const onLorry = new Map<string, number>();
  if (openTrip) {
    for (const r of openTrip.stock)
      onLorry.set(r.productId, (onLorry.get(r.productId) ?? 0) + Math.max(0, vanAvailableBottles(r)));
  } else {
    for (const t of trips)
      for (const r of t.stock)
        if ((r.carriedOutBottles ?? 0) > 0 && !r.carryClaimed)
          onLorry.set(r.productId, (onLorry.get(r.productId) ?? 0) + (r.carriedOutBottles ?? 0));
  }

  const productIds = new Set([...needed.keys(), ...onLorry.keys()]);
  const loadLines: LoadLine[] = [];
  let neededCases = 0;
  let onLorryCases = 0;
  let topUpCases = 0;
  for (const id of productIds) {
    const p = productById.get(id);
    const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
    const n = needed.get(id) ?? 0;
    const l = onLorry.get(id) ?? 0;
    const top = Math.max(0, n - l);
    loadLines.push({ productId: id, name: p?.name ?? "Product", bottlesPerCase: bpc, needed: n, onLorry: l, topUp: top });
    neededCases += n / bpc;
    onLorryCases += l / bpc;
    topUpCases += top / bpc;
  }
  loadLines.sort((a, b) => b.needed - a.needed || a.name.localeCompare(b.name));

  // Collections: open invoices of the route's outlets
  const collections: CollectionLine[] = [];
  let collectionValue = 0;
  let overdueValue = 0;
  for (const inv of state.invoices) {
    if (!outletIds.has(inv.customerId) || !OPEN_INVOICE.includes(inv.status)) continue;
    const due = invoiceDue(inv);
    if (due <= 0) continue;
    const overdue = inv.status === "Overdue" || (!!inv.dueDate && inv.dueDate < date);
    collections.push({ invoice: inv, customer: customerById.get(inv.customerId), due, overdue });
    collectionValue += due;
    if (overdue) overdueValue += due;
    const s = stat(inv.customerId);
    s.due += due;
    if (overdue) s.overdue = true;
  }
  collections.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.invoice.dueDate.localeCompare(b.invoice.dueDate));

  // Cheques collected from the route's outlets
  const cheques = (state.cheques ?? [])
    .filter((c) => outletIds.has(c.customerId) || c.routeId === route.id)
    .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));
  let chequesPendingValue = 0;
  let chequesPendingCount = 0;
  let chequesReturnedValue = 0;
  for (const c of cheques) {
    if (c.status === "In Hand" || c.status === "Deposited") {
      chequesPendingValue += c.amount;
      chequesPendingCount++;
      stat(c.customerId).chequesPending += c.amount;
    }
    if (c.status === "Returned") chequesReturnedValue += c.amount;
  }

  let status: RouteRunStatus = "Idle";
  if (openTrip) status = openTrip.status as RouteRunStatus;
  else if (dayTrip && dayTrip.status === "Settled") status = "Completed";
  else if (deliveries.length > 0 || (route.dayOfWeek && route.dayOfWeek === weekdayOf(date))) status = "Scheduled";

  const total = deliveries.length + completedToday;
  const progress =
    status === "Completed" ? 1 : status === "On Route" || status === "Returned" ? (total ? completedToday / total : 0.5) : 0;

  return {
    route,
    vehicle,
    driver,
    outlets,
    openTrip,
    dayTrip,
    status,
    deliveries,
    deliveryValue,
    lateDeliveries,
    collections,
    collectionValue,
    overdueValue,
    loadLines,
    neededCases,
    onLorryCases,
    topUpCases,
    capacityCases: vehicle?.capacityCases ?? 0,
    unpinned: outlets.filter((c) => c.latitude == null || c.longitude == null).length,
    overCredit: outlets.filter((c) => c.creditLimit > 0 && c.outstandingBalance > c.creditLimit),
    stopStats,
    cheques,
    chequesPendingValue,
    chequesPendingCount,
    chequesReturnedValue,
    progress,
    completedToday,
  };
}

export const RUN_STATUS_STYLE: Record<RouteRunStatus, string> = {
  "On Route": "bg-blue-50 text-blue-700 ring-blue-200",
  Loaded: "bg-violet-50 text-violet-700 ring-violet-200",
  Planned: "bg-slate-100 text-slate-700 ring-slate-200",
  Returned: "bg-amber-50 text-amber-700 ring-amber-200",
  Completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Scheduled: "bg-sky-50 text-sky-700 ring-sky-200",
  Idle: "bg-slate-50 text-slate-500 ring-slate-200",
};

export function formatCases(bottles: number, bpc: number): string {
  const per = Math.max(1, bpc);
  const cs = Math.floor(bottles / per);
  const ea = bottles % per;
  if (per === 1) return `${bottles} ea`;
  if (cs && ea) return `${cs} cs + ${ea} ea`;
  if (cs) return `${cs} cs`;
  return `${ea} ea`;
}
