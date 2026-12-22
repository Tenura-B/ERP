"use client";

import * as React from "react";
import { CheckCircle2, Save } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { termOptions } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";

export function SettingsView() {
  const { state, hasPermission, updateSettings } = useErp();
  const canManage = hasPermission("settings:manage");
  const [draft, setDraft] = React.useState<typeof state.settings | null>(null);
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);
  const [errorNotice, setErrorNotice] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const form = draft ?? state.settings;
  const setForm = (next: typeof state.settings) => setDraft(next);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice(null);
    setSavedNotice(null);
    setSubmitting(true);
    try {
      const res = await updateSettings({
        ...form,
        paymentTerms: form.paymentTerms?.map((t) => ({ ...t, days: Number.isNaN(t.days) ? 0 : t.days })),
      });
      if (res.ok) {
        setDraft(null);
        setSavedNotice("Settings saved");
        setTimeout(() => setSavedNotice(null), 3000);
      } else {
        setErrorNotice(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="System Settings"
        description="Configure company profile, central warehouse details, opening balances, and FEFO & credit rules."
      />

      <Card>
        <CardHeader>
          <CardTitle>Company &amp; Operational Rules</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label>Company Name</Label>
                <Input
                  value={form.companyName}
                  onChange={(e) =>
                    setForm({ ...form, companyName: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Currency</Label>
                <Input
                  value={form.currency}
                  onChange={(e) =>
                    setForm({ ...form, currency: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Tax / VAT ID</Label>
                <Input
                  value={form.taxId}
                  onChange={(e) =>
                    setForm({ ...form, taxId: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Default Tax / VAT Rate (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={form.taxRatePct ?? 0}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      taxRatePct: Math.max(
                        0,
                        Math.min(50, Number(e.target.value) || 0)
                      ),
                    })
                  }
                />
              </div>
              <div>
                <Label>Default Credit Term (Days)</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.defaultCreditTermDays}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultCreditTermDays: Math.max(
                        0,
                        Math.trunc(Number(e.target.value) || 0)
                      ),
                    })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Payment Terms (shown when registering a customer)</Label>
                <div className="space-y-2">
                  {termOptions(form.paymentTerms).map((t, i, all) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        value={t.label}
                        placeholder="Name e.g. Net 45"
                        onChange={(e) => setForm({ ...form, paymentTerms: all.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                      />
                      <Input
                        inputMode="numeric"
                        className="w-28"
                        value={Number.isNaN(t.days) ? "" : t.days}
                        onChange={(e) => { const raw = e.target.value.replace(/\D/g, "").slice(0, 3); setForm({ ...form, paymentTerms: all.map((x, j) => (j === i ? { ...x, days: raw === "" ? NaN : parseInt(raw, 10) } : x)) }); }}
                      />
                      <span className="text-xs text-slate-500">days</span>
                      <button
                        type="button"
                        disabled={all.length <= 1}
                        className="cursor-pointer text-xs font-semibold text-rose-600 disabled:opacity-40"
                        onClick={() => setForm({ ...form, paymentTerms: all.filter((_, j) => j !== i) })}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="cursor-pointer text-xs font-semibold text-blue-700"
                    onClick={() => setForm({ ...form, paymentTerms: [...termOptions(form.paymentTerms), { label: "", days: 30 }] })}
                  >
                    + Add payment term
                  </button>
                </div>
              </div>
              <div>
                <Label>Opening Cash Balance ({form.currency})</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.openingCashBalance}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      openingCashBalance: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div>
                <Label>Opening Bank Balance ({form.currency})</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.openingBankBalance}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      openingBankBalance: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Central Warehouse Name</Label>
                <Input
                  value={form.warehouseName}
                  onChange={(e) =>
                    setForm({ ...form, warehouseName: e.target.value })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Central Warehouse Address</Label>
                <Input
                  value={form.warehouseAddress}
                  onChange={(e) =>
                    setForm({ ...form, warehouseAddress: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-medium text-slate-700">
                  Enforce FEFO (First Expired, First Out) on Order Dispatch
                </span>
                <input
                  type="checkbox"
                  checked={form.fefoEnabled}
                  onChange={(e) =>
                    setForm({ ...form, fefoEnabled: e.target.checked })
                  }
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-medium text-slate-700">
                  Enable Low-Stock &amp; Expiry Notifications
                </span>
                <input
                  type="checkbox"
                  checked={form.lowStockAlertsEnabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      lowStockAlertsEnabled: e.target.checked,
                    })
                  }
                />
              </label>
            </div>

            <div className="flex items-center justify-between">
              {errorNotice ? (
                <span className="text-xs font-medium text-rose-700">
                  {errorNotice}
                </span>
              ) : savedNotice ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {savedNotice}
                </span>
              ) : (
                <span />
              )}
              {canManage && (
                <Button type="submit" disabled={submitting}>
                  <Save className="h-4 w-4" />
                  {submitting ? "Saving..." : "Save Settings"}
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
