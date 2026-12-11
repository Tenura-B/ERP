"use client";

import * as React from "react";
import {
  Building,
  CreditCard,
  Edit3,
  MapPin,
  Plus,
  Search,
  Users,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Customer, CustomerCategory } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate, termOptions } from "@/lib/utils";

const CUSTOMER_CATEGORIES: CustomerCategory[] = [
  "Supermarket",
  "Grocery Shop",
  "Hotel",
  "Restaurant",
  "Wholesaler",
  "Walk-In Retail",
];

export function CustomersView() {
  const { state, hasPermission, addCustomer, updateCustomer, updateSettings } = useErp();
  const canEditTerms = hasPermission("settings:manage");
  const [editingTerms, setEditingTerms] = React.useState<{ label: string; days: number }[] | null>(null);
  const [termsError, setTermsError] = React.useState("");
  const saveTerms = async () => {
    if (!editingTerms) return;
    const clean = editingTerms.map((t) => ({ label: t.label.trim(), days: Number.isNaN(t.days) ? 0 : t.days }));
    if (clean.some((t) => !t.label)) return setTermsError("Every term needs a name.");
    if (new Set(clean.map((t) => t.label.toLowerCase())).size !== clean.length) return setTermsError("Term names must be unique.");
    const res = await updateSettings({ ...state.settings, paymentTerms: clean });
    if (!res.ok) return setTermsError(res.message);
    if (!clean.some((t) => t.label === terms)) setTerms(clean[0].label);
    setEditingTerms(null);
    setTermsError("");
  };
  const canWrite = hasPermission("customers:write");

  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("All");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<Customer | null>(null);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [cat, setCat] = React.useState<CustomerCategory | "">("");
  const [contact, setContact] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [billing, setBilling] = React.useState("");
  const [delivery, setDelivery] = React.useState("");
  const [terms, setTerms] = React.useState<string>("Net 15");
  const [creditLimit, setCreditLimit] = React.useState("");
  const [discountPct, setDiscountPct] = React.useState("");
  const [active, setActive] = React.useState(true);

  const nextCustomerCode = () => {
    const maxNum = state.customers.reduce((max, c) => {
      const m = /^CUS-(\d+)$/.exec(c.code);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 100);
    return `CUS-${maxNum + 1}`;
  };

  const openNewModal = () => {
    setFormError(null);
    setEditingId(null);
    setCode(nextCustomerCode());
    setName("");
    setCat("");
    setContact("");
    setPhone("");
    setEmail("");
    setBilling("");
    setDelivery("");
    setTerms("Net 15");
    setCreditLimit("");
    setDiscountPct("");
    setActive(true);
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setFormError(null);
    setEditingId(c.id);
    setCode(c.code);
    setName(c.name);
    setCat(c.category);
    setContact(c.contactPerson);
    setPhone(c.phone);
    setEmail(c.email);
    setBilling(c.billingAddress);
    setDelivery(c.deliveryAddress);
    setTerms(c.paymentTerms);
    setCreditLimit(String(c.creditLimit));
    setDiscountPct(String(c.customDiscountPct));
    setActive(c.active !== false);
    setSelected(null);
    setModalOpen(true);
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.customers.filter((c) => {
      if (category !== "All" && c.category !== category) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q)
      );
    });
  }, [state.customers, search, category]);

  const totalOutstanding = state.customers.reduce(
    (s, c) => s + c.outstandingBalance,
    0
  );
  const totalCreditLimit = state.customers.reduce((s, c) => s + c.creditLimit, 0);

  const columns: ColumnDef<Customer>[] = [
    {
      key: "name",
      header: "Customer Account",
      sortValue: (c) => c.name,
      cell: (c) => (
        <div>
          <p className="font-semibold text-slate-900">{c.name}</p>
          <p className="text-[11px] text-slate-500">
            {c.code} · {c.category}
          </p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact",
      cell: (c) => (
        <div>
          <p className="text-slate-800">{c.contactPerson}</p>
          <p className="text-[11px] text-slate-500">{c.phone}</p>
        </div>
      ),
    },
    {
      key: "terms",
      header: "Terms & Disc",
      cell: (c) => (
        <div className="flex items-center gap-1.5">
          <StatusBadge status={c.paymentTerms} />
          {c.customDiscountPct > 0 && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
              {c.customDiscountPct}% off
            </span>
          )}
        </div>
      ),
    },
    {
      key: "credit",
      header: "Credit Utilization",
      cell: (c) => {
        const pct = Math.min(
          100,
          Math.round((c.outstandingBalance / (c.creditLimit || 1)) * 100)
        );
        return (
          <div className="w-36 space-y-1">
            <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
              <span>{pct}% used</span>
              <span>{formatCurrency(c.creditLimit)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  pct > 85 ? "bg-rose-500" : "bg-emerald-500"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      sortValue: (c) => c.outstandingBalance,
      cell: (c) => (
        <div className="text-right tabular-nums">
          <span
            className={
              c.outstandingBalance > 0
                ? "font-semibold text-amber-700"
                : "text-slate-500"
            }
          >
            {formatCurrency(c.outstandingBalance)}
          </span>
          {(c.creditBalance ?? 0) > 0 && (
            <p className="text-[10px] font-medium text-emerald-700">
              Advance: {formatCurrency(c.creditBalance ?? 0)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (c) => (
        <StatusBadge status={c.active === false ? "Inactive" : "Active"} />
      ),
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!cat) {
      setFormError("Please select a customer category.");
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        code: code.trim() || nextCustomerCode(),
        name: name.trim(),
        category: cat,
        contactPerson: contact.trim(),
        phone: phone.trim(),
        email: email.trim(),
        billingAddress: billing.trim(),
        deliveryAddress: (delivery || billing).trim(),
        paymentTerms: terms,
        creditLimit: Math.max(0, Number(creditLimit) || 0),
        customDiscountPct: Math.max(0, Math.min(20, Number(discountPct) || 0)),
        active,
      };
      const res = editingId
        ? await updateCustomer(editingId, payload)
        : await addCustomer(payload);
      if (res.ok) {
        setFeedback(res);
        setModalOpen(false);
        setEditingId(null);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeSelected = selected
    ? state.customers.find((c) => c.id === selected.id) ?? selected
    : null;
  const customerOrders = activeSelected
    ? state.orders.filter((o) => o.customerId === activeSelected.id)
    : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer Management"
        description="Manage supermarkets, grocery shops, hotels, restaurants, and wholesale accounts with credit limits and terms."
        actions={
          canWrite ? (
            <Button onClick={openNewModal}>
              <Plus className="h-4 w-4" />
              Register Customer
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
          title="Registered Customers"
          value={String(state.customers.length)}
          sublabel="Retail, hospitality & wholesale accounts"
          icon={Users}
          tone="navy"
        />
        <KpiCard
          title="Total Outstanding (AR)"
          value={formatCurrency(totalOutstanding)}
          sublabel="Across active customer invoices"
          icon={CreditCard}
          tone="amber"
        />
        <KpiCard
          title="Approved Credit Pool"
          value={formatCurrency(totalCreditLimit)}
          sublabel="Combined customer credit limits"
          icon={Building}
          tone="emerald"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, code, contact..."
                className="pl-9"
              />
            </div>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="sm:w-52"
            >
              <option value="All">All Categories</option>
              {CUSTOMER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <DataTable
            data={filtered}
            columns={columns}
            keyExtractor={(c) => c.id}
            onRowClick={(c) => setSelected(c)}
          />
        </CardContent>
      </Card>

      {/* Register / Edit Customer Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingId ? "Edit Customer Account" : "Register Customer Account"
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Customer Code *</Label>
              <Input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <Label>Business Name *</Label>
              <Input
                required
                placeholder="e.g. City Mart Galle"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label>Customer Category *</Label>
              <Select
                required
                value={cat}
                onChange={(e) => setCat(e.target.value as CustomerCategory)}
              >
                <option value="">Select category...</option>
                {CUSTOMER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Contact Person *</Label>
              <Input
                required
                placeholder="Owner / buyer name"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </div>
            <div>
              <Label>Phone *</Label>
              <Input
                required
                placeholder="+94..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                placeholder="orders@customer.lk"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <Label>Payment Terms</Label>
              <Select
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
              >
                {termOptions(state.settings.paymentTerms, terms).map((t) => (
                  <option key={t.label} value={t.label}>{t.label}{t.days ? ` (${t.days} days)` : ""}</option>
                ))}
              </Select>
              {canEditTerms && !editingTerms && (
                <button
                  type="button"
                  className="mt-1 cursor-pointer text-xs font-semibold text-blue-700"
                  onClick={() => setEditingTerms(termOptions(state.settings.paymentTerms).map((t) => ({ ...t })))}
                >
                  Edit / add terms
                </button>
              )}
              {editingTerms && (
                <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  {termsError && <p className="text-xs text-rose-600">{termsError}</p>}
                  {editingTerms.map((t, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input value={t.label} placeholder="e.g. Net 45" onChange={(e) => setEditingTerms(editingTerms.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                      <Input inputMode="numeric" className="w-20" value={Number.isNaN(t.days) ? "" : t.days} onChange={(e) => { const raw = e.target.value.replace(/\D/g, "").slice(0, 3); setEditingTerms(editingTerms.map((x, j) => (j === i ? { ...x, days: raw === "" ? NaN : parseInt(raw, 10) } : x))); }} />
                      <span className="text-xs text-slate-500">days</span>
                      <button type="button" disabled={editingTerms.length <= 1} className="cursor-pointer text-xs font-semibold text-rose-600 disabled:opacity-40" onClick={() => setEditingTerms(editingTerms.filter((_, j) => j !== i))}>Remove</button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between">
                    <button type="button" className="cursor-pointer text-xs font-semibold text-blue-700" onClick={() => setEditingTerms([...editingTerms, { label: "", days: 30 }])}>+ Add term</button>
                    <div className="flex gap-2">
                      <button type="button" className="cursor-pointer text-xs font-semibold text-slate-600" onClick={() => { setEditingTerms(null); setTermsError(""); }}>Cancel</button>
                      <button type="button" className="cursor-pointer rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white" onClick={() => void saveTerms()}>Save terms</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div>
              <Label>Credit Limit (LKR)</Label>
              <Input
                type="number"
                min={0}
                placeholder="e.g. 500000"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
              />
            </div>
            <div>
              <Label>Customer Discount (%)</Label>
              <Input
                type="number"
                min={0}
                max={20}
                step="0.5"
                placeholder="0"
                value={discountPct}
                onChange={(e) => setDiscountPct(e.target.value)}
              />
            </div>
            {editingId && (
              <div>
                <Label>Account Status</Label>
                <Select
                  value={active ? "active" : "inactive"}
                  onChange={(e) => setActive(e.target.value === "active")}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </div>
            )}
            <div className="sm:col-span-2">
              <Label>Billing Address *</Label>
              <Input
                required
                placeholder="Street, city"
                value={billing}
                onChange={(e) => setBilling(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Delivery Address (if different)</Label>
              <Input
                placeholder="Leave blank to use billing address"
                value={delivery}
                onChange={(e) => setDelivery(e.target.value)}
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
              {submitting
                ? "Saving..."
                : editingId
                  ? "Save Changes"
                  : "Register Customer"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Customer Profile Drawer */}
      <Modal
        open={Boolean(activeSelected)}
        onClose={() => setSelected(null)}
        title={activeSelected?.name ?? "Customer Profile"}
        description={`${activeSelected?.code ?? ""} · ${activeSelected?.category ?? ""} · ${activeSelected?.paymentTerms ?? ""}`}
        variant="drawer"
      >
        {activeSelected && (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between">
              <StatusBadge
                status={activeSelected.active === false ? "Inactive" : "Active"}
              />
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openEditModal(activeSelected)}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Account
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="text-slate-500">Outstanding Balance</p>
                <p className="mt-0.5 text-base font-bold text-amber-700 tabular-nums">
                  {formatCurrency(activeSelected.outstandingBalance)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Credit Limit</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {formatCurrency(activeSelected.creditLimit)}
                </p>
              </div>
              {(activeSelected.creditBalance ?? 0) > 0 && (
                <div className="col-span-2 border-t border-slate-200 pt-2 flex justify-between">
                  <span className="text-emerald-700 font-medium">
                    Customer Advance / Credit Balance
                  </span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(activeSelected.creditBalance ?? 0)}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                Addresses
              </p>
              <p className="text-slate-600">
                <strong>Billing:</strong> {activeSelected.billingAddress}
              </p>
              <p className="text-slate-600">
                <strong>Delivery:</strong> {activeSelected.deliveryAddress}
              </p>
            </div>

            <div className="space-y-2">
              <p className="font-semibold text-slate-800">
                Order History ({customerOrders.length})
              </p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {customerOrders.length === 0 ? (
                  <p className="p-3 text-slate-500">No orders placed yet.</p>
                ) : (
                  customerOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex items-center justify-between px-3 py-2.5"
                    >
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {ord.orderNumber}
                        </p>
                        <p className="text-slate-500">{formatDate(ord.orderDate)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums">
                          {formatCurrency(ord.totalAmount)}
                        </span>
                        <StatusBadge status={ord.status} />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
