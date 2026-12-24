"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Plus, RotateCcw } from "lucide-react";
import { useErp } from "@/store/erp-store";
import { givenInExchange, returnType } from "@/lib/van-sales-helpers";
import type { PackagingUnit, ReturnRecord } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { resolvePackagingUnitPrice } from "@/lib/inventory-helpers";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

const RESTOCKABLE_CONDITIONS = new Set<ReturnRecord["condition"]>([
  "Good",
  "Sellable",
]);

export function ReturnsView() {
  const { state, hasPermission, createReturn, resolveReturn } = useErp();
  const canWrite = hasPermission("returns:write");

  const [tab, setTab] = React.useState<
    "All" | "Customer Return" | "Supplier Return" | "Lorry"
  >("All");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [kind, setKind] =
    React.useState<ReturnRecord["kind"]>("Customer Return");
  const [partyId, setPartyId] = React.useState("");
  const [selectedInvoiceId, setSelectedInvoiceId] = React.useState("");
  const [referenceNumber, setReferenceNumber] = React.useState("");
  const [productId, setProductId] = React.useState("");
  const [unit, setUnit] = React.useState<PackagingUnit>("Case");
  const [quantity, setQuantity] = React.useState("");
  const [condition, setCondition] =
    React.useState<ReturnRecord["condition"]>("Sellable");
  const [reason, setReason] = React.useState("");
  const [restockable, setRestockable] = React.useState(true);
  const [creditAmount, setCreditAmount] = React.useState("");
  const [refundAmount, setRefundAmount] = React.useState("0");
  const [notes, setNotes] = React.useState("");

  const openModal = () => {
    setFormError(null);
    setKind("Customer Return");
    setPartyId("");
    setSelectedInvoiceId("");
    setReferenceNumber("");
    setProductId("");
    setUnit("Case");
    setQuantity("");
    setCondition("Sellable");
    setReason("");
    setRestockable(true);
    setCreditAmount("");
    setRefundAmount("0");
    setNotes("");
    setModalOpen(true);
  };

  const customerInvoices = React.useMemo(
    () =>
      state.invoices.filter(
        (inv) =>
          inv.status !== "Voided" && (!partyId || inv.customerId === partyId)
      ),
    [state.invoices, partyId]
  );

  const matchedInvoice = state.invoices.find((i) => i.id === selectedInvoiceId);

  const selectableProducts = React.useMemo(() => {
    if (kind === "Customer Return" && matchedInvoice) {
      const invProductIds = new Set(
        matchedInvoice.items.map((it) => it.productId)
      );
      return state.products.filter((p) => invProductIds.has(p.id));
    }
    return state.products;
  }, [kind, matchedInvoice, state.products]);

  const recomputeSuggestedCredit = (
    prodId: string,
    u: PackagingUnit,
    qStr: string,
    custId?: string
  ) => {
    const prod = state.products.find((p) => p.id === prodId);
    const q = Math.max(0, Number(qStr) || 0);
    if (!prod || q <= 0) return "";
    const price = resolvePackagingUnitPrice(
      prod,
      u,
      kind === "Customer Return" ? custId : undefined
    );
    return String(Math.round(q * price * 100) / 100);
  };

  const filtered = React.useMemo(
    () =>
      state.returns.filter((r) =>
        tab === "All" ? true : tab === "Lorry" ? !!r.tripId : r.kind === tab
      ),
    [state.returns, tab]
  );

  const columns: ColumnDef<ReturnRecord>[] = [
    {
      key: "num",
      header: "Return #",
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">
            {r.returnNumber}
          </p>
          <p className="text-[11px] text-slate-400">{r.kind}</p>
        </div>
      ),
    },
    {
      key: "party",
      header: "Customer / Supplier",
      cell: (r) => {
        const name =
          r.kind === "Customer Return"
            ? state.customers.find((c) => c.id === r.partyId)?.name
            : state.suppliers.find((s) => s.id === r.partyId)?.name;
        // Value-only lorry returns belong to the lorry; older ones carry the walk-in customer.
        const shop = state.customers.some((c) => c.id === r.partyId && c.code !== "CUS-WALKIN");
        return (
          <div>
            <p className="font-medium text-slate-800">{r.productId || shop ? name ?? r.partyId : "Lorry return"}</p>
            <p className="font-mono text-[11px] text-slate-400">
              Ref: {r.referenceNumber} · {formatDate(r.date)}
            </p>
          </div>
        );
      },
    },
    {
      key: "prod",
      header: "Returned Product",
      cell: (r) => {
        const prod = state.products.find((p) => p.id === r.productId);
        return (
          <div>
            <p className="font-medium text-slate-800">{r.productId ? prod?.name : "Return value"}</p>
            <p className="text-[11px] text-slate-500">
              {[r.productId ? `${r.quantity} ${r.unit}(s)` : "", r.reason ?? ""].filter(Boolean).join(" · ")}
            </p>
            {(r.replacementBottles ?? 0) > 0 && (
              <p className="text-[11px] font-semibold text-emerald-700">
                Exchanged for {givenInExchange(r).map((x) => `${x.bottles} ea ${state.products.find((p) => p.id === x.productId)?.name ?? "Product"}`).join(", ")}
                {(r.priceDifference ?? 0) > 0 ? ` · price diff ${formatCurrency(r.priceDifference ?? 0)}` : ""}
              </p>
            )}
            {r.tripId && (() => {
              const trip = state.routeTrips?.find((t) => t.id === r.tripId);
              return trip ? (
                <p className="text-[11px] text-blue-700">
                  Lorry {trip.vehicleRegistration} · {trip.tripNumber}
                </p>
              ) : null;
            })()}
          </div>
        );
      },
    },
    {
      key: "condition",
      header: "Condition",
      cell: (r) => <StatusBadge status={r.productId ? r.condition : returnType(r)} />,
    },
    {
      key: "credit",
      header: "Credit Value",
      align: "right",
      cell: (r) => (
        <span className="font-semibold tabular-nums">
          {formatCurrency(r.productId ? r.creditAmount : r.creditAmount || (r.refundAmount ?? 0))}
        </span>
      ),
    },
    {
      key: "resolution",
      header: "Disposition",
      cell: (r) => <StatusBadge status={r.resolution} />,
    },
    {
      key: "actions",
      header: "Approval Action",
      align: "right",
      cell: (r) => {
        if (!canWrite) return <StatusBadge status={r.resolution} />;
        if (r.resolution !== "Pending Review") {
          return <span className="text-[11px] text-slate-400">Processed</span>;
        }
        const handleResolve = async (
          resType:
            | "Restocked"
            | "Quarantined"
            | "Written Off"
            | "Returned to Supplier"
        ) => {
          setSubmitting(true);
          try {
            setFeedback(await resolveReturn(r.id, resType));
          } finally {
            setSubmitting(false);
          }
        };
        const canRestock =
          r.kind === "Customer Return" &&
          RESTOCKABLE_CONDITIONS.has(r.condition);
        return (
          <div className="flex items-center justify-end gap-1">
            {canRestock && (
              <Button
                size="sm"
                variant="emerald"
                disabled={submitting}
                onClick={() => void handleResolve("Restocked")}
              >
                Restock
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => void handleResolve("Quarantined")}
            >
              Quarantine
            </Button>
            {r.kind === "Supplier Return" ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={submitting}
                onClick={() => void handleResolve("Returned to Supplier")}
              >
                Return to Supplier
              </Button>
            ) : (
              <Button
                size="sm"
                variant="destructive"
                disabled={submitting}
                onClick={() => void handleResolve("Written Off")}
              >
                Write Off
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!partyId || !productId) {
      setFormError("Select both a party and a beverage product.");
      return;
    }
    const qtyNum = Math.trunc(Number(quantity) || 0);
    if (qtyNum <= 0) {
      setFormError("Return quantity must be at least 1.");
      return;
    }
    const prod = state.products.find((p) => p.id === productId);
    const defaultPrice = prod
      ? resolvePackagingUnitPrice(
          prod,
          unit,
          kind === "Customer Return" ? partyId : undefined
        )
      : 0;

    setSubmitting(true);
    try {
      const res = await createReturn({
        kind,
        partyId,
        referenceNumber: referenceNumber.trim() || "MANUAL-RET",
        date: localTodayIso(),
        productId,
        unit,
        quantity: qtyNum,
        condition,
        reason: reason.trim() || undefined,
        restockable: RESTOCKABLE_CONDITIONS.has(condition) ? restockable : false,
        creditAmount:
          creditAmount !== ""
            ? Math.max(0, Number(creditAmount) || 0)
            : qtyNum * defaultPrice,
        refundAmount: Math.max(0, Number(refundAmount) || 0),
        notes: notes.trim(),
      });
      if (res.ok) {
        setFeedback(res);
        setModalOpen(false);
        setNotes("");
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
        title="Returns & Credit Notes"
        description="Handle customer & supplier returns from invoices, inspect condition, prevent damaged restocking, and issue credit notes."
        actions={
          canWrite ? (
            <Button onClick={openModal}>
              <Plus className="h-4 w-4" />
              Log Product Return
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
          title="Pending Inspection"
          value={String(
            state.returns.filter((r) => r.resolution === "Pending Review")
              .length
          )}
          sublabel="Awaiting restock / quarantine approval"
          icon={AlertCircle}
          tone="amber"
        />
        <KpiCard
          title="Total Return Value"
          value={formatCurrency(
            state.returns.reduce((s, r) => s + r.creditAmount, 0)
          )}
          sublabel={`${state.returns.length} total return notes`}
          icon={RotateCcw}
          tone="navy"
        />
        <KpiCard
          title="Restocked / Resolved"
          value={String(
            state.returns.filter((r) => r.resolution !== "Pending Review")
              .length
          )}
          sublabel="Synced with warehouse inventory"
          icon={CheckCircle2}
          tone="emerald"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "All", label: "All Returns", count: state.returns.length },
              { id: "Customer Return", label: "Customer Returns" },
              { id: "Supplier Return", label: "Supplier Returns" },
              { id: "Lorry", label: "Lorry Returns", count: state.returns.filter((r) => r.tripId).length },
            ]}
          />
          <DataTable
            data={filtered}
            columns={columns}
            keyExtractor={(r) => r.id}
          />
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Log Beverage Product Return"
        description="Select the original sales invoice or enter a reference to validate quantities and generate credit notes."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Return Type</Label>
              <Select
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as ReturnRecord["kind"];
                  setKind(next);
                  setPartyId("");
                  setSelectedInvoiceId("");
                  setReferenceNumber("");
                }}
              >
                <option value="Customer Return">Customer Return</option>
                <option value="Supplier Return">Supplier Return</option>
              </Select>
            </div>
            <div>
              <Label>
                {kind === "Customer Return" ? "Customer *" : "Supplier *"}
              </Label>
              <Select
                required
                value={partyId}
                onChange={(e) => {
                  setPartyId(e.target.value);
                  setSelectedInvoiceId("");
                }}
              >
                <option value="">
                  {kind === "Customer Return"
                    ? "Select customer..."
                    : "Select supplier..."}
                </option>
                {(kind === "Customer Return"
                  ? state.customers
                  : state.suppliers
                ).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>

            {kind === "Customer Return" && (
              <div className="sm:col-span-2">
                <Label>Original Sales Invoice (Recommended)</Label>
                <Select
                  value={selectedInvoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    setSelectedInvoiceId(invId);
                    const inv = state.invoices.find((i) => i.id === invId);
                    if (inv) {
                      setPartyId(inv.customerId);
                      setReferenceNumber(inv.invoiceNumber);
                      if (inv.items.length === 1) {
                        const first = inv.items[0];
                        setProductId(first.productId);
                        setUnit(first.unit);
                        setCreditAmount(
                          recomputeSuggestedCredit(
                            first.productId,
                            first.unit,
                            quantity,
                            inv.customerId
                          )
                        );
                      } else {
                        setProductId("");
                      }
                    }
                  }}
                >
                  <option value="">
                    Select sales invoice (or enter manual reference below)...
                  </option>
                  {customerInvoices.map((inv) => {
                    const custName =
                      inv.customerNameSnapshot ??
                      state.customers.find((c) => c.id === inv.customerId)
                        ?.name ??
                      "";
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {custName} (
                        {formatCurrency(inv.totalAmount)})
                      </option>
                    );
                  })}
                </Select>
              </div>
            )}

            <div>
              <Label>Beverage Product *</Label>
              <Select
                required
                value={productId}
                onChange={(e) => {
                  const nextProd = e.target.value;
                  setProductId(nextProd);
                  setCreditAmount(
                    recomputeSuggestedCredit(nextProd, unit, quantity, partyId)
                  );
                }}
              >
                <option value="">Select beverage SKU...</option>
                {selectableProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Condition</Label>
              <Select
                value={condition}
                onChange={(e) => {
                  const nextCond = e.target.value as ReturnRecord["condition"];
                  setCondition(nextCond);
                  if (!RESTOCKABLE_CONDITIONS.has(nextCond)) {
                    setRestockable(false);
                  } else {
                    setRestockable(true);
                  }
                }}
              >
                <option value="Sellable">Sellable (Unopened / Resalable)</option>
                <option value="Good">Good (Resalable)</option>
                <option value="Opened">Opened (Non-sellable)</option>
                <option value="Damaged">Damaged / Broken</option>
                <option value="Expired">Expired</option>
              </Select>
            </div>
            <div>
              <Label>Unit</Label>
              <Select
                value={unit}
                onChange={(e) => {
                  const nextU = e.target.value as PackagingUnit;
                  setUnit(nextU);
                  setCreditAmount(
                    recomputeSuggestedCredit(productId, nextU, quantity, partyId)
                  );
                }}
              >
                <option value="Case">Case</option>
                <option value="Carton">Carton</option>
                <option value="Pack">Pack</option>
                <option value="Bottle">Bottle</option>
              </Select>
            </div>
            <div>
              <Label>Quantity *</Label>
              <Input
                type="number"
                min={1}
                required
                placeholder="e.g. 2"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setCreditAmount(
                    recomputeSuggestedCredit(
                      productId,
                      unit,
                      e.target.value,
                      partyId
                    )
                  );
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label>Reference Invoice / PO #</Label>
              <Input
                value={referenceNumber}
                placeholder="e.g. INV-2026-0001"
                onChange={(e) => setReferenceNumber(e.target.value)}
              />
            </div>
            <div>
              <Label>Credit Note Value (LKR) *</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                required
                placeholder="Auto-calculated"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Return Reason</Label>
              <Input
                value={reason}
                placeholder="e.g. Short expiry / Breakage"
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={RESTOCKABLE_CONDITIONS.has(condition) && restockable}
              disabled={!RESTOCKABLE_CONDITIONS.has(condition)}
              onChange={(e) => setRestockable(e.target.checked)}
            />
            <span>
              Eligible for restocking into sellable warehouse inventory
              {!RESTOCKABLE_CONDITIONS.has(condition) && (
                <span className="ml-1 text-rose-600 font-medium">
                  (Disabled: {condition} goods cannot be restocked)
                </span>
              )}
            </span>
          </label>

          <div>
            <Label>Inspection Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe return condition and batch details..."
            />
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
              {submitting ? "Logging..." : "Log Return"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
