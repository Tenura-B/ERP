"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  Layers,
  PackageCheck,
  Receipt,
  RotateCcw,
  Search,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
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
  const [vehiclePeriod, setVehiclePeriod] = React.useState<"today" | "month">("month");

  // Recent Orders / Sales Filters
  const [recentTab, setRecentTab] = React.useState<"orders" | "sales">("orders");
  const [recentSearch, setRecentSearch] = React.useState("");
  const [recentStatus, setRecentStatus] = React.useState("All");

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

    const monthlyOrders = monthPrefix
      ? validSalesOrders.filter((o) => o.orderDate.startsWith(monthPrefix))
      : [];
    const monthlyRevenue = monthlyOrders.reduce(
      (s, o) => s + netOrderValue(o),
      0
    );

    const pendingOrdersCount = state.orders.filter((o) =>
      [
        "Draft",
        "Pending Approval",
        "Pending Confirmation",
        "On Hold",
      ].includes(o.status)
    ).length;

    const processingOrdersCount = state.orders.filter((o) =>
      [
        "Confirmed",
        "Partially Delivered",
      ].includes(o.status)
    ).length;

    const completedOrdersCount = state.orders.filter((o) =>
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
    const monthFinancial = monthPrefix
      ? computeFinancialSummary(state, monthPrefix)
      : financial;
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
  }, [state, getProductStock, todayStr, monthPrefix]);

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
      cell: (o) =>
        state.customers.find((c) => c.id === o.customerId)?.name ?? o.customerId,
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
        party: inv.customerNameSnapshot ?? cust?.name ?? "Customer",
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

    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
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
            Sales &amp; Operations Dashboard
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Live commercial overview of sales, orders, collections, inventory,
            and route fulfillment.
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

      {/* 8 Operational KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          title="Net Profit (This Month)"
          value={formatCurrency(metrics.monthNetProfit)}
          sublabel={`Gross ${formatCurrency(metrics.monthGrossProfit)} · All-time ${formatCurrency(metrics.allTimeNetProfit)}`}
          sublabelTone={metrics.monthNetProfit < 0 ? "negative" : "positive"}
          icon={metrics.monthNetProfit < 0 ? TrendingDown : TrendingUp}
          tone={metrics.monthNetProfit < 0 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Van Sales Today"
          value={formatCurrency(metrics.vanSalesToday)}
          sublabel={`${formatNumber(metrics.vanInvoicesToday)} invoices · ${formatNumber(metrics.vanTripsToday)} ${metrics.vanTripsToday === 1 ? "lorry" : "lorries"} out`}
          icon={Truck}
          tone="blue"
        />
        <KpiCard
          title="Total Sales"
          value={formatCurrency(metrics.totalSales)}
          sublabel={`${formatNumber(metrics.totalOrders)} active sales orders`}
          icon={Wallet}
          tone="navy"
        />
        <KpiCard
          title="Today's Sales"
          value={formatCurrency(metrics.todaysSales)}
          sublabel={`${formatNumber(metrics.todaysOrdersCount)} ${metrics.todaysOrdersCount === 1 ? "order" : "orders"} today`}
          icon={TrendingUp}
          tone="emerald"
        />
        <KpiCard
          title="Monthly Sales"
          value={formatCurrency(metrics.monthlyRevenue)}
          sublabel={`${formatNumber(metrics.monthlyOrdersCount)} ${metrics.monthlyOrdersCount === 1 ? "order" : "orders"} this month`}
          icon={DollarSign}
          tone="blue"
        />
        <KpiCard
          title="Total Orders"
          value={formatNumber(state.orders.length)}
          sublabel={`${formatNumber(metrics.totalOrders)} confirmed sales`}
          icon={ShoppingCart}
          tone="amber"
        />
        <KpiCard
          title="Pending Orders"
          value={formatNumber(metrics.pendingOrdersCount)}
          sublabel="Draft, hold & awaiting confirm"
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          title="Confirmed Orders"
          value={formatNumber(metrics.processingOrdersCount)}
          sublabel="Confirmed & awaiting dispatch"
          icon={FileText}
          tone="blue"
        />
        <KpiCard
          title="Completed Orders"
          value={formatNumber(metrics.completedOrdersCount)}
          sublabel="Dispatched & delivered"
          icon={CheckCircle2}
          tone="emerald"
        />
        <KpiCard
          title="Outstanding Payments"
          value={formatCurrency(metrics.outstandingPayments)}
          sublabel={`From ${formatNumber(metrics.customersWithBalance)} ${metrics.customersWithBalance === 1 ? "customer" : "customers"}`}
          icon={CreditCard}
          tone="purple"
        />
      </div>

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
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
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
                            {prod.brand} · {prod.bottlesPerCase} ea/cs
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
                      : `${formatNumber(brandTotals.availableCases)} cs · ${formatNumber(brandTotals.availableBottles)} ea`}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 6: Full-Width Recent Transactions */}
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
    </div>
  );
}
