"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Clock,
  CreditCard,
  DollarSign,
  PackageCheck,
  Receipt,
  RotateCcw,
  ShoppingCart,
  TrendingUp,
  Truck,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import { KpiCard } from "@/components/ui/kpi-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { SalesPerformanceChart } from "@/components/charts/sales-performance-chart";
import { TopProductsPieChart } from "@/components/charts/top-products-pie-chart";
import { UnitModeToggle } from "@/components/inventory/stock-filter-bar";
import { StockQuantityCell } from "@/components/inventory/stock-quantity-cell";
import {
  getDistinctBrands,
  splitCasesAndBottles,
  type StockUnitMode,
} from "@/lib/inventory-helpers";
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatNumber,
} from "@/lib/utils";
import { computeFinancialSummary } from "@/lib/financial-helpers";
import { useLocalTodayIso } from "@/lib/use-local-today";

export function DashboardView() {
  const { state, getProductStock, hasPermission } = useErp();
  const [invBrand, setInvBrand] = React.useState("All");
  const [invUnitMode, setInvUnitMode] = React.useState<StockUnitMode>("both");
  const [topPeriod, setTopPeriod] = React.useState<"month" | "all">("all");

  const todayStr = useLocalTodayIso();
  const monthPrefix = todayStr.slice(0, 7);

  const brands = React.useMemo(
    () => getDistinctBrands(state.products),
    [state.products]
  );

  const brandProducts = React.useMemo(
    () =>
      state.products.filter(
        (p) => p.active && (invBrand === "All" || p.brand === invBrand)
      ),
    [state.products, invBrand]
  );

  const brandTotals = React.useMemo(() => {
    let availableBottles = 0;
    let availableCases = 0;
    for (const prod of brandProducts) {
      const s = getProductStock(prod.id);
      const split = splitCasesAndBottles(
        s.availableBottles,
        prod.bottlesPerCase
      );
      availableBottles += s.availableBottles;
      availableCases += split.fullCases;
    }
    return { availableBottles, availableCases };
  }, [brandProducts, getProductStock]);

  const metrics = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const netOrderValue = (o: (typeof state.orders)[number]) => {
      const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      if (linked?.status === "Voided") return 0;
      const credit = linked ? linked.creditNoteAmount : 0;
      return Math.max(0, o.totalAmount - credit);
    };

    const validSalesOrders = state.orders.filter(
      (o) => o.orderType === "Sales Order" && o.status !== "Cancelled"
    );

    const todaysSales = todayStr
      ? validSalesOrders
          .filter((o) => o.orderDate === todayStr)
          .reduce((sum, o) => sum + netOrderValue(o), 0)
      : 0;

    const monthlyRevenue = monthPrefix
      ? validSalesOrders
          .filter((o) => o.orderDate.startsWith(monthPrefix))
          .reduce((s, o) => s + netOrderValue(o), 0)
      : 0;

    const pendingOrdersCount = state.orders.filter((o) =>
      ["Pending Approval", "Confirmed", "Picking & Packing"].includes(o.status)
    ).length;

    const outstandingPayments = state.customers.reduce(
      (sum, c) => sum + c.outstandingBalance,
      0
    );
    const customersWithBalance = state.customers.filter(
      (c) => c.outstandingBalance > 0
    ).length;

    let totalStockValue = 0;
    let lowStockCount = 0;
    let expiringSoonCount = 0;

    for (const prod of state.products) {
      const stock = getProductStock(prod.id);
      totalStockValue += stock.stockValue;
      if (prod.active && state.settings.lowStockAlertsEnabled) {
        const casesAvail = Math.floor(
          stock.availableBottles / Math.max(1, prod.bottlesPerCase)
        );
        if (casesAvail <= prod.lowStockThresholdCases) lowStockCount += 1;
      }
    }

    for (const batch of state.batches) {
      if (
        todayStr &&
        batch.onHandBottles > 0 &&
        daysUntil(batch.expiryDate, todayStr) <= 30
      ) {
        expiringSoonCount += 1;
      }
    }

    const financial = computeFinancialSummary(state);
    const netMarginPct =
      financial.revenue > 0
        ? Math.round((financial.netProfit / financial.revenue) * 1000) / 10
        : 0;
    const totalExpenses = financial.operatingExpenses;
    const totalPurchases = state.purchaseOrders
      .filter((p) => p.status !== "Cancelled")
      .reduce((s, p) => s + p.totalAmount, 0);

    return {
      todaysSales,
      monthlyRevenue,
      netProfit: financial.netProfit,
      netMarginPct,
      totalOrders: validSalesOrders.length,
      pendingOrdersCount,
      outstandingPayments,
      customersWithBalance,
      totalStockValue,
      lowStockCount,
      expiringSoonCount,
      totalExpenses,
      totalPurchases,
    };
  }, [state, getProductStock, todayStr, monthPrefix]);

  const topProducts = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const agg = new Map<
      string,
      { id: string; name: string; units: number; revenue: number }
    >();

    for (const order of state.orders) {
      if (order.orderType !== "Sales Order" || order.status === "Cancelled") {
        continue;
      }
      if (topPeriod === "month" && monthPrefix && !order.orderDate.startsWith(monthPrefix)) {
        continue;
      }
      const linked = order.invoiceId ? invoiceById.get(order.invoiceId) : undefined;
      if (linked?.status === "Voided") continue;

      for (const item of order.items) {
        const prod = state.products.find((p) => p.id === item.productId);
        if (!prod) continue;
        const bottles =
          item.unit === "Case"
            ? item.quantity * prod.bottlesPerCase
            : item.quantity;
        const rev =
          item.quantity * item.unitPrice * (1 - item.discountPct / 100);
        const existing = agg.get(prod.id) ?? {
          id: prod.id,
          name: prod.name,
          units: 0,
          revenue: 0,
        };
        existing.units += bottles;
        existing.revenue += Math.round(rev);
        agg.set(prod.id, existing);
      }
    }

    const sorted = [...agg.values()].sort((a, b) => b.revenue - a.revenue);
    if (sorted.length <= 4) return sorted;

    const topFour = sorted.slice(0, 4);
    const others = sorted.slice(4).reduce(
      (acc, cur) => ({
        id: "others",
        name: "Others",
        units: acc.units + cur.units,
        revenue: acc.revenue + cur.revenue,
      }),
      { id: "others", name: "Others", units: 0, revenue: 0 }
    );
    return others.revenue > 0 ? [...topFour, others] : topFour;
  }, [state.orders, state.invoices, state.products, topPeriod, monthPrefix]);

  const recentTransactions = React.useMemo(() => {
    const items: {
      id: string;
      type: "Sales Invoice" | "Delivery" | "Payment" | "Return";
      reference: string;
      party: string;
      amount: number | null;
      date: string;
      href: string;
    }[] = [];

    for (const inv of state.invoices) {
      if (inv.status === "Voided") continue;
      const cust = state.customers.find((c) => c.id === inv.customerId);
      items.push({
        id: inv.id,
        type: "Sales Invoice",
        reference: inv.invoiceNumber,
        party: cust?.name ?? "Customer",
        amount: inv.totalAmount,
        date: inv.issueDate,
        href: "/invoices",
      });
    }

    for (const del of state.deliveries) {
      const firstStop = del.stops[0];
      const cust = state.customers.find((c) => c.id === firstStop?.customerId);
      items.push({
        id: del.id,
        type: "Delivery",
        reference: del.deliveryNumber,
        party: cust?.name ?? del.routeName,
        amount: null,
        date: del.dispatchDate,
        href: "/deliveries",
      });
    }

    for (const pay of state.customerPayments) {
      if (pay.status === "Reversed") continue;
      const cust = state.customers.find((c) => c.id === pay.customerId);
      items.push({
        id: pay.id,
        type: "Payment",
        reference: pay.receiptNumber,
        party: cust?.name ?? "Customer",
        amount: pay.amount,
        date: pay.date,
        href: "/payments",
      });
    }

    for (const ret of state.returns) {
      const party =
        ret.kind === "Customer Return"
          ? state.customers.find((c) => c.id === ret.partyId)?.name ?? "Customer"
          : state.suppliers.find((s) => s.id === ret.partyId)?.name ?? "Supplier";
      items.push({
        id: ret.id,
        type: "Return",
        reference: ret.returnNumber,
        party,
        amount: ret.creditAmount,
        date: ret.date,
        href: "/returns",
      });
    }

    return items
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [
    state.invoices,
    state.deliveries,
    state.customerPayments,
    state.returns,
    state.customers,
    state.suppliers,
  ]);

  const txnBadgeIcon = (type: string) => {
    if (type === "Sales Invoice") {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
          <Receipt className="h-3.5 w-3.5" />
          Sales Invoice
        </span>
      );
    }
    if (type === "Delivery") {
      return (
        <span className="inline-flex items-center gap-1.5 text-sky-700 font-medium">
          <Truck className="h-3.5 w-3.5" />
          Delivery
        </span>
      );
    }
    if (type === "Payment") {
      return (
        <span className="inline-flex items-center gap-1.5 text-violet-700 font-medium">
          <CreditCard className="h-3.5 w-3.5" />
          Payment
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
        <RotateCcw className="h-3.5 w-3.5" />
        Return
      </span>
    );
  };

  return (
    <div className="space-y-6 lg:space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Dashboard
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Live overview of your beverage wholesale inventory, sales,
            deliveries, and payments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>{todayStr || "—"}</span>
          </div>
          {hasPermission("pos:access") && (
            <Link href="/pos">
              <Button variant="outline" size="sm">Counter POS</Button>
            </Link>
          )}
          {hasPermission("orders:write") && (
            <Link href="/orders">
              <Button size="sm">+ New Order</Button>
            </Link>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard
          title="Today's Sales"
          value={formatCurrency(metrics.todaysSales)}
          icon={TrendingUp}
          tone="emerald"
        />
        <KpiCard
          title="Monthly Revenue"
          value={formatCurrency(metrics.monthlyRevenue)}
          icon={DollarSign}
          tone="blue"
        />
        <KpiCard
          title="Net Profit"
          value={formatCurrency(metrics.netProfit)}
          icon={Wallet}
          tone={metrics.netProfit >= 0 ? "navy" : "rose"}
        />
        <KpiCard
          title="Total Orders"
          value={formatNumber(metrics.totalOrders)}
          icon={ShoppingCart}
          tone="amber"
        />
        <KpiCard
          title="Outstanding Payments"
          value={formatCurrency(metrics.outstandingPayments)}
          icon={CreditCard}
          tone="purple"
        />
      </div>

      {/* Row 2: Sales Report (2/3) + Top Revenue Products Pie Chart (1/3) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SalesPerformanceChart />
        </div>

        <Card className="h-full flex flex-col">
          <CardHeader className="pb-2">
            <div>
              <CardTitle>Top Revenue Products</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Revenue share by best-selling SKU
              </p>
            </div>
            <Select
              aria-label="Filter top products period"
              value={topPeriod}
              onChange={(e) => setTopPeriod(e.target.value as "month" | "all")}
              className="h-8 w-28 text-xs font-medium text-slate-700"
            >
              <option value="all">All Time</option>
              <option value="month">This Month</option>
            </Select>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col">
            <TopProductsPieChart items={topProducts} />
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Inventory Overview */}
      <div className="w-full">
        <Card className="h-full flex flex-col">
          <CardHeader>
            <div>
              <CardTitle>Inventory Overview</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Central warehouse valuation, stock alerts, and FEFO expiry status
              </p>
            </div>
            <Link
              href="/inventory"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#163b6b]"
            >
              Manage
              <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">
                  Total Stock Value
                </p>
                <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                  {formatCurrency(metrics.totalStockValue)}
                </p>
              </div>
              <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700">
                  <AlertTriangle className="h-3 w-3" />
                  Low Stock Alerts
                </p>
                <p className="mt-1 text-base font-bold text-rose-600 tabular-nums">
                  {metrics.lowStockCount} Items
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <PackageCheck className="h-3 w-3" />
                  Active Products
                </p>
                <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                  {state.products.filter((p) => p.active).length} SKUs
                </p>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-3.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                  <Clock className="h-3 w-3" />
                  Expiring ≤ 30d
                </p>
                <p className="mt-1 text-base font-bold text-amber-700 tabular-nums">
                  {metrics.expiringSoonCount} Batches
                </p>
              </div>
            </div>

            {/* Brand & Case/Bottle Stock Breakdown */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Available Stock
                  </span>
                  <Select
                    aria-label="Filter dashboard stock by brand"
                    value={invBrand}
                    onChange={(e) => setInvBrand(e.target.value)}
                    className="h-7 w-36 text-xs"
                  >
                    <option value="All">All Brands</option>
                    {brands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </Select>
                </div>
                <UnitModeToggle
                  value={invUnitMode}
                  onChange={setInvUnitMode}
                  size="xs"
                />
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white">
                {brandProducts.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-400">
                    No active beverage SKUs yet. Add products in Products.
                  </p>
                ) : (
                  brandProducts.map((prod) => {
                    const stock = getProductStock(prod.id);
                    const availCases = Math.floor(
                      stock.availableBottles / prod.bottlesPerCase
                    );
                    const low = availCases <= prod.lowStockThresholdCases;
                    return (
                      <div
                        key={prod.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {prod.name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {prod.brand} · {prod.bottlesPerCase} btl/cs
                          </p>
                        </div>
                        <StockQuantityCell
                          totalBottles={stock.availableBottles}
                          bottlesPerCase={prod.bottlesPerCase}
                          unitMode={invUnitMode}
                          highlightTone={low ? "danger" : "emerald"}
                        />
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-600 px-0.5 tabular-nums">
                <span>
                  {invBrand === "All" ? "Total Available" : `${invBrand} Total`}{" "}
                  ({brandProducts.length} SKUs)
                </span>
                <span className="font-semibold text-slate-900">
                  {invUnitMode === "bottles"
                    ? `${formatNumber(brandTotals.availableBottles)} bottles`
                    : invUnitMode === "cases"
                      ? `${formatNumber(brandTotals.availableCases)} full cases`
                      : `${formatNumber(brandTotals.availableCases)} cs · ${formatNumber(brandTotals.availableBottles)} btl`}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Full-Width Recent Transactions */}
      <div className="w-full">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Recent Transactions</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Latest invoices, dispatches, customer collections, and returns
              </p>
            </div>
            <Link
              href="/accounting"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#163b6b]"
            >
              View All
              <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-6 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Reference</th>
                    <th className="px-4 py-2.5">Customer / Party</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-6 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentTransactions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-6 py-8 text-center text-xs text-slate-400"
                      >
                        No transactions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    recentTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/80">
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          {txnBadgeIcon(tx.type)}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          <Link href={tx.href} className="hover:underline">
                            {tx.reference}
                          </Link>
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          {tx.party}
                        </td>
                        <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                          {formatDate(tx.date)}
                        </td>
                        <td className="px-6 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {tx.amount !== null ? formatCurrency(tx.amount) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 5: Purchase & Expense Snapshot */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card className="p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Purchase Orders &amp; Supplier Payables
            </p>
            <p className="mt-1.5 text-base font-bold text-slate-900 tabular-nums">
              {formatCurrency(metrics.totalPurchases)} ordered ·{" "}
              <span className="text-amber-700">
                {formatCurrency(
                  state.suppliers.reduce((s, x) => s + x.outstandingPayable, 0)
                )}{" "}
                AP due
              </span>
            </p>
          </div>
          <Link href="/purchases">
            <Button variant="outline" size="sm">
              Purchases
            </Button>
          </Link>
        </Card>

        <Card className="p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Operating Expenses &amp; Fleet Costs
            </p>
            <p className="mt-1.5 text-base font-bold text-slate-900 tabular-nums">
              {formatCurrency(metrics.totalExpenses)} across{" "}
              {state.expenses.length} recorded entries
            </p>
          </div>
          <Link href="/expenses">
            <Button variant="outline" size="sm">
              Expenses
            </Button>
          </Link>
        </Card>
      </div>
    </div>
  );
}
