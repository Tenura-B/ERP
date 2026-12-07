import type { ErpState } from "@/types/erp";
import { inDateRange, type DateRange } from "@/lib/date-range";

export interface FinancialSummary {
  ar: number;
  ap: number;
  cashBalance: number;
  bankBalance: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  /** Van shortages + damaged stock written off at trip settlement (at cost). */
  stockLosses: number;
  netProfit: number;
}

/**
 * Compute AR/AP, cash & bank balances, COGS, gross profit, and net profit from ERP state.
 * `period` limits the P&L figures (revenue, COGS, expenses, losses): either a
 * date prefix ("2026-12", "" = all time) or an inclusive {from, to} range.
 * Balances are always as of now. Draft/Rejected/Cancelled orders are excluded.
 */
export function computeFinancialSummary(
  state: ErpState,
  period: string | DateRange = ""
): FinancialSummary {
  const inPeriod = (date: string) =>
    typeof period === "string"
      ? !period || date.startsWith(period)
      : inDateRange(date, period);
  const ar = state.customers.reduce((s, c) => s + c.outstandingBalance, 0);
  const ap = state.suppliers.reduce((s, x) => s + x.outstandingPayable, 0);

  const postedCustPayments = state.customerPayments.filter(
    (p) => p.status !== "Reversed"
  );

  const cashIn = postedCustPayments
    .filter((p) => p.method === "Cash")
    .reduce((s, p) => s + p.amount, 0);
  const bankIn = postedCustPayments
    .filter((p) => p.method !== "Cash")
    .reduce((s, p) => s + p.amount, 0);

  const cashOut =
    state.expenses
      .filter((e) => e.paymentMethod === "Cash")
      .reduce((s, e) => s + e.amount, 0) +
    state.supplierPayments
      .filter((sp) => sp.method === "Cash")
      .reduce((s, sp) => s + sp.amount, 0);

  const bankOut =
    state.expenses
      .filter((e) => e.paymentMethod !== "Cash")
      .reduce((s, e) => s + e.amount, 0) +
    state.supplierPayments
      .filter((sp) => sp.method !== "Cash")
      .reduce((s, sp) => s + sp.amount, 0);

  const cashBalance = state.settings.openingCashBalance + cashIn - cashOut;
  const bankBalance = state.settings.openingBankBalance + bankIn - bankOut;

  const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
  const avgBatchCost = new Map<string, number>();
  for (const prod of state.products) {
    const prodBatches = state.batches.filter(
      (b) => b.productId === prod.id && b.unitCostPerBottle > 0
    );
    if (prodBatches.length > 0) {
      const totalUnits = prodBatches.reduce(
        (s, b) => s + Math.max(1, b.onHandBottles),
        0
      );
      const totalCost = prodBatches.reduce(
        (s, b) => s + Math.max(1, b.onHandBottles) * b.unitCostPerBottle,
        0
      );
      avgBatchCost.set(prod.id, totalCost / totalUnits);
    }
  }

  const validOrders = state.orders.filter((o) => {
    if (
      o.orderType !== "Sales Order" ||
      ["Cancelled", "Rejected", "Draft"].includes(o.status)
    )
      return false;
    if (!inPeriod(o.orderDate)) return false;
    const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
    return linked?.status !== "Voided";
  });

  // Van returns are credited to the customer's account / refunded without a credit note.
  const vanReturns = state.returns.filter(
    (r) => r.tripId && inPeriod(r.date)
  );
  const vanReturnValue = vanReturns.reduce(
    (s, r) => s + r.creditAmount + (r.refundAmount ?? 0),
    0
  );

  const revenue =
    validOrders.reduce((s, o) => {
      const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      const credit = linked ? linked.creditNoteAmount : 0;
      return s + Math.max(0, o.totalAmount - credit);
    }, 0) - vanReturnValue;

  let cogs = 0;
  for (const order of validOrders) {
    for (const item of order.items) {
      const prod = state.products.find((p) => p.id === item.productId);
      if (!prod) continue;
      const effectiveQty =
        order.status === "Delivered" || order.status === "Partially Delivered"
          ? item.deliveredQty
          : item.quantity;
      const bottlesPerUnit =
        item.bottlesPerUnit ??
        (item.unit === "Case"
          ? prod.bottlesPerCase
          : item.unit === "Carton"
            ? prod.bottlesPerCarton ?? 1
            : item.unit === "Pack"
              ? prod.bottlesPerPack ?? 1
              : 1);
      const bottles = effectiveQty * bottlesPerUnit;
      const unitCost =
        avgBatchCost.get(prod.id) ?? prod.purchasePricePerBottle;
      cogs += bottles * unitCost;
    }
  }

  // Good van returns go back into stock, so their cost leaves COGS.
  for (const r of vanReturns) {
    if (r.condition !== "Good") continue;
    const prod = state.products.find((p) => p.id === r.productId);
    if (!prod) continue;
    const per =
      r.unit === "Case"
        ? prod.bottlesPerCase
        : r.unit === "Carton"
          ? prod.bottlesPerCarton ?? 1
          : r.unit === "Pack"
            ? prod.bottlesPerPack ?? 1
            : 1;
    cogs -= r.quantity * per * (avgBatchCost.get(prod.id) ?? prod.purchasePricePerBottle);
  }

  const grossProfit = revenue - cogs;
  const operatingExpenses = state.expenses
    .filter((e) => inPeriod(e.date))
    .reduce((s, e) => s + e.amount, 0);
  const stockLosses = (state.routeTrips ?? [])
    .filter((t) => t.status === "Settled" && inPeriod(t.tripDate))
    .reduce((s, t) => s + t.summary.stockLoss, 0);
  const netProfit = grossProfit - operatingExpenses - stockLosses;

  return {
    ar,
    ap,
    cashBalance,
    bankBalance,
    revenue,
    cogs,
    grossProfit,
    operatingExpenses,
    stockLosses,
    netProfit,
  };
}
