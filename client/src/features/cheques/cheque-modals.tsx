"use client";

import * as React from "react";
import { useErp } from "@/store/erp-store";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { cn, formatCurrency, formatDate, localTodayIso } from "@/lib/utils";
import { invoiceDue } from "@/lib/route-insights";
import type { Cheque, ChequeStatus } from "@/types/erp";

export const SL_BANKS = [
  "Bank of Ceylon",
  "People's Bank",
  "Commercial Bank",
  "Hatton National Bank",
  "Sampath Bank",
  "Seylan Bank",
  "National Development Bank",
  "DFCC Bank",
  "Nations Trust Bank",
  "Pan Asia Bank",
  "Union Bank",
  "Amana Bank",
  "Cargills Bank",
  "Regional Development Bank",
  "National Savings Bank",
  "HSBC",
  "Standard Chartered",
];

const RETURN_REASONS = [
  "Insufficient funds",
  "Signature differs",
  "Account closed",
  "Payment stopped by drawer",
  "Post-dated / stale cheque",
  "Words and figures differ",
];

export function ChequeStatusBadge({ cheque, today }: { cheque: Cheque; today: string }) {
  const variant: Record<ChequeStatus, "secondary" | "default" | "success" | "danger"> = {
    "In Hand": "secondary",
    Deposited: "default",
    Cleared: "success",
    Returned: "danger",
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={variant[cheque.status]}>{cheque.status}</Badge>
      {cheque.status === "In Hand" && today && cheque.chequeDate > today && <Badge variant="purple">Post-dated</Badge>}
      {cheque.status === "In Hand" && today && cheque.chequeDate <= today && <Badge variant="warning">Bank now</Badge>}
    </span>
  );
}

// ─── Record a cheque ─────────────────────────────────────────────────────

