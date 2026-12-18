"use client";

import * as React from "react";
import { Download, Printer } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Input, Select } from "@/components/ui/form-controls";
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
import { tripOnRoute } from "@/lib/route-insights";
import {
  bucketKey,
  bucketLabel,
  exportWorkbook,
  inRange,
  periodRange,
  type Grouping,
  type PeriodPreset,
  type SheetSpec,
} from "@/lib/report-export";

type ReportType =
  | "sales"
  | "pnl"
  | "brand"
  | "customer"
  | "inventory"
  | "expiry"
  | "routes"
  | "cheques"
  | "payments"
  | "trips";

const DATED: ReportType[] = ["sales", "pnl", "routes", "cheques", "payments", "trips"];

export function ReportsView() {
  const { state, getProductStock } = useErp();
  const todayStr = useLocalTodayIso();
  const [report, setReport] = React.useState<ReportType>("sales");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [preset, setPreset] = React.useState<PeriodPreset>("all");
  const [grouping, setGrouping] = React.useState<Grouping>("day");
  const [exporting, setExporting] = React.useState(false);

  const applyPreset = (p: PeriodPreset) => {
    setPreset(p);
    if (p === "custom") return;
    const r = periodRange(p, todayStr);
    setFromDate(r.from);
    setToDate(r.to);
  };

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

  const periodLabel =
    fromDate || toDate ? `${fromDate || "start"} to ${toDate || "today"}` : "All time";

  const salesByPeriod = React.useMemo(() => {
    const map = new Map<string, { key: string; orders: number; sales: number }>();
    for (const o of salesSummary.validOrders) {
      const k = bucketKey(o.orderDate, grouping);
      const e = map.get(k) ?? { key: k, orders: 0, sales: 0 };
      e.orders += 1;
      e.sales += o.netAmount;
      map.set(k, e);
    }
    return [...map.values()]
      .sort((a, b) => b.key.localeCompare(a.key))
      .map((e) => ({ ...e, label: bucketLabel(e.key, grouping), avg: e.orders ? Math.round(e.sales / e.orders) : 0 }));
  }, [salesSummary.validOrders, grouping]);

  const routeRows = React.useMemo(() => {
    const invByOrder = new Map(state.invoices.map((i) => [i.orderId, i]));
    return (state.routePlans ?? []).map((r) => {
      const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
      const orders = state.orders.filter(
        (o) => o.routeId === r.id && o.status !== "Cancelled" && inRange(o.orderDate, fromDate, toDate)
      );
      const billSales = orders.reduce((a, o) => a + o.totalAmount, 0);
      const collected = orders.reduce((a, o) => a + (invByOrder.get(o.id)?.paidAmount ?? 0), 0);
      const trips = (state.routeTrips ?? []).filter(
        (t) => tripOnRoute(t, r) && t.status !== "Cancelled" && inRange(t.tripDate, fromDate, toDate)
      );
      const tripSales = trips.reduce((a, t) => a + t.summary.sales, 0);
      const sales = Math.max(billSales, tripSales);
      const cheques = (state.cheques ?? []).filter(
        (c) => c.routeId === r.id && inRange(c.receivedDate, fromDate, toDate)
      );
      return {
        route: r.name,
        lorry: vehicle?.registrationNumber ?? "—",
        rep: r.repName || "—",
        outlets: state.customers.filter((c) => c.routeId === r.id).length,
        bills: Math.max(orders.length, trips.reduce((a, t) => a + t.summary.salesCount, 0)),
        sales,
        collected,
        outstanding: Math.max(0, sales - collected),
        cheques: cheques.length,
        chequeValue: cheques.reduce((a, c) => a + c.amount, 0),
        trips: trips.length,
        expenses: trips.reduce((a, t) => a + t.summary.expenses, 0),
        profit: trips.reduce((a, t) => a + t.summary.netProfit, 0),
      };
    });
  }, [state, fromDate, toDate]);

  const chequeRows = React.useMemo(
    () =>
      (state.cheques ?? [])
        .filter((c) => inRange(c.receivedDate, fromDate, toDate))
        .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))
        .map((c) => ({
          ...c,
          customer: state.customers.find((x) => x.id === c.customerId)?.name ?? "",
          route: (state.routePlans ?? []).find((r) => r.id === c.routeId)?.name ?? "",
        })),
    [state.cheques, state.customers, state.routePlans, fromDate, toDate]
  );

  const paymentRows = React.useMemo(
    () =>
      state.customerPayments
        .filter((p) => inRange(p.date, fromDate, toDate))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((p) => ({
          ...p,
          customer: state.customers.find((c) => c.id === p.customerId)?.name ?? "",
        })),
    [state.customerPayments, state.customers, fromDate, toDate]
  );

  const paymentsByMethod = React.useMemo(() => {
    const map = new Map<string, { method: string; count: number; amount: number }>();
    for (const p of paymentRows) {
      if (p.status === "Reversed") continue;
      const sign = p.type === "Refund" ? -1 : 1;
      const e = map.get(p.method) ?? { method: p.method, count: 0, amount: 0 };
      e.count += 1;
      e.amount += sign * p.amount;
      map.set(p.method, e);
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }, [paymentRows]);

  const tripRows = React.useMemo(
    () =>
      (state.routeTrips ?? [])
        .filter((t) => inRange(t.tripDate, fromDate, toDate))
        .sort((a, b) => b.tripDate.localeCompare(a.tripDate)),
    [state.routeTrips, fromDate, toDate]
  );

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const sheets: SheetSpec[] = [];
      const summary: [string, string | number][] = [
        ["Period", periodLabel],
        ["Generated", new Date().toLocaleString()],
      ];
      let title = "Report";

      if (report === "sales") {
        title = "Sales Summary";
        summary.push(["Net sales", salesSummary.totalSales], ["Orders", salesSummary.validOrders.length], ["Grouped by", grouping]);
        sheets.push({
          name: `Sales by ${grouping}`,
          columns: [
            { header: "Period", key: "label", width: 22 },
            { header: "Orders", key: "orders", type: "int", total: true },
            { header: "Net Sales (LKR)", key: "sales", type: "money", total: true, width: 18 },
            { header: "Avg Order (LKR)", key: "avg", type: "money", width: 18 },
          ],
          rows: salesByPeriod,
        });
        sheets.push({
          name: "Orders",
          columns: [
            { header: "Order #", key: "orderNumber", width: 18 },
            { header: "Customer", key: "customer", width: 30 },
            { header: "Date", key: "orderDate", width: 14 },
            { header: "Terms", key: "paymentType", width: 12 },
            { header: "Status", key: "status", width: 14 },
            { header: "Net Value (LKR)", key: "netAmount", type: "money", total: true, width: 18 },
          ],
          rows: salesSummary.validOrders.map((o) => ({
            orderNumber: o.orderNumber,
            customer: state.customers.find((c) => c.id === o.customerId)?.name ?? "",
            orderDate: o.orderDate,
            paymentType: o.paymentType,
            status: o.status,
            netAmount: o.netAmount,
          })),
        });
      } else if (report === "pnl") {
        title = "Profit & Loss";
        sheets.push({
          name: "Profit & Loss",
          columns: [
            { header: "Line", key: "line", width: 34 },
            { header: "Amount (LKR)", key: "amount", type: "money", width: 18 },
          ],
          rows: [
            { line: "Revenue (net of credits & returns)", amount: pnl.revenue },
            { line: "Cost of Goods Sold", amount: pnl.cogs },
            { line: "Gross Profit", amount: pnl.grossProfit },
            { line: "Operating Expenses", amount: pnl.operatingExpenses },
            { line: "Stock Losses (van)", amount: pnl.stockLosses },
            { line: "Net Profit", amount: pnl.netProfit },
          ],
        });
        summary.push(["Net profit", pnl.netProfit]);
      } else if (report === "brand") {
        title = "Brand & Product";
        sheets.push({
          name: "Brands",
          columns: [
            { header: "Brand", key: "brand", width: 26 },
            { header: "Active SKUs", key: "skus", type: "int", total: true },
            { header: "Available Cases", key: "casesAvail", type: "int", total: true },
            { header: "Stock Value (LKR)", key: "stockValue", type: "money", total: true, width: 20 },
          ],
          rows: brandSummary,
        });
      } else if (report === "customer") {
        title = "Customer & AR";
        sheets.push({
          name: "Customers",
          columns: [
            { header: "Code", key: "code", width: 12 },
            { header: "Customer", key: "name", width: 32 },
            { header: "Category", key: "category", width: 16 },
            { header: "Terms", key: "paymentTerms", width: 12 },
            { header: "Credit Limit (LKR)", key: "creditLimit", type: "money", total: true, width: 20 },
            { header: "Outstanding (LKR)", key: "outstandingBalance", type: "money", total: true, width: 20 },
          ],
          rows: state.customers,
        });
      } else if (report === "expiry") {
        title = "Expiry & Damaged";
        sheets.push({
          name: "Batches",
          columns: [
            { header: "Batch #", key: "batchNumber", width: 18 },
            { header: "Product", key: "product", width: 30 },
            { header: "Quarantined", key: "quarantined", width: 13 },
            { header: "Expiry", key: "expiryDate", width: 14 },
            { header: "On Hand (bottles)", key: "onHandBottles", type: "int", total: true, width: 18 },
            { header: "Damaged (bottles)", key: "damagedBottles", type: "int", total: true, width: 18 },
          ],
          rows: expiryBatches.map((b) => ({
            batchNumber: b.batchNumber,
            product: state.products.find((p) => p.id === b.productId)?.name ?? "",
            quarantined: b.quarantined ? "Yes" : "No",
            expiryDate: b.expiryDate,
            onHandBottles: b.onHandBottles,
            damagedBottles: b.damagedBottles,
          })),
        });
      } else if (report === "routes") {
        title = "Routes & Lorries";
        summary.push(["Routes", routeRows.length], ["Total sales", routeRows.reduce((a, r) => a + r.sales, 0)]);
        sheets.push({
          name: "Routes",
          columns: [
            { header: "Route", key: "route", width: 28 },
            { header: "Lorry", key: "lorry", width: 14 },
            { header: "Rep", key: "rep", width: 18 },
            { header: "Outlets", key: "outlets", type: "int", total: true },
            { header: "Bills", key: "bills", type: "int", total: true },
            { header: "Sales (LKR)", key: "sales", type: "money", total: true, width: 16 },
            { header: "Collected (LKR)", key: "collected", type: "money", total: true, width: 16 },
            { header: "Outstanding (LKR)", key: "outstanding", type: "money", total: true, width: 18 },
            { header: "Cheques", key: "cheques", type: "int", total: true },
            { header: "Cheque Value (LKR)", key: "chequeValue", type: "money", total: true, width: 18 },
            { header: "Trips", key: "trips", type: "int", total: true },
            { header: "Expenses (LKR)", key: "expenses", type: "money", total: true, width: 16 },
            { header: "Net Profit (LKR)", key: "profit", type: "money", total: true, width: 16 },
          ],
          rows: routeRows,
        });
      } else if (report === "cheques") {
        title = "Cheques Register";
        summary.push(["Cheques", chequeRows.length], ["Total value", chequeRows.reduce((a, c) => a + c.amount, 0)]);
        sheets.push({
          name: "Cheques",
          columns: [
            { header: "Cheque #", key: "chequeNumber", width: 14 },
            { header: "Bank", key: "bankName", width: 22 },
            { header: "Branch", key: "branch", width: 16 },
            { header: "Customer", key: "customer", width: 30 },
            { header: "Route", key: "route", width: 24 },
            { header: "Received", key: "receivedDate", width: 13 },
            { header: "Cheque Date", key: "chequeDate", width: 13 },
            { header: "Status", key: "status", width: 12 },
            { header: "Deposited", key: "depositedDate", width: 13 },
            { header: "Cleared", key: "clearedDate", width: 13 },
            { header: "Returned", key: "returnedDate", width: 13 },
            { header: "Return Reason", key: "returnReason", width: 26 },
            { header: "Collected By", key: "collectedBy", width: 18 },
            { header: "Amount (LKR)", key: "amount", type: "money", total: true, width: 16 },
          ],
          rows: chequeRows,
        });
      } else if (report === "payments") {
        title = "Payments";
        summary.push(["Receipts", paymentRows.length]);
        sheets.push({
          name: "By method",
          columns: [
            { header: "Method", key: "method", width: 22 },
            { header: "Receipts", key: "count", type: "int", total: true },
            { header: "Net Amount (LKR)", key: "amount", type: "money", total: true, width: 18 },
          ],
          rows: paymentsByMethod,
        });
        sheets.push({
          name: "Receipts",
          columns: [
            { header: "Receipt #", key: "receiptNumber", width: 16 },
            { header: "Date", key: "date", width: 13 },
            { header: "Customer", key: "customer", width: 30 },
            { header: "Type", key: "type", width: 10 },
            { header: "Method", key: "method", width: 16 },
            { header: "Status", key: "status", width: 11 },
            { header: "Reference", key: "reference", width: 26 },
            { header: "Collected By", key: "collectedBy", width: 18 },
            { header: "Amount (LKR)", key: "amount", type: "money", width: 16 },
          ],
          rows: paymentRows.map((p) => ({ ...p, type: p.type ?? "Payment", status: p.status ?? "Posted" })),
        });
      } else if (report === "trips") {
        title = "Van Trips";
        summary.push(["Trips", tripRows.length], ["Total sales", tripRows.reduce((a, t) => a + t.summary.sales, 0)]);
        sheets.push({
          name: "Trips",
          columns: [
            { header: "Trip #", key: "tripNumber", width: 16 },
            { header: "Date", key: "tripDate", width: 13 },
            { header: "Route", key: "routeName", width: 26 },
            { header: "Lorry", key: "lorry", width: 14 },
            { header: "Driver", key: "driver", width: 20 },
            { header: "Status", key: "status", width: 12 },
            { header: "Bills", key: "salesCount", type: "int", total: true },
            { header: "Sales (LKR)", key: "sales", type: "money", total: true, width: 16 },
            { header: "Cash Sales (LKR)", key: "cashSales", type: "money", total: true, width: 16 },
            { header: "Credit Sales (LKR)", key: "creditSales", type: "money", total: true, width: 18 },
            { header: "Returns (LKR)", key: "returns", type: "money", total: true, width: 15 },
            { header: "Expenses (LKR)", key: "expenses", type: "money", total: true, width: 16 },
            { header: "Stock Loss (LKR)", key: "stockLoss", type: "money", total: true, width: 16 },
            { header: "Net Profit (LKR)", key: "netProfit", type: "money", total: true, width: 16 },
            { header: "Cash Handed In (LKR)", key: "cashHandedIn", type: "money", total: true, width: 20 },
            { header: "Cash Variance (LKR)", key: "cashVariance", type: "money", total: true, width: 19 },
          ],
          rows: tripRows.map((t) => ({
            tripNumber: t.tripNumber,
            tripDate: t.tripDate,
            routeName: t.routeName,
            lorry: t.vehicleRegistration,
            driver: t.driverName,
            status: t.status,
            salesCount: t.summary.salesCount,
            sales: t.summary.sales,
            cashSales: t.summary.cashSales,
            creditSales: t.summary.creditSales,
            returns: t.summary.returns,
            expenses: t.summary.expenses,
            stockLoss: t.summary.stockLoss,
            netProfit: t.summary.netProfit,
            cashHandedIn: t.cashHandedIn,
            cashVariance: t.cashVariance,
          })),
        });
      } else {
        title = "Inventory & Movements";
        sheets.push({
          name: "Inventory",
          columns: [
            { header: "SKU", key: "sku", width: 16 },
            { header: "Product", key: "name", width: 32 },
            { header: "Brand", key: "brand", width: 18 },
            { header: "On Hand (bottles)", key: "onHand", type: "int", total: true, width: 18 },
            { header: "Available (bottles)", key: "available", type: "int", total: true, width: 19 },
            { header: "Stock Value (LKR)", key: "value", type: "money", total: true, width: 18 },
          ],
          rows: state.products.map((p) => {
            const st = getProductStock(p.id);
            return {
              sku: p.sku,
              name: p.name,
              brand: p.brand,
              onHand: st.onHandBottles,
              available: st.availableBottles,
              value: st.stockValue,
            };
          }),
        });
      }

      await exportWorkbook({
        filename: `drinkflow-${report}-${todayStr || "report"}.xlsx`,
        summaryTitle: `Samsons Distributing OS — ${title}`,
        summary,
        sheets,
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics"
        description="Sales, profit, routes, cheques, payments, trips, inventory and expiry reports. Export any report to Excel."
        actions={
          <div className="flex gap-2 no-print">
            <Button variant="outline" onClick={exportXlsx} disabled={exporting}>
              <Download className="h-4 w-4" />
              {exporting ? "Preparing..." : "Export Excel"}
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
                { id: "routes", label: "Routes & Lorries" },
                { id: "trips", label: "Van Trips" },
                { id: "payments", label: "Payments" },
                { id: "cheques", label: "Cheques" },
              ]}
            />
          </div>

          {DATED.includes(report) && (
            <div className="flex flex-wrap items-center gap-2 text-xs no-print">
              {(
                [
                  ["today", "Today"],
                  ["week", "This week"],
                  ["month", "This month"],
                  ["year", "This year"],
                  ["all", "All time"],
                  ["custom", "Custom"],
                ] as [PeriodPreset, string][]
              ).map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={preset === id ? "default" : "outline"}
                  onClick={() => applyPreset(id)}
                >
                  {label}
                </Button>
              ))}
              {preset === "custom" && (
                <>
                  <Input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                  <span className="text-slate-500">to</span>
                  <Input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </>
              )}
              {report === "sales" && (
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-slate-500">Group by</span>
                  <Select
                    value={grouping}
                    onChange={(e) => setGrouping(e.target.value as Grouping)}
                    className="h-8 w-28 text-xs"
                  >
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                    <option value="year">Year</option>
                  </Select>
                </span>
              )}
              <span className="text-slate-400">Period: {periodLabel}</span>
            </div>
          )}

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
                data={salesByPeriod}
                keyExtractor={(r) => r.key}
                columns={[
                  { key: "p", header: "Period", sortValue: (r) => r.key, cell: (r) => r.label },
                  { key: "o", header: "Orders", align: "right", cell: (r) => r.orders },
                  {
                    key: "s",
                    header: "Net Sales",
                    align: "right",
                    sortValue: (r) => r.sales,
                    cell: (r) => <span className="font-semibold tabular-nums">{formatCurrency(r.sales)}</span>,
                  },
                  { key: "a", header: "Avg Order", align: "right", cell: (r) => formatCurrency(r.avg) },
                ]}
              />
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

          {report === "routes" && (
            <DataTable
              data={routeRows}
              keyExtractor={(r) => r.route}
              columns={[
                { key: "r", header: "Route", cell: (r) => <span className="font-semibold">{r.route}</span> },
                { key: "l", header: "Lorry", cell: (r) => r.lorry },
                { key: "b", header: "Bills", align: "right", cell: (r) => r.bills },
                { key: "s", header: "Sales", align: "right", sortValue: (r) => r.sales, cell: (r) => formatCurrency(r.sales) },
                { key: "c", header: "Collected", align: "right", cell: (r) => formatCurrency(r.collected) },
                { key: "o", header: "Outstanding", align: "right", cell: (r) => <span className="text-amber-700">{formatCurrency(r.outstanding)}</span> },
                { key: "q", header: "Cheques", align: "right", cell: (r) => `${r.cheques} · ${formatCurrency(r.chequeValue)}` },
                { key: "e", header: "Expenses", align: "right", cell: (r) => formatCurrency(r.expenses) },
                { key: "p", header: "Net Profit", align: "right", cell: (r) => formatCurrency(r.profit) },
              ]}
            />
          )}

          {report === "trips" && (
            <DataTable
              data={tripRows}
              keyExtractor={(t) => t.id}
              columns={[
                { key: "n", header: "Trip #", sortValue: (t) => t.tripNumber, cell: (t) => t.tripNumber },
                { key: "d", header: "Date", sortValue: (t) => t.tripDate, cell: (t) => formatDate(t.tripDate) },
                { key: "l", header: "Lorry / Driver", cell: (t) => `${t.vehicleRegistration} · ${t.driverName}` },
                { key: "st", header: "Status", cell: (t) => <StatusBadge status={t.status} /> },
                { key: "s", header: "Sales", align: "right", sortValue: (t) => t.summary.sales, cell: (t) => formatCurrency(t.summary.sales) },
                { key: "e", header: "Expenses", align: "right", cell: (t) => formatCurrency(t.summary.expenses) },
                { key: "p", header: "Net Profit", align: "right", cell: (t) => formatCurrency(t.summary.netProfit) },
                { key: "v", header: "Cash Variance", align: "right", cell: (t) => formatCurrency(t.cashVariance) },
              ]}
            />
          )}

          {report === "payments" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {paymentsByMethod.map((m) => (
                  <Card key={m.method} className="p-4 border-slate-200">
                    <p className="text-xs text-slate-500">{m.method} · {m.count}</p>
                    <p className="mt-1 text-lg font-bold tabular-nums">{formatCurrency(m.amount)}</p>
                  </Card>
                ))}
              </div>
              <DataTable
                data={paymentRows}
                keyExtractor={(p) => p.id}
                columns={[
                  { key: "r", header: "Receipt #", sortValue: (p) => p.receiptNumber, cell: (p) => p.receiptNumber },
                  { key: "d", header: "Date", sortValue: (p) => p.date, cell: (p) => formatDate(p.date) },
                  { key: "c", header: "Customer", cell: (p) => p.customer },
                  { key: "m", header: "Method", cell: (p) => p.method },
                  { key: "st", header: "Status", cell: (p) => <StatusBadge status={p.status ?? "Posted"} /> },
                  { key: "a", header: "Amount", align: "right", sortValue: (p) => p.amount, cell: (p) => formatCurrency(p.amount) },
                ]}
              />
            </div>
          )}

          {report === "cheques" && (
            <DataTable
              data={chequeRows}
              keyExtractor={(c) => c.id}
              columns={[
                { key: "n", header: "Cheque #", sortValue: (c) => c.chequeNumber, cell: (c) => c.chequeNumber },
                { key: "b", header: "Bank", cell: (c) => c.bankName },
                { key: "c", header: "Customer", cell: (c) => c.customer },
                { key: "r", header: "Route", cell: (c) => c.route || "—" },
                { key: "d", header: "Cheque Date", sortValue: (c) => c.chequeDate, cell: (c) => formatDate(c.chequeDate) },
                { key: "st", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
                { key: "a", header: "Amount", align: "right", sortValue: (c) => c.amount, cell: (c) => formatCurrency(c.amount) },
              ]}
            />
          )}


        </CardContent>
      </Card>
    </div>
  );
}
