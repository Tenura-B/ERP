"use client";

import * as React from "react";
import { Download, Printer } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatNumber,
  formatUnitsFromBottles,
} from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { computeFinancialSummary } from "@/lib/financial-helpers";

type ReportType =
  | "sales"
  | "pnl"
  | "brand"
  | "customer"
  | "inventory"
  | "expiry"
  | "delivery";

function csvCell(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ReportsView() {
  const { state, getProductStock } = useErp();
  const todayStr = useLocalTodayIso();
  const [report, setReport] = React.useState<ReportType>("sales");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");

  const salesSummary = React.useMemo(() => {
    const invoiceById = new Map(state.invoices.map((inv) => [inv.id, inv]));
    const validOrders = state.orders
      .filter((o) => {
        if (o.orderType !== "Sales Order" || o.status === "Cancelled") return false;
        const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
        if (linked?.status === "Voided") return false;
        if (fromDate && o.orderDate < fromDate) return false;
        if (toDate && o.orderDate > toDate) return false;
        return true;
      })
      .map((o) => {
        const linked = o.invoiceId ? invoiceById.get(o.invoiceId) : undefined;
        const credit = linked ? linked.creditNoteAmount : 0;
        return { ...o, netAmount: Math.max(0, o.totalAmount - credit) };
      });
    const totalSales = validOrders.reduce((s, o) => s + o.netAmount, 0);
    const uniqueDays = new Set(validOrders.map((o) => o.orderDate)).size || 1;
    const avgDaily = Math.round(totalSales / uniqueDays);
    const thisMonthPrefix = todayStr.slice(0, 7);
    const monthlySales = thisMonthPrefix
      ? validOrders
          .filter((o) => o.orderDate.startsWith(thisMonthPrefix))
          .reduce((s, o) => s + o.netAmount, 0)
      : 0;
    return { totalSales, avgDaily, monthlySales, validOrders };
  }, [state.orders, state.invoices, fromDate, toDate, todayStr]);

  const pnl = React.useMemo(
    () =>
      computeFinancialSummary(state, {
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
    [state, fromDate, toDate]
  );

  const brandSummary = React.useMemo(() => {
    const map = new Map<
      string,
      { brand: string; skus: number; stockValue: number; casesAvail: number }
    >();
    for (const p of state.products) {
      const s = getProductStock(p.id);
      const prev = map.get(p.brand) ?? {
        brand: p.brand,
        skus: 0,
        stockValue: 0,
        casesAvail: 0,
      };
      if (p.active) prev.skus += 1;
      prev.stockValue += s.stockValue;
      prev.casesAvail += Math.floor(
        s.availableBottles / Math.max(1, p.bottlesPerCase)
      );
      map.set(p.brand, prev);
    }
    return [...map.values()];
  }, [state.products, getProductStock]);

  const expiryBatches = React.useMemo(
    () =>
      state.batches.filter(
        (b) =>
          (todayStr &&
            b.onHandBottles > 0 &&
            daysUntil(b.expiryDate, todayStr) <= 60) ||
          b.damagedBottles > 0
      ),
    [state.batches, todayStr]
  );

  const filteredDeliveries = React.useMemo(
    () =>
      state.deliveries.filter((d) => {
        if (fromDate && d.dispatchDate < fromDate) return false;
        if (toDate && d.dispatchDate > toDate) return false;
        return true;
      }),
    [state.deliveries, fromDate, toDate]
  );

  const exportCsv = () => {
    let header = "";
    let bodyRows: string[] = [];

    if (report === "pnl") {
      header = "Line,AmountLKR";
      bodyRows = [
        ["Revenue", pnl.revenue],
        ["COGS", pnl.cogs],
        ["Gross Profit", pnl.grossProfit],
        ["Operating Expenses", pnl.operatingExpenses],
        ["Stock Losses", pnl.stockLosses],
        ["Net Profit", pnl.netProfit],
      ].map(([l, v]) => `${csvCell(l)},${csvCell(v)}`);
    } else if (report === "sales") {
      header = "OrderNumber,Customer,OrderDate,PaymentType,Status,NetTotalLKR";
      bodyRows = salesSummary.validOrders.map((o) =>
        [
          csvCell(o.orderNumber),
          csvCell(
            state.customers.find((c) => c.id === o.customerId)?.name ?? ""
          ),
          csvCell(o.orderDate),
          csvCell(o.paymentType),
          csvCell(o.status),
          csvCell(o.netAmount),
        ].join(",")
      );
    } else if (report === "brand") {
      header = "Brand,ActiveSKUs,AvailableCases,StockValueLKR";
      bodyRows = brandSummary.map((b) =>
        [
          csvCell(b.brand),
          csvCell(b.skus),
          csvCell(b.casesAvail),
          csvCell(b.stockValue),
        ].join(",")
      );
    } else if (report === "customer") {
      header =
        "Code,Customer,Category,PaymentTerms,CreditLimitLKR,OutstandingLKR";
      bodyRows = state.customers.map((c) =>
        [
          csvCell(c.code),
          csvCell(c.name),
          csvCell(c.category),
          csvCell(c.paymentTerms),
          csvCell(c.creditLimit),
          csvCell(c.outstandingBalance),
        ].join(",")
      );
    } else if (report === "expiry") {
      header = "BatchNumber,Product,Zone,ExpiryDate,OnHandBottles,DamagedBottles";
      bodyRows = expiryBatches.map((b) =>
        [
          csvCell(b.batchNumber),
          csvCell(
            state.products.find((p) => p.id === b.productId)?.name ?? ""
          ),
          csvCell(b.warehouseZone),
          csvCell(b.expiryDate),
          csvCell(b.onHandBottles),
          csvCell(b.damagedBottles),
        ].join(",")
      );
    } else if (report === "delivery") {
      header = "DeliveryNumber,Route,DispatchDate,Status,Stops,DeliveredStops,CashCollectedLKR";
      bodyRows = filteredDeliveries.map((d) =>
        [
          csvCell(d.deliveryNumber),
          csvCell(d.routeName),
          csvCell(d.dispatchDate),
          csvCell(d.status),
          csvCell(d.stops.length),
          csvCell(d.stops.filter((s) => s.status === "Delivered").length),
          csvCell(d.stops.reduce((s, x) => s + x.cashCollected, 0)),
        ].join(",")
      );
    } else {
      header = "SKU,Product,Brand,OnHandBottles,AvailableBottles,StockValueLKR";
      bodyRows = state.products.map((p) => {
        const s = getProductStock(p.id);
        return [
          csvCell(p.sku),
          csvCell(p.name),
          csvCell(p.brand),
          csvCell(s.onHandBottles),
          csvCell(s.availableBottles),
          csvCell(s.stockValue),
        ].join(",");
      });
    }

    const csv = [header, ...bodyRows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drinkflow-erp-report-${report}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics"
        description="Operational sales, brand, customer, inventory valuation, expiry/damage, and delivery performance reports."
        actions={
          <div className="flex gap-2 no-print">
            <Button variant="outline" onClick={exportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Report
            </Button>
          </div>
        }
      />

      <Card>
        <CardContent className="pt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              active={report}
              onChange={setReport}
              tabs={[
                { id: "sales", label: "Sales Summary" },
                { id: "pnl", label: "Profit & Loss" },
                { id: "brand", label: "Brand & Product" },
                { id: "customer", label: "Customer & AR" },
                { id: "inventory", label: "Inventory & Movements" },
                { id: "expiry", label: "Expiry & Damaged" },
                { id: "delivery", label: "Delivery Performance" },
              ]}
            />
            {(report === "sales" || report === "pnl" || report === "delivery") && (
              <div className="flex items-center gap-2 text-xs no-print">
                <span className="text-slate-500">From</span>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-8 w-36 text-xs"
                />
                <span className="text-slate-500">To</span>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-8 w-36 text-xs"
                />
                {(fromDate || toDate) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setFromDate("");
                      setToDate("");
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            )}
          </div>

          {report === "pnl" && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                {fromDate || toDate
                  ? `Period: ${fromDate || "start"} to ${toDate || "today"}`
                  : "Period: all time"}
                . Excludes Draft, Rejected and Cancelled orders.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["Revenue (net of credits & returns)", pnl.revenue],
                  ["Cost of Goods Sold", pnl.cogs],
                  ["Gross Profit", pnl.grossProfit],
                  ["Operating Expenses", pnl.operatingExpenses],
                  ["Stock Losses (van)", pnl.stockLosses],
                  ["Net Profit", pnl.netProfit],
                ].map(([label, val]) => (
                  <Card key={label as string} className="p-4 border-slate-200">
                    <p className="text-xs text-slate-500">{label}</p>
                    <p
                      className={`mt-1 text-lg font-bold tabular-nums break-words ${
                        (val as number) < 0 ? "text-rose-600" : "text-slate-900"
                      }`}
                    >
                      {formatCurrency(val as number)}
                    </p>
                  </Card>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Gross margin:{" "}
                {pnl.revenue > 0
                  ? `${((pnl.grossProfit / pnl.revenue) * 100).toFixed(1)}%`
                  : "—"}{" "}
                · Net margin:{" "}
                {pnl.revenue > 0
                  ? `${((pnl.netProfit / pnl.revenue) * 100).toFixed(1)}%`
                  : "—"}
              </p>
            </div>
          )}

          {report === "sales" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Card className="p-4 border-slate-200">
                  <p className="text-xs text-slate-500">Average Order Day</p>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {formatCurrency(salesSummary.avgDaily)}
                  </p>
                </Card>
                <Card className="p-4 border-slate-200">
                  <p className="text-xs text-slate-500">Net Sales (Filtered)</p>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {formatCurrency(salesSummary.totalSales)}
                  </p>
                </Card>
                <Card className="p-4 border-slate-200">
                  <p className="text-xs text-slate-500">Current Month Sales</p>
                  <p className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(salesSummary.monthlySales)}
                  </p>
                </Card>
              </div>
              <DataTable
                data={salesSummary.validOrders}
                keyExtractor={(o) => o.id}
                columns={[
                  {
                    key: "ord",
                    header: "Order #",
                    sortValue: (o) => o.orderNumber,
                    cell: (o) => o.orderNumber,
                  },
                  {
                    key: "cust",
                    header: "Customer",
                    cell: (o) =>
                      state.customers.find((c) => c.id === o.customerId)?.name,
                  },
                  {
                    key: "date",
                    header: "Date",
                    sortValue: (o) => o.orderDate,
                    cell: (o) => formatDate(o.orderDate),
                  },
                  { key: "pay", header: "Terms", cell: (o) => o.paymentType },
                  {
                    key: "amt",
                    header: "Net Value",
                    align: "right",
                    sortValue: (o) => o.netAmount,
                    cell: (o) => (
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(o.netAmount)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {report === "brand" && (
            <DataTable
              data={brandSummary}
              keyExtractor={(b) => b.brand}
              columns={[
                { key: "brand", header: "Brand", cell: (b) => b.brand },
                { key: "skus", header: "SKUs", align: "center", cell: (b) => b.skus },
                {
                  key: "cases",
                  header: "Available Cases",
                  align: "right",
                  cell: (b) => formatNumber(b.casesAvail),
                },
                {
                  key: "val",
                  header: "Stock Value",
                  align: "right",
                  cell: (b) => (
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(b.stockValue)}
                    </span>
                  ),
                },
              ]}
            />
          )}

          {report === "customer" && (
            <DataTable
              data={state.customers}
              keyExtractor={(c) => c.id}
              columns={[
                { key: "name", header: "Customer", cell: (c) => c.name },
                { key: "cat", header: "Category", cell: (c) => c.category },
                { key: "terms", header: "Terms", cell: (c) => c.paymentTerms },
                {
                  key: "limit",
                  header: "Credit Limit",
                  align: "right",
                  cell: (c) => formatCurrency(c.creditLimit),
                },
                {
                  key: "out",
                  header: "Outstanding",
                  align: "right",
                  cell: (c) => (
                    <span className="font-semibold text-amber-700 tabular-nums">
                      {formatCurrency(c.outstandingBalance)}
                    </span>
                  ),
                },
              ]}
            />
          )}

          {report === "inventory" && (
            <DataTable
              data={state.products}
              keyExtractor={(p) => p.id}
              columns={[
                { key: "sku", header: "SKU", cell: (p) => p.sku },
                { key: "name", header: "Product", cell: (p) => p.name },
                {
                  key: "onhand",
                  header: "On Hand",
                  align: "right",
                  cell: (p) =>
                    formatUnitsFromBottles(
                      getProductStock(p.id).onHandBottles,
                      p.bottlesPerCase
                    ),
                },
                {
                  key: "val",
                  header: "Valuation",
                  align: "right",
                  cell: (p) =>
                    formatCurrency(getProductStock(p.id).stockValue),
                },
              ]}
            />
          )}

          {report === "expiry" && (
            <DataTable
              data={expiryBatches}
              keyExtractor={(b) => b.id}
              columns={[
                {
                  key: "batch",
                  header: "Batch #",
                  sortValue: (b) => b.batchNumber,
                  cell: (b) => b.batchNumber,
                },
                {
                  key: "prod",
                  header: "Product",
                  cell: (b) =>
                    state.products.find((p) => p.id === b.productId)?.name,
                },
                {
                  key: "exp",
                  header: "Expiry Date",
                  sortValue: (b) => b.expiryDate,
                  cell: (b) => formatDate(b.expiryDate),
                },
                {
                  key: "dmg",
                  header: "Damaged Bottles",
                  align: "right",
                  sortValue: (b) => b.damagedBottles,
                  cell: (b) => b.damagedBottles,
                },
                {
                  key: "status",
                  header: "Risk",
                  cell: (b) => {
                    const days = daysUntil(b.expiryDate, todayStr);
                    const label =
                      b.onHandBottles > 0 && days <= 0
                        ? "Expired"
                        : b.onHandBottles > 0 && days <= 30
                          ? "Expiring Soon"
                          : b.damagedBottles > 0
                            ? "Damaged"
                            : "Expiring Soon";
                    return <StatusBadge status={label} />;
                  },
                },
              ]}
            />
          )}

          {report === "delivery" && (
            <div className="space-y-4">
              <CardHeader className="px-0 pt-0">
                <CardTitle>Fleet Delivery &amp; Cash Collection Report</CardTitle>
              </CardHeader>
              <DataTable
                data={filteredDeliveries}
                keyExtractor={(d) => d.id}
                columns={[
                  { key: "num", header: "Delivery #", cell: (d) => d.deliveryNumber },
                  { key: "route", header: "Route", cell: (d) => d.routeName },
                  {
                    key: "stops",
                    header: "Completed Stops",
                    align: "center",
                    cell: (d) =>
                      `${d.stops.filter((s) => s.status === "Delivered" || s.status === "Partial").length}/${d.stops.length}`,
                  },
                  {
                    key: "cash",
                    header: "COD Collected",
                    align: "right",
                    cell: (d) =>
                      formatCurrency(
                        d.stops.reduce((s, x) => s + x.cashCollected, 0)
                      ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    cell: (d) => <StatusBadge status={d.status} />,
                  },
                ]}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