export function RecordChequeModal({
  onClose,
  onDone,
  customerIds,
  initialCustomerId = "",
  title = "Record Cheque",
}: {
  onClose: () => void;
  onDone: (message: string) => void;
  /** Limit the outlet list (e.g. to one route). */
  customerIds?: string[];
  initialCustomerId?: string;
  title?: string;
}) {
  const { state, recordCheque } = useErp();
  const [customerId, setCustomerId] = React.useState(initialCustomerId);
  const [chequeNumber, setChequeNumber] = React.useState("");
  const [bankName, setBankName] = React.useState("");
  const [branch, setBranch] = React.useState("");
  const [chequeDate, setChequeDate] = React.useState(() => localTodayIso());
  const [amount, setAmount] = React.useState("");
  const [picked, setPicked] = React.useState<Record<string, string>>({});
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const allowed = customerIds ? new Set(customerIds) : null;
  const outlets = state.customers
    .filter((c) => c.active !== false && c.code !== "CUS-WALKIN" && (!allowed || allowed.has(c.id)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const customer = state.customers.find((c) => c.id === customerId);
  const openInvoices = state.invoices
    .filter((i) => i.customerId === customerId && ["Unpaid", "Partially Paid", "Overdue"].includes(i.status) && invoiceDue(i) > 0)
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate));

  const amountNum = Number(amount) || 0;
  const allocated = Object.values(picked).reduce((s, v) => s + (Number(v) || 0), 0);
  const remaining = Math.max(0, amountNum - allocated);

  const toggle = (id: string, due: number) =>
    setPicked((p) => {
      const next = { ...p };
      if (id in next) delete next[id];
      else next[id] = String(Math.min(due, Math.max(0, amountNum - allocated)) || due);
      return next;
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!customerId) return setError("Select the outlet that gave the cheque.");
    if (chequeNumber.trim().length < 3) return setError("Enter the cheque number.");
    if (bankName.trim().length < 2) return setError("Enter the bank.");
    if (!(amountNum > 0)) return setError("Enter the cheque amount.");
    if (allocated > amountNum + 0.001) return setError("Amounts applied to invoices are more than the cheque amount.");
    setBusy(true);
    const res = await recordCheque({
      customerId,
      chequeNumber: chequeNumber.trim(),
      bankName: bankName.trim(),
      branch: branch.trim(),
      chequeDate,
      amount: amountNum,
      allocations: Object.entries(picked)
        .map(([invoiceId, v]) => ({ invoiceId, amount: Number(v) || 0 }))
        .filter((a) => a.amount > 0),
      notes: notes.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onDone(res.message);
  };

  return (
    <Modal open onClose={onClose} size="lg" title={title} description="The cheque is posted as a payment now. If it bounces, mark it Returned and the outlet owes the amount again.">
      <form onSubmit={submit} className="space-y-4">
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

        <div>
          <Label>Outlet *</Label>
          <Select
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              setPicked({});
            }}
          >
            <option value="">Select outlet</option>
            {outlets.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.outstandingBalance > 0 ? ` — owes ${formatCurrency(c.outstandingBalance)}` : ""}
              </option>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>Cheque number *</Label>
            <Input value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} placeholder="e.g. 004512" inputMode="numeric" />
          </div>
          <div>
            <Label>Amount (LKR) *</Label>
            <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label>Bank *</Label>
            <Input list="sl-banks" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Start typing…" />
            <datalist id="sl-banks">
              {SL_BANKS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </div>
          <div>
            <Label>Branch</Label>
            <Input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. Mahiyanganaya" />
          </div>
          <div>
            <Label>Cheque date *</Label>
            <Input type="date" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
            <p className="mt-1 text-[11px] text-slate-500">The date written on the cheque. A future date means post-dated.</p>
          </div>
          <div>
            <Label>Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
          </div>
        </div>

        {customer && (
          <div className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-700">Settle invoices</span>
              <span className="text-slate-500">
                Outstanding <b className="text-slate-800">{formatCurrency(customer.outstandingBalance)}</b>
              </span>
            </div>
            {openInvoices.length === 0 ? (
              <p className="px-3 py-3 text-xs text-slate-500">No unpaid invoices. The amount is kept as credit on the outlet&apos;s account.</p>
            ) : (
              <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto">
                {openInvoices.map((inv) => {
                  const due = invoiceDue(inv);
                  const on = inv.id in picked;
                  return (
                    <li key={inv.id} className={cn("flex items-center gap-3 px-3 py-2 text-xs", on && "bg-blue-50/50")}>
                      <input type="checkbox" checked={on} onChange={() => toggle(inv.id, due)} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-800">{inv.invoiceNumber}</p>
                        <p className="text-slate-500">
                          {formatDate(inv.issueDate)} · due {formatDate(inv.dueDate)}
                          {inv.status === "Overdue" && <span className="ml-1 font-semibold text-rose-600">Overdue</span>}
                        </p>
                      </div>
                      <span className="tabular-nums text-slate-600">{formatCurrency(due)}</span>
                      {on && (
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={picked[inv.id]}
                          onChange={(e) => setPicked((p) => ({ ...p, [inv.id]: e.target.value }))}
                          className="h-8 w-28 text-xs"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500">
              {allocated > 0
                ? `Applied ${formatCurrency(allocated)} · remaining ${formatCurrency(remaining)} goes to the oldest open invoices or credit.`
                : "Nothing ticked: the cheque is applied to the oldest unpaid invoices first."}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record Cheque"}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Deposit / clear / return ───────────────────────────────────────────

export type ChequeActionKind = "deposit" | "clear" | "return";

export function ChequeActionModal({
  cheque,
  action,
  onClose,
  onDone,
}: {
  cheque: Cheque;
  action: ChequeActionKind;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { state, chequeAction } = useErp();
  const [date, setDate] = React.useState(() => localTodayIso());
  const [reason, setReason] = React.useState(RETURN_REASONS[0]);
  const [other, setOther] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const outlet = state.customers.find((c) => c.id === cheque.customerId);

  const titles = { deposit: "Deposit Cheque", clear: "Mark Cheque Cleared", return: "Cheque Returned (Bounced)" };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const why = reason === "Other" ? other.trim() : reason;
    if (action === "return" && why.length < 2) return setError("Enter why the cheque was returned.");
    setBusy(true);
    const res = await chequeAction(cheque.id, action, action === "return" ? { date, reason: why } : { date });
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onDone(res.message);
  };

  return (
    <Modal open onClose={onClose} size="md" title={titles[action]}>
      <form onSubmit={submit} className="space-y-4">
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        <div className="rounded-xl bg-slate-50 p-3 text-xs">
          <p className="font-semibold text-slate-900">
            {cheque.chequeNumber} · {cheque.bankName}
            {cheque.branch ? ` (${cheque.branch})` : ""}
          </p>
          <p className="text-slate-500">
            {outlet?.name ?? "Outlet"} · {formatCurrency(cheque.amount)} · dated {formatDate(cheque.chequeDate)}
          </p>
        </div>
        <div>
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {action === "return" && (
          <>
            <div>
              <Label>Reason</Label>
              <Select value={reason} onChange={(e) => setReason(e.target.value)}>
                {[...RETURN_REASONS, "Other"].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
              {reason === "Other" && <Input className="mt-2" value={other} onChange={(e) => setOther(e.target.value)} placeholder="Describe the reason" />}
            </div>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              The payment for this cheque is reversed and {formatCurrency(cheque.amount)} is added back to what {outlet?.name ?? "the outlet"} owes.
            </p>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy} variant={action === "return" ? "destructive" : "default"}>
            {busy ? "Saving…" : titles[action]}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
