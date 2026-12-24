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
  Layers,
  PackageCheck,
  Search,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import { isListedOrder, orderCustomerLabel } from "@/lib/order-status";
import type { SalesInvoice, SalesOrder } from "@/types/erp";
import { KpiCard } from "@/components/ui/kpi-card";
import { computeVehiclePerformance } from "@/lib/van-sales-helpers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { SalesPerformanceChart } from "@/components/charts/sales-performance-chart";
import { TopProductsPieChart } from "@/components/charts/top-products-pie-chart";
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatNumber,
} from "@/lib/utils";
import { computeFinancialSummary } from "@/lib/financial-helpers";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { FleetBoard } from "./fleet-board";
import {
  PERIOD_OPTIONS,
  inDateRange,
  resolvePeriod,
  type PeriodPreset,
} from "@/lib/date-range";

export function DashboardView() {
  const { state, getProductStock, hasPermission, activeUser } = useErp();
  const [topPeriod, setTopPeriod] = React.useState<"month" | "all">("all");
  const [vehiclePeriod, setVehiclePeriod] = React.useState<"today" | "month">("month");

  // Recent Orders / Sales Filters
  const [recentTab, setRecentTab] = React.useState<"orders" | "sales">("orders");
  const [recentSearch, setRecentSearch] = React.useState("");
  const [recentStatus, setRecentStatus] = React.useState("All");

  const todayStr = useLocalTodayIso();
  const monthPrefix = todayStr.slice(0, 7);
  const [period, setPeriod] = React.useState<PeriodPreset>("month");
  const [customFrom, setCustomFrom] = React.useState("");
  const [customTo, setCustomTo] = React.useState("");
  const periodLabel =
    PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? "";
  const range = React.useMemo(
    () => resolvePeriod(period, todayStr, { from: customFrom || undefined, to: customTo || undefined }),
    [period, todayStr, customFrom, customTo]
  );


  const metrics = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const netOrderValue = (o: SalesOrder) => {
      const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      if (linked?.status === "Voided") return 0;
      const credit = linked ? linked.creditNoteAmount : 0;
      return Math.max(0, o.totalAmount - credit);
    };

    const validSalesOrders = state.orders.filter(
      (o) =>
        o.orderType === "Sales Order" &&
        !["Cancelled", "Rejected", "Draft"].includes(o.status)
    );

    const totalSales = validSalesOrders.reduce(
      (sum, o) => sum + netOrderValue(o),
      0
    );

    const todaysOrders = todayStr
      ? validSalesOrders.filter((o) => o.orderDate === todayStr)
      : [];
    const todaysSales = todaysOrders.reduce(
      (sum, o) => sum + netOrderValue(o),
      0
    );

    const monthlyOrders = validSalesOrders.filter((o) =>
      inDateRange(o.orderDate, range)
    );
    const monthlyRevenue = monthlyOrders.reduce(
      (s, o) => s + netOrderValue(o),
      0
    );

    const listedOrders = state.orders.filter(isListedOrder);
    const pendingOrdersCount = listedOrders.filter((o) =>
      [
        "Draft",
        "Pending Approval",
        "Pending Confirmation",
        "On Hold",
      ].includes(o.status)
    ).length;

    const processingOrdersCount = listedOrders.filter((o) =>
      [
        "Confirmed",
        "Partially Delivered",
      ].includes(o.status)
    ).length;

    const completedOrdersCount = listedOrders.filter((o) =>
      ["Dispatched", "Delivered", "Completed"].includes(o.status)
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
    const monthFinancial = computeFinancialSummary(state, range);
    const vanTripsToday = (state.routeTrips ?? []).filter(
      (t) => t.tripDate === todayStr && t.status !== "Cancelled"
    );
    const totalExpenses = financial.operatingExpenses;
    const totalPurchases = state.purchaseOrders
      .filter((p) => p.status !== "Cancelled")
      .reduce((s, p) => s + p.totalAmount, 0);

    return {
      totalSales,
      todaysSales,
      todaysOrdersCount: todaysOrders.length,
      monthlyRevenue,
      monthlyOrdersCount: monthlyOrders.length,
      totalOrders: validSalesOrders.length,
      pendingOrdersCount,
      processingOrdersCount,
      completedOrdersCount,
      outstandingPayments,
      customersWithBalance,
      totalStockValue,
      lowStockCount,
      expiringSoonCount,
      totalExpenses,
      totalPurchases,
      monthNetProfit: monthFinancial.netProfit,
      monthGrossProfit: monthFinancial.grossProfit,
      allTimeNetProfit: financial.netProfit,
      vanSalesToday: vanTripsToday.reduce((s, t) => s + t.summary.netSales, 0),
      vanInvoicesToday: vanTripsToday.reduce((s, t) => s + t.summary.salesCount, 0),
      vanTripsToday: vanTripsToday.length,
    };
  }, [state, getProductStock, todayStr, range]);

  const vehicleSales = React.useMemo(
    () =>
      computeVehiclePerformance(
        state,
        vehiclePeriod === "today" ? todayStr : monthPrefix
      ),
    [state, vehiclePeriod, todayStr, monthPrefix]
  );
  const vehicleSalesMax = Math.max(1, ...vehicleSales.map((v) => v.netSales));

  const topProducts = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const agg = new Map<
      string,
      { id: string; name: string; units: number; revenue: number }
    >();

    for (const order of state.orders) {
      if (
        order.orderType !== "Sales Order" ||
        ["Cancelled", "Rejected", "Draft"].includes(order.status)
      ) {
        continue;
      }
      if (
        topPeriod === "month" &&
        monthPrefix &&
        !order.orderDate.startsWith(monthPrefix)
      ) {
        continue;
      }
      const linked = order.invoiceId
        ? invoiceById.get(order.invoiceId)
        : undefined;
      if (linked?.status === "Voided") continue;

      for (const item of order.items) {
        const prod = state.products.find((p) => p.id === item.productId);
        if (!prod) continue;
        const factor =
          item.bottlesPerUnit ??
          (item.unit === "Case" ? prod.bottlesPerCase : 1);
        const bottles = item.quantity * factor;
        const rev =
          item.lineTotal ??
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

  // Real Backend Analytics: Sales by Category
  const categoryBreakdown = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const map = new Map<string, number>();
    for (const order of state.orders) {
      if (
        order.orderType !== "Sales Order" ||
        ["Cancelled", "Rejected", "Draft"].includes(order.status)
      ) {
        continue;
      }
      const linked = order.invoiceId ? invoiceById.get(order.invoiceId) : undefined;
      if (linked?.status === "Voided") continue;
      for (const item of order.items) {
        const prod = state.products.find((p) => p.id === item.productId);
        const cat = prod?.category ?? "Other Beverages";
        const rev =
          item.lineTotal ??
          item.quantity * item.unitPrice * (1 - item.discountPct / 100);
        map.set(cat, (map.get(cat) ?? 0) + rev);
      }
    }
    const total = [...map.values()].reduce((s, v) => s + v, 0);
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([category, revenue]) => ({
        category,
        revenue: Math.round(revenue),
        pct: total > 0 ? Math.round((revenue / total) * 100) : 0,
      }));
  }, [state.orders, state.invoices, state.products]);

  // Real Backend Analytics: Top Customers by Sales Performance
  const topCustomers = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const agg = new Map<
      string,
      { id: string; name: string; orders: number; revenue: number; ar: number }
    >();
    for (const o of state.orders) {
      if (
        o.orderType !== "Sales Order" ||
        ["Cancelled", "Rejected", "Draft"].includes(o.status)
      ) {
        continue;
      }
      const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
      if (linked?.status === "Voided") continue;
      const cust = state.customers.find((c) => c.id === o.customerId);
      const cur = agg.get(o.customerId) ?? {
        id: o.customerId,
        name: cust?.name ?? o.customerId,
        orders: 0,
        revenue: 0,
        ar: cust?.outstandingBalance ?? 0,
      };
      cur.orders += 1;
      cur.revenue += Math.max(0, o.totalAmount - (linked?.creditNoteAmount ?? 0));
      agg.set(o.customerId, cur);
    }
    return [...agg.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
  }, [state.orders, state.invoices, state.customers]);

  const filteredRecentOrders = React.useMemo(() => {
    const q = recentSearch.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (!isListedOrder(o)) return false;
      if (recentStatus !== "All" && o.status !== recentStatus) return false;
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === o.customerId);
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.orders, state.customers, recentStatus, recentSearch]);

  const filteredRecentSales = React.useMemo(() => {
    const q = recentSearch.trim().toLowerCase();
    return state.invoices.filter((inv) => {
      if (recentStatus !== "All" && inv.status !== recentStatus) return false;
      if (!q) return true;
      const custName =
        inv.customerNameSnapshot ??
        state.customers.find((c) => c.id === inv.customerId)?.name ??
        "";
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        custName.toLowerCase().includes(q)
      );
    });
  }, [state.invoices, state.customers, recentStatus, recentSearch]);

  const recentOrderCols: ColumnDef<SalesOrder>[] = [
    {
      key: "num",
      header: "Order #",
      sortValue: (o) => o.orderNumber,
      cell: (o) => (
        <Link
          href="/orders"
          className="font-mono font-semibold text-[#163b6b] hover:underline"
        >
          {o.orderNumber}
        </Link>
      ),
    },
    {
      key: "cust",
      header: "Customer",
      cell: (o) => orderCustomerLabel(o, state.customers.find((c) => c.id === o.customerId)),
    },
    {
      key: "date",
      header: "Date",
      sortValue: (o) => o.orderDate,
      cell: (o) => formatDate(o.orderDate),
    },
    {
      key: "status",
      header: "Status",
      cell: (o) => <StatusBadge status={o.status} />,
    },
    {
      key: "total",
      header: "Amount",
      align: "right",
      sortValue: (o) => o.totalAmount,
      cell: (o) => (
        <span className="font-semibold tabular-nums">
          {formatCurrency(o.totalAmount)}
        </span>
      ),
    },
  ];

  const recentSaleCols: ColumnDef<SalesInvoice>[] = [
    {
      key: "num",
      header: "Invoice #",
      sortValue: (i) => i.invoiceNumber,
      cell: (i) => (
        <Link
          href="/invoices"
          className="font-mono font-semibold text-[#163b6b] hover:underline"
        >
          {i.invoiceNumber}
        </Link>
      ),
    },
    {
      key: "cust",
      header: "Customer",
      cell: (i) =>
        i.customerNameSnapshot ??
        state.customers.find((c) => c.id === i.customerId)?.name ??
        i.customerId,
    },
    {
      key: "date",
      header: "Issued",
      sortValue: (i) => i.issueDate,
      cell: (i) => formatDate(i.issueDate),
    },
    {
      key: "status",
      header: "Status",
      cell: (i) => <StatusBadge status={i.status} />,
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sortValue: (i) => i.totalAmount,
      cell: (i) => (
        <span className="font-semibold tabular-nums">
          {formatCurrency(i.totalAmount)}
        </span>
      ),
    },
  ];


  return (
    <div className="space-y-6 lg:space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {todayStr ? `${greeting()}, ${activeUser.name.split(" ")[0]}` : " "}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Operations Dashboard
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Sales, fleet, deliveries, collections and stock at a glance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>{todayStr || "—"}</span>
          </div>
          {hasPermission("pos:access") && (
            <Link href="/pos">
              <Button variant="outline" size="sm">
                Counter POS
              </Button>
            </Link>
          )}
          {hasPermission("orders:write") && (
            <Link href="/orders">
              <Button size="sm">+ New Order</Button>
            </Link>
          )}
        </div>
      </div>

      {/* Period filter for profit & sales KPIs */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-600">Period</span>
        <Select
          aria-label="Dashboard period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as PeriodPreset)}
          className="h-8 w-36 text-xs font-medium text-slate-700"
        >
          {PERIOD_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        {period === "custom" && (
          <>
            <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-8 w-36 text-xs" />
            <span className="text-slate-400">to</span>
            <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-8 w-36 text-xs" />
          </>
        )}
        {period !== "all" && period !== "custom" && range.from && (
          <span className="text-slate-400">
            {range.from} → {range.to}
          </span>
        )}
      </div>

      {/* KPI cards: profit, sales pace, work queue, receivables */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-4">
        <KpiCard
          title={`Total Sales · ${periodLabel}`}
          value={formatCurrency(metrics.monthlyRevenue)}
          sublabel={`${formatNumber(metrics.monthlyOrdersCount)} ${metrics.monthlyOrdersCount === 1 ? "order" : "orders"} in period`}
          icon={DollarSign}
          tone="blue"
        />
        <KpiCard
          title={`Net Profit · ${periodLabel}`}
          value={formatCurrency(metrics.monthNetProfit)}
          sublabel={`Gross profit ${formatCurrency(metrics.monthGrossProfit)}`}
          sublabelTone={metrics.monthNetProfit < 0 ? "negative" : "positive"}
          icon={metrics.monthNetProfit < 0 ? TrendingDown : TrendingUp}
          tone={metrics.monthNetProfit < 0 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Today's Sales"
          value={formatCurrency(metrics.todaysSales)}
          sublabel={`${formatNumber(metrics.todaysOrdersCount)} ${metrics.todaysOrdersCount === 1 ? "order" : "orders"} · Van ${formatCurrency(metrics.vanSalesToday)}`}
          icon={Wallet}
          tone="navy"
        />
        <KpiCard
          title="Orders Needing Action"
          value={formatNumber(metrics.pendingOrdersCount + metrics.processingOrdersCount)}
          sublabel={`${formatNumber(metrics.pendingOrdersCount)} pending · ${formatNumber(metrics.processingOrdersCount)} confirmed`}
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          title="Outstanding Payments"
          value={formatCurrency(metrics.outstandingPayments)}
          sublabel={`From ${formatNumber(metrics.customersWithBalance)} ${metrics.customersWithBalance === 1 ? "customer" : "customers"}`}
          icon={CreditCard}
          tone="purple"
        />
      </div>

      {/* Fleet: one card per lorry */}
      {hasPermission("trips:read") && <FleetBoard today={todayStr} />}

      {/* Row 2: Sales Trends (2/3) + Top Revenue Products Pie (1/3) */}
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

      {/* Sales by Vehicle (van sales) */}
      {(hasPermission("trips:read") || (state.routeTrips ?? []).length > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <Truck className="h-4 w-4 text-[#163b6b]" />
                Sales by Vehicle
              </CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Van sales, vehicle costs and net profit per lorry
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Select
                aria-label="Vehicle sales period"
                value={vehiclePeriod}
                onChange={(e) => setVehiclePeriod(e.target.value as "today" | "month")}
                className="h-8 w-28 text-xs font-medium text-slate-700"
              >
                <option value="today">Today</option>
                <option value="month">This Month</option>
              </Select>
              {hasPermission("trips:read") && (
                <Link href="/trips">
                  <Button variant="outline" size="sm">Trips</Button>
                </Link>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {vehicleSales.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No van sales for this period.
              </p>
            ) : (
              <div className="table-scroll max-h-[60vh] overflow-auto">
                <table className="w-full text-xs [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_thead]:bg-white">
                  <thead className="text-slate-500">
                    <tr className="border-b border-[var(--border)]">
                      <th className="py-2 pr-3 text-left font-medium">Vehicle</th>
                      <th className="py-2 pr-3 text-left font-medium">Net Sales</th>
                      <th className="py-2 pr-3 text-right font-medium">Invoices</th>
                      <th className="py-2 pr-3 text-right font-medium">Gross Profit</th>
                      <th className="py-2 pr-3 text-right font-medium">Fuel, Vehicle &amp; Loss</th>
                      <th className="py-2 text-right font-medium">Net Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicleSales.map((v) => (
                      <tr key={v.vehicleId} className="border-b border-[var(--border)] last:border-0">
                        <td className="py-2 pr-3 font-semibold text-slate-800 whitespace-nowrap">
                          {v.registration}
                          <span className="ml-1 font-normal text-slate-400">({v.trips} {v.trips === 1 ? "trip" : "trips"})</span>
                        </td>
                        <td className="py-2 pr-3 min-w-[160px]">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-100">
                              <div className="h-1.5 rounded-full bg-[#163b6b]" style={{ width: `${(Math.max(0, v.netSales) / vehicleSalesMax) * 100}%` }} />
                            </div>
                            <span className="tabular-nums font-semibold whitespace-nowrap">{formatCurrency(v.netSales)}</span>
                          </div>
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(v.salesCount)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatCurrency(v.grossProfit)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-rose-600">{formatCurrency(v.tripExpenses + v.otherVehicleCosts + v.stockLoss)}</td>
                        <td className={`py-2 text-right tabular-nums font-bold ${v.netProfit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{formatCurrency(v.netProfit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Row 3: Sales by Category + Sales by Customer */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-[#163b6b]" />
                Sales by Product Category
              </CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Revenue mix across beverage lines
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {categoryBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No category sales data yet.
              </p>
            ) : (
              categoryBreakdown.map((item) => (
                <div key={item.category} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-800 truncate pr-2">
                      {item.category}
                    </span>
                    <span className="tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrency(item.revenue)} ({item.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#163b6b]"
                      style={{ width: `${Math.max(4, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#163b6b]" />
                Sales by Customer
              </CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Top wholesale accounts by revenue
              </p>
            </div>
            <Link
              href="/customers"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#163b6b]"
            >
              All <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-slate-100">
              {topCustomers.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  No customer sales recorded yet.
                </p>
              ) : (
                topCustomers.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between px-5 py-3 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-slate-900 truncate">
                        {c.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {c.orders} {c.orders === 1 ? "order" : "orders"} · AR{" "}
                        {formatCurrency(c.ar)}
                      </p>
                    </div>
                    <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(c.revenue)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Full-Width Recent Orders & Sales with Filters */}
      <div className="w-full">
        <Card>
          <CardHeader className="pb-3">
            <div>
              <CardTitle>Recent Orders &amp; Sales</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Filterable live feed of orders and issued invoices
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant={recentTab === "orders" ? "default" : "outline"}
                onClick={() => {
                  setRecentTab("orders");
                  setRecentStatus("All");
                }}
              >
                Recent Orders
              </Button>
              <Button
                size="sm"
                variant={recentTab === "sales" ? "default" : "outline"}
                onClick={() => {
                  setRecentTab("sales");
                  setRecentStatus("All");
                }}
              >
                Recent Sales
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={recentSearch}
                  onChange={(e) => setRecentSearch(e.target.value)}
                  placeholder={
                    recentTab === "orders"
                      ? "Search order # or customer..."
                      : "Search invoice # or customer..."
                  }
                  className="pl-8 h-9 text-xs"
                />
              </div>
              <Select
                aria-label="Filter recent status"
                value={recentStatus}
                onChange={(e) => setRecentStatus(e.target.value)}
                className="h-9 text-xs"
              >
                <option value="All">All Statuses</option>
                {recentTab === "orders" ? (
                  <>
                    <option value="Draft">Draft</option>
                    <option value="Pending Confirmation">Pending Confirmation</option>
                    <option value="Confirmed">Confirmed</option>
                    <option value="Dispatched">Dispatched</option>
                    <option value="Delivered">Delivered</option>
                    <option value="Completed">Completed</option>
                  </>
                ) : (
                  <>
                    <option value="Paid">Paid</option>
                    <option value="Partially Paid">Partially Paid</option>
                    <option value="Unpaid">Unpaid</option>
                    <option value="Overdue">Overdue</option>
                  </>
                )}
              </Select>
            </div>

            {recentTab === "orders" ? (
              <DataTable
                data={filteredRecentOrders}
                columns={recentOrderCols}
                keyExtractor={(o) => o.id}
                compact
                pageSize={5}
              />
            ) : (
              <DataTable
                data={filteredRecentSales}
                columns={recentSaleCols}
                keyExtractor={(i) => i.id}
                compact
                pageSize={5}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5: Inventory Overview */}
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
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
