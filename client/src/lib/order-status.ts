import type { SalesOrder } from "@/types/erp";

type OrderLike = Pick<SalesOrder, "orderType" | "status" | "stockDeducted" | "channel" | "tripId" | "notes">;

/**
 * Lorry-side documents, which are not ordinary customer purchases:
 * - load:   LRY- request to put stock on a lorry (not a sale)
 * - sale:   VAN- day sale worked out at End Day (loaded − returned)
 * - credit: RCR- part of the day sale taken on credit by an outlet
 * - price:  RCR- price increase on an exchanged return
 */
export type LorryKind = "load" | "sale" | "credit" | "price";

export function lorryKind(o: Partial<OrderLike> | undefined | null): LorryKind | null {
  if (!o) return null;
  if (o.orderType === "Lorry Load") return "load";
  if (o.orderType === "Route Credit") return (o.notes ?? "").startsWith("Exchange price difference") ? "price" : "credit";
  if (o.channel === "Van" || o.tripId) return "sale";
  return null;
}

export const LORRY_KIND_LABEL: Record<LorryKind, string> = {
  load: "Load request",
  sale: "Lorry day sale",
  credit: "Outlet credit",
  price: "Price increase",
};

/** Lorry load request made at the POS counter (LRY-…). Not a customer sale. */
export function isLorryLoad(o: Pick<SalesOrder, "orderType">) {
  return o.orderType === "Lorry Load";
}

/**
 * Orders to list and count as orders, so a lorry shows one row per day: its actual sale.
 * Left out:
 * - Lorry Load requests (LRY-…): stock movement, handled on Van Stock.
 * - Route Credit bills (RCR-…): outlet credit is already inside the lorry's day sale, and
 *   both it and exchange price increases are followed up on Invoices and Outlet Credit.
 */
export function isListedOrder(o: Pick<SalesOrder, "orderType">) {
  return !isLorryLoad(o) && o.orderType !== "Route Credit";
}

/**
 * Customer to show for an order. A lorry's day sale is not a walk-in sale; the server
 * only stores that customer as a placeholder.
 */
export function orderCustomerLabel(
  o: OrderLike & Pick<SalesOrder, "customerId">,
  customer?: { name: string; code: string }
): string {
  if (lorryKind(o) === "sale" && customer?.code === "CUS-WALKIN") return "Route sale";
  return customer?.name ?? o.customerId;
}

/**
 * Status to show for an order. Lorry documents get lorry wording instead of the
 * customer-order flow; their stored status stays as the server needs it.
 */
export function orderStatusLabel(o: OrderLike): string {
  const kind = lorryKind(o);
  if (o.status === "Cancelled" && kind !== "load") return o.status;
  switch (kind) {
    case "load":
      if (o.stockDeducted) return "Loaded on Lorry"; // also older requests marked Cancelled on load
      return o.status === "Cancelled" ? "Cancelled" : "Waiting to Load";
    case "sale":
      return "Sold on Route";
    case "credit":
      return "Route Credit";
    case "price":
      return "Price Increase";
    default:
      return o.status;
  }
}
