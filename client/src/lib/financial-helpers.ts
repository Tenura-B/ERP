import type { ErpState } from "@/types/erp";

export interface FinancialSummary {
  ar: number;
  ap: number;
  cashBalance: number;
  bankBalance: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
}

/** Compute AR/AP, cash & bank balances, COGS, gross profit, and net profit from ERP state. */
export function computeFinancialSummary(state: ErpState): FinancialSummary {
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
    if (o.orderType !== "Sales Order" || o.status === "Cancelled") return false;
    const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
    return linked?.status !== "Voided";
  });

  const revenue = validOrders.reduce((s, o) => {
    const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
    const credit = linked ? linked.creditNoteAmount : 0;
    return s + Math.max(0, o.totalAmount - credit);
  }, 0);

  let cogs = 0;
  for (const order of validOrders) {
    for (const item of order.items) {
      const prod = state.products.find((p) => p.id === item.productId);
      if (!prod) continue;
      const effectiveQty =
        order.status === "Delivered" || order.status === "Partially Delivered"
          ? item.deliveredQty
          : item.quantity;
      const bottles =
        item.unit === "Case"
          ? effectiveQty * prod.bottlesPerCase
          : effectiveQty;
      const unitCost =
        avgBatchCost.get(prod.id) ?? prod.purchasePricePerBottle;
      cogs += bottles * unitCost;
    }
  }

  const grossProfit = revenue - cogs;
  const operatingExpenses = state.expenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = grossProfit - operatingExpenses;

  return {
    ar,
    ap,
    cashBalance,
    bankBalance,
    revenue,
    cogs,
    grossProfit,
    operatingExpenses,
    netProfit,
  };
}
