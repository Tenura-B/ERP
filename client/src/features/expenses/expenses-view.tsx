"use client";

import * as React from "react";
import {
  Building2,
  Fuel,
  Plus,
  Receipt,
  Trash2,
  Users,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { ExpenseCategory, ExpenseRecord, PaymentMethod } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

const CATEGORIES: ExpenseCategory[] = [
  "Fuel",
  "Vehicle Maintenance",
  "Employee Salaries",
  "Warehouse",
  "Rent & Utilities",
  "General Operating",
];

export function ExpensesView() {
  const { state, hasPermission, addExpense, deleteExpense } = useErp();
  const closedTrips = new Set((state.routeTrips ?? []).filter((t) => t.status === "Settled").map((t) => t.id));
  const canWrite = hasPermission("expenses:write");

  const [catFilter, setCatFilter] = React.useState("All");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [expDate, setExpDate] = React.useState("");
  const [category, setCategory] = React.useState<ExpenseCategory>("Fuel");
  const [description, setDescription] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [paidTo, setPaidTo] = React.useState("");
  const [vehicleId, setVehicleId] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("Cash");

  const openModal = () => {
    setFormError(null);
    setExpDate(localTodayIso());
    setCategory("Fuel");
    setDescription("");
    setAmount("");
    setPaidTo("");
    setVehicleId("");
    setPaymentMethod("Cash");
    setModalOpen(true);
  };

  const filtered = React.useMemo(
    () =>
      state.expenses.filter((e) =>
        catFilter === "All" ? true : e.category === catFilter
      ),
    [state.expenses, catFilter]
  );

  const totalExpenses = state.expenses.reduce((s, e) => s + e.amount, 0);
  const fleetExpenses = state.expenses
    .filter((e) => e.category === "Fuel" || e.category === "Vehicle Maintenance")
    .reduce((s, e) => s + e.amount, 0);
  const payrollExpenses = state.expenses
    .filter((e) => e.category === "Employee Salaries")
    .reduce((s, e) => s + e.amount, 0);

  const columns: ColumnDef<ExpenseRecord>[] = [
    {
      key: "date",
      header: "Date",
      sortValue: (e) => e.date,
      cell: (e) => formatDate(e.date),
    },
    {
      key: "cat",
      header: "Category",
      cell: (e) => <StatusBadge status={e.category} />,
    },
    {
      key: "desc",
      header: "Description",
      cell: (e) => (
        <div>
          <p className="font-medium text-slate-900">{e.description}</p>
          <p className="text-[11px] text-slate-500">Paid to: {e.paidTo}</p>
        </div>
      ),
    },
    {
      key: "veh",
      header: "Vehicle",
      cell: (e) =>
        e.vehicleId
          ? state.vehicles.find((v) => v.id === e.vehicleId)?.registrationNumber ??
            "—"
          : "—",
    },
    {
      key: "method",
      header: "Method",
      cell: (e) => e.paymentMethod,
    },
    {
      key: "amt",
      header: "Amount",
      align: "right",
      sortValue: (e) => e.amount,
      cell: (e) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(e.amount)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (e) =>
        e.tripId && closedTrips.has(e.tripId) ? (
          <span className="text-xs text-slate-500" title="This lorry's day has ended, so its expenses can't be deleted.">Day closed</span>
        ) : canWrite ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                setFeedback(await deleteExpense(e.id));
              } finally {
                setSubmitting(false);
              }
            }}
            title="Remove expense voucher"
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          </Button>
        ) : null,
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numAmt = Number(amount) || 0;
    if (numAmt <= 0) {
      setFormError("Amount must be greater than zero.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await addExpense({
        date: expDate || localTodayIso(),
        category,
        description: description.trim(),
        amount: numAmt,
        paidTo: paidTo.trim(),
        vehicleId: vehicleId || undefined,
        paymentMethod,
      });
      if (res.ok) {
        setFeedback(res);
        setModalOpen(false);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expense Management"
        description="Track fuel, vehicle maintenance, employee salaries, warehouse, rent, and general operating expenses."
        actions={
          canWrite ? (
            <Button onClick={openModal}>
              <Plus className="h-4 w-4" />
              Record Expense
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Total Operating Expenses"
          value={formatCurrency(totalExpenses)}
          sublabel={`${state.expenses.length} recorded vouchers`}
          icon={Receipt}
          tone="navy"
        />
        <KpiCard
          title="Fleet Fuel & Maintenance"
          value={formatCurrency(fleetExpenses)}
          sublabel="Vehicle operating costs"
          icon={Fuel}
          tone="amber"
        />
        <KpiCard
          title="Payroll & Warehouse"
          value={formatCurrency(payrollExpenses)}
          sublabel="Monthly staff & facility costs"
          icon={Users}
          tone="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Category Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {CATEGORIES.map((cat) => {
              const catSum = state.expenses
                .filter((e) => e.category === cat)
                .reduce((s, e) => s + e.amount, 0);
              const pct = totalExpenses
                ? Math.round((catSum / totalExpenses) * 100)
                : 0;
              return (
                <div key={cat} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium text-slate-700">{cat}</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(catSum)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#163b6b]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardContent className="pt-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Building2 className="h-4 w-4 text-slate-400" />
                Expense Ledger
              </span>
              <Select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="w-48"
              >
                <option value="All">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <DataTable
              data={filtered}
              columns={columns}
              keyExtractor={(e) => e.id}
            />
          </CardContent>
        </Card>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Operating Expense"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Date *</Label>
              <Input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Category</Label>
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Amount (LKR) *</Label>
              <Input
                type="number"
                min={1}
                step="0.01"
                required
                placeholder="Enter amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Paid To *</Label>
              <Input
                required
                value={paidTo}
                onChange={(e) => setPaidTo(e.target.value)}
                placeholder="Vendor / station / payee"
              />
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as PaymentMethod)
                }
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
              </Select>
            </div>
            <div>
              <Label>Link Vehicle (Fuel/Maint.)</Label>
              <Select
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
              >
                <option value="">None</option>
                {state.vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNumber} — {v.model}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label>Description *</Label>
              <Input
                required
                placeholder="Voucher notes or details"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Save Expense"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
