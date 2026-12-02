"use client";

import * as React from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  Landmark,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency, formatDate } from "@/lib/utils";
import { computeFinancialSummary } from "@/lib/financial-helpers";

type AccTab = "overview" | "ar" | "ap" | "ledger";

interface LedgerEntry {
  id: string;
  date: string;
  type: "Income" | "Expense" | "Supplier Payment";
  reference: string;
  party: string;
  debit: number;
  credit: number;
}

export function AccountingView() {
  const { state } = useErp();
  const [tab, setTab] = React.useState<AccTab>("overview");

  const financial = React.useMemo(() => computeFinancialSummary(state), [state]);

  const ledgerRows: LedgerEntry[] = React.useMemo(() => {
    const payments: LedgerEntry[] = state.customerPayments
      .filter((p) => p.status !== "Reversed")
      .map((p) => ({
        id: p.id,
        date: p.date,
        type: "Income",
        reference: p.receiptNumber,
        party:
          state.customers.find((c) => c.id === p.customerId)?.name ?? p.customerId,
        debit: 0,
        credit: p.amount,
      }));

    const expenses: LedgerEntry[] = state.expenses.map((e) => ({
      id: e.id,
      date: e.date,
      type: "Expense",
      reference: e.category,
      party: e.paidTo,
      debit: e.amount,
      credit: 0,
    }));

    const supPays: LedgerEntry[] = state.supplierPayments.map((s) => ({
      id: s.id,
      date: s.date,
      type: "Supplier Payment",
      reference: s.paymentNumber,
      party:
        state.suppliers.find((x) => x.id === s.supplierId)?.name ?? s.supplierId,
      debit: s.amount,
      credit: 0,
    }));

    return [...payments, ...expenses, ...supPays].sort((a, b) =>
      b.date.localeCompare(a.date)
    );
  }, [
    state.customerPayments,
    state.expenses,
    state.supplierPayments,
    state.customers,
    state.suppliers,
  ]);

  const ledgerColumns: ColumnDef<LedgerEntry>[] = [
    {
      key: "date",
      header: "Date",
      sortValue: (r) => r.date,
      cell: (r) => formatDate(r.date),
    },
    {
      key: "type",
      header: "Type",
      sortValue: (r) => r.type,
      cell: (r) => <StatusBadge status={r.type} />,
    },
    {
      key: "ref",
      header: "Reference",
      sortValue: (r) => r.reference,
      cell: (r) => <span className="font-mono text-xs">{r.reference}</span>,
    },
    {
      key: "party",
      header: "Account / Payee",
      sortValue: (r) => r.party,
      cell: (r) => r.party,
    },
    {
      key: "debit",
      header: "Outflow (Debit)",
      align: "right",
      sortValue: (r) => r.debit,
      cell: (r) =>
        r.debit > 0 ? (
          <span className="text-rose-600 font-semibold tabular-nums">
            {formatCurrency(r.debit)}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "credit",
      header: "Inflow (Credit)",
      align: "right",
      sortValue: (r) => r.credit,
      cell: (r) =>
        r.credit > 0 ? (
          <span className="text-emerald-700 font-semibold tabular-nums">
            {formatCurrency(r.credit)}
          </span>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounting & Financial Management"
        description="Accounts receivable, accounts payable, cash & bank balances, Profit & Loss, and cash flow ledger computed from live database records."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Cash on Hand"
          value={formatCurrency(financial.cashBalance)}
          sublabel="Opening + cash inflows - cash outflows"
          icon={Wallet}
          tone="emerald"
        />
        <KpiCard
          title="Bank Balances"
          value={formatCurrency(financial.bankBalance)}
          sublabel="Opening + bank/transfer net cashflow"
          icon={Landmark}
          tone="navy"
        />
        <KpiCard
          title="Accounts Receivable (AR)"
          value={formatCurrency(financial.ar)}
          sublabel="Customer outstanding balances"
          icon={ArrowDownLeft}
          tone="amber"
        />
        <KpiCard
          title="Accounts Payable (AP)"
          value={formatCurrency(financial.ap)}
          sublabel="Supplier outstanding balances"
          icon={ArrowUpRight}
          tone="rose"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-5">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: "P&L & Cash Flow" },
              {
                id: "ar",
                label: "Accounts Receivable",
                count: state.customers.filter((c) => c.outstandingBalance > 0)
                  .length,
              },
              {
                id: "ap",
                label: "Accounts Payable",
                count: state.suppliers.filter((s) => s.outstandingPayable > 0)
                  .length,
              },
              { id: "ledger", label: "Transaction History", count: ledgerRows.length },
            ]}
          />

          {tab === "overview" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="border-slate-200">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Calculator className="h-4 w-4 text-[#163b6b]" />
                    Profit &amp; Loss Statement
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex justify-between py-1">
                    <span className="text-slate-600">Wholesale Beverage Revenue</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(financial.revenue)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-600">Cost of Goods Sold (COGS)</span>
                    <span className="text-rose-600 tabular-nums">
                      -{formatCurrency(financial.cogs)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold">
                    <span>Gross Profit</span>
                    <span className="tabular-nums">
                      {formatCurrency(financial.grossProfit)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-600">Operating Expenses</span>
                    <span className="text-rose-600 tabular-nums">
                      -{formatCurrency(financial.operatingExpenses)}
                    </span>
                  </div>
                  <div
                    className={`flex justify-between border-t border-slate-200 pt-2.5 text-sm font-bold ${
                      financial.netProfit >= 0
                        ? "text-emerald-700"
                        : "text-rose-600"
                    }`}
                  >
                    <span>Net Operating Profit</span>
                    <span className="tabular-nums">
                      {formatCurrency(financial.netProfit)}
                    </span>
                  </div>
                </CardContent>
              </Card>

              <Card className="border-slate-200">
                <CardHeader>
                  <CardTitle>Working Capital &amp; Cash Flow Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex justify-between rounded-lg bg-emerald-50/70 p-3">
                    <span className="font-medium text-emerald-800">
                      Total Liquid Cash &amp; Bank
                    </span>
                    <span className="font-bold text-emerald-800 tabular-nums">
                      {formatCurrency(
                        financial.cashBalance + financial.bankBalance
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-amber-50/70 p-3">
                    <span className="font-medium text-amber-800">
                      Net Receivables Less Payables (AR - AP)
                    </span>
                    <span className="font-bold text-amber-800 tabular-nums">
                      {formatCurrency(financial.ar - financial.ap)}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-slate-50 p-3">
                    <span className="font-medium text-slate-700">
                      Recorded Expense Outflows
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatCurrency(financial.operatingExpenses)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {tab === "ar" && (
            <DataTable
              data={state.customers.filter((c) => c.outstandingBalance > 0)}
              keyExtractor={(c) => c.id}
              columns={[
                { key: "name", header: "Customer", cell: (c) => c.name },
                { key: "cat", header: "Category", cell: (c) => c.category },
                { key: "terms", header: "Terms", cell: (c) => c.paymentTerms },
                {
                  key: "bal",
                  header: "Outstanding AR",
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

          {tab === "ap" && (
            <DataTable
              data={state.suppliers.filter((s) => s.outstandingPayable > 0)}
              keyExtractor={(s) => s.id}
              columns={[
                { key: "name", header: "Supplier", cell: (s) => s.name },
                { key: "terms", header: "Terms", cell: (s) => s.paymentTerms },
                {
                  key: "bal",
                  header: "Outstanding AP",
                  align: "right",
                  cell: (s) => (
                    <span className="font-semibold text-rose-700 tabular-nums">
                      {formatCurrency(s.outstandingPayable)}
                    </span>
                  ),
                },
              ]}
            />
          )}

          {tab === "ledger" && (
            <DataTable
              data={ledgerRows}
              columns={ledgerColumns}
              keyExtractor={(r) => r.id}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
