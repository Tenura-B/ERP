"use client";

import * as React from "react";
import {
  CheckCircle2,
  MapPin,
  Navigation,
  Package,
  Plus,
  Truck,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Delivery, DeliveryStop } from "@/types/erp";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { getPackagingBottlesPerUnit } from "@/lib/inventory-helpers";
import { formatCurrency, formatDate, localTodayIso } from "@/lib/utils";

export function DeliveriesView() {
  const {
    state,
    hasPermission,
    createDelivery,
    updateDeliveryStatus,
    updateDeliveryStop,
  } = useErp();

  const canWrite = hasPermission("deliveries:write");

  const [createOpen, setCreateOpen] = React.useState(false);
  const [routeName, setRouteName] = React.useState("");
  const [warehouseName, setWarehouseName] = React.useState("");
  const [dispatchDate, setDispatchDate] = React.useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState("");
  const [deliveryNotes, setDeliveryNotes] = React.useState("");
  const [vehicleId, setVehicleId] = React.useState("");
  const [driverId, setDriverId] = React.useState("");
  const [selectedOrders, setSelectedOrders] = React.useState<string[]>([]);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [stopModal, setStopModal] = React.useState<{
    delivery: Delivery;
    stop: DeliveryStop;
  } | null>(null);
  const [stopStatus, setStopStatus] = React.useState<
    "Delivered" | "Partial" | "Failed"
  >("Delivered");
  const [deliveredCases, setDeliveredCases] = React.useState("0");
  const [itemQtyMap, setItemQtyMap] = React.useState<Record<string, string>>(
    {}
  );
  const [cashCollected, setCashCollected] = React.useState("0");
  const [cashReconciled, setCashReconciled] = React.useState(true);
  const [podSignedBy, setPodSignedBy] = React.useState("");
  const [failureReason, setFailureReason] = React.useState("");

  const dispatchableOrders = state.orders.filter(
    (o) =>
      o.orderType === "Sales Order" &&
      [
        "Confirmed",
        "Partially Delivered",
      ].includes(o.status) &&
      o.items.some((it) => it.quantity - it.deliveredQty > 0) &&
      !state.deliveries.some((d) =>
        d.stops.some((s) => s.orderId === o.id && s.status === "Pending")
      )
  );

  const estimateOrderCases = React.useCallback(
    (orderId: string) => {
      const ord = state.orders.find((o) => o.id === orderId);
      if (!ord) return 0;
      const total = ord.items.reduce((sum, item) => {
        const remQty = Math.max(0, item.quantity - item.deliveredQty);
        if (remQty <= 0) return sum;
        const prod = state.products.find((p) => p.id === item.productId);
        const factor = prod ? getPackagingBottlesPerUnit(prod, item.unit) : 1;
        const perCase = Math.max(1, prod?.bottlesPerCase ?? 1);
        return sum + (remQty * factor) / perCase;
      }, 0);
      return Math.max(1, Math.ceil(total));
    },
    [state.orders, state.products]
  );

  const selectedVehicle = state.vehicles.find((v) => v.id === vehicleId);
  const selectedRouteCases = selectedOrders.reduce(
    (sum, oid) => sum + estimateOrderCases(oid),
    0
  );
  const overCapacity = Boolean(
    selectedVehicle && selectedRouteCases > selectedVehicle.capacityCases
  );

  const openCreateModal = () => {
    setFormError(null);
    const today = localTodayIso();
    setRouteName("");
    setWarehouseName(state.settings.warehouseName);
    setDispatchDate(today);
    setExpectedDeliveryDate(today);
    setDeliveryNotes("");
    setVehicleId("");
    setDriverId("");
    setSelectedOrders([]);
    setCreateOpen(true);
  };

  const openUpdateStop = (delivery: Delivery, stop: DeliveryStop) => {
    setFormError(null);
    setStopStatus("Delivered");
    setDeliveredCases(String(stop.plannedCases));
    const map: Record<string, string> = {};
    for (const item of stop.items ?? []) {
      map[item.orderItemId] = String(item.plannedQty);
    }
    setItemQtyMap(map);
    setCashCollected(String(stop.cashExpected));
    setCashReconciled(true);
    setPodSignedBy("");
    setFailureReason("");
    setStopModal({ delivery, stop });
  };

  const handleStopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stopModal) return;
    setFormError(null);

    const stopItems = stopModal.stop.items ?? [];
    const deliveredItemsPayload =
      stopStatus === "Partial" && stopItems.length > 0
        ? stopItems.map((it) => ({
            orderItemId: it.orderItemId,
            deliveredQty: Math.min(
              it.plannedQty,
              Math.max(0, Math.trunc(Number(itemQtyMap[it.orderItemId]) || 0))
            ),
          }))
        : undefined;

    setSubmitting(true);
    try {
      const res = await updateDeliveryStop({
        deliveryId: stopModal.delivery.id,
        stopId: stopModal.stop.id,
        status: stopStatus,
        deliveredCases:
          stopStatus === "Failed" ? 0 : Math.max(0, Number(deliveredCases) || 0),
        deliveredItems: deliveredItemsPayload,
        cashCollected:
          stopStatus === "Failed" ? 0 : Math.max(0, Number(cashCollected) || 0),
        cashReconciled: stopStatus === "Failed" ? false : cashReconciled,
        podSignedBy: podSignedBy.trim() || undefined,
        failureReason:
          stopStatus === "Failed" ? failureReason.trim() : undefined,
      });
      if (res.ok) {
        setFeedback(res);
        setStopModal(null);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!vehicleId || !driverId) {
      setFormError("Please select both a vehicle and an available driver.");
      return;
    }
    if (selectedOrders.length === 0) {
      setFormError("Select at least one confirmed order for this route.");
      return;
    }
    if (overCapacity) {
      setFormError("Selected route load exceeds chosen vehicle capacity.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createDelivery({
        routeName: routeName.trim(),
        warehouseName: warehouseName.trim() || state.settings.warehouseName,
        dispatchDate,
        expectedDeliveryDate: expectedDeliveryDate || dispatchDate,
        vehicleId,
        driverId,
        orderIds: selectedOrders,
        notes: deliveryNotes.trim() || undefined,
      });
      if (res.ok) {
        setFeedback(res);
        setCreateOpen(false);
        setSelectedOrders([]);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const allStops = state.deliveries.flatMap((d) => d.stops);
  const totalCashExpected = allStops.reduce((s, x) => s + x.cashExpected, 0);
  const totalCashCollected = allStops.reduce((s, x) => s + x.cashCollected, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Delivery & Dispatch Management"
        description="Assign vehicles and drivers, manage route loading, record POD/partial deliveries, and reconcile driver cash."
        actions={
          canWrite ? (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Create Delivery Route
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
          title="Active Delivery Routes"
          value={String(state.deliveries.length)}
          sublabel={`${allStops.length} scheduled customer stops`}
          icon={Truck}
          tone="navy"
        />
        <KpiCard
          title="Completed Drops"
          value={String(
            allStops.filter(
              (s) => s.status === "Delivered" || s.status === "Partial"
            ).length
          )}
          sublabel={`${allStops.filter((s) => s.status === "Pending").length} pending drops`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <KpiCard
          title="Driver Cash Reconciliation"
          value={formatCurrency(totalCashCollected)}
          sublabel={`Expected COD: ${formatCurrency(totalCashExpected)}`}
          icon={Wallet}
          tone="amber"
        />
      </div>

      <div className="space-y-4">
        {state.deliveries.map((del) => {
          const vehicle = state.vehicles.find((v) => v.id === del.vehicleId);
          const driver = state.drivers.find((d) => d.id === del.driverId);
          return (
            <Card key={del.id}>
              <CardHeader className="border-b border-slate-100 pb-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-bold text-[#163b6b]">
                    {del.deliveryNumber}
                  </span>
                  <CardTitle>{del.routeName}</CardTitle>
                  <StatusBadge status={del.status} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>
                    {formatDate(del.dispatchDate)} ·{" "}
                    <strong>{vehicle?.registrationNumber}</strong> ({driver?.name})
                  </span>
                  {canWrite && del.status === "Pending Dispatch" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () =>
                        setFeedback(
                          await updateDeliveryStatus(del.id, "Loading")
                        )
                      }
                    >
                      <Package className="h-3.5 w-3.5" />
                      Mark Loading
                    </Button>
                  )}
                  {canWrite &&
                    (del.status === "Pending Dispatch" ||
                      del.status === "Loading") && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () =>
                          setFeedback(
                            await updateDeliveryStatus(del.id, "In Transit")
                          )
                        }
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        Depart (In Transit)
                      </Button>
                    )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-100">
                  {del.stops.map((stop, idx) => {
                    const cust = state.customers.find(
                      (c) => c.id === stop.customerId
                    );
                    const ord = state.orders.find((o) => o.id === stop.orderId);
                    return (
                      <div
                        key={stop.id}
                        className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-start gap-3">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900">
                                {cust?.name ?? stop.customerId}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {ord?.orderNumber}
                              </span>
                              <StatusBadge status={stop.status} />
                            </div>
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                              <MapPin className="h-3 w-3" />
                              {cust?.deliveryAddress}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs">
                          <div className="text-right tabular-nums">
                            <p className="font-semibold text-slate-900">
                              {stop.deliveredCases}/{stop.plannedCases} cases
                            </p>
                            <p className="text-[11px] text-slate-500">
                              COD: {formatCurrency(stop.cashCollected)} /{" "}
                              {formatCurrency(stop.cashExpected)}
                            </p>
                          </div>
                          {stop.status === "Pending" ? (
                            canWrite ? (
                              <Button
                                size="sm"
                                onClick={() => openUpdateStop(del, stop)}
                              >
                                Record POD / Status
                              </Button>
                            ) : (
                              <StatusBadge status="Pending" />
                            )
                          ) : (
                            <span className="text-[11px] font-medium text-emerald-700">
                              {stop.podSignedBy
                                ? `Signed: ${stop.podSignedBy}`
                                : stop.failureReason ?? "Logged"}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Create Route Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Schedule Delivery Route"
        description="Assign confirmed customer orders to a company vehicle and driver."
      >
        <form onSubmit={handleCreateDelivery} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Route Name *</Label>
              <Input
                required
                placeholder="e.g. Colombo Metro North"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
              />
            </div>
            <div>
              <Label>Dispatch Warehouse</Label>
              <Input
                value={warehouseName}
                onChange={(e) => setWarehouseName(e.target.value)}
                placeholder="Central Distribution Warehouse"
              />
            </div>
            <div>
              <Label>Dispatch Date</Label>
              <Input
                type="date"
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Expected Delivery Date</Label>
              <Input
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Vehicle *</Label>
              <Select
                required
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
              >
                <option value="">Select operational vehicle...</option>
                {state.vehicles
                  .filter((v) => v.status !== "In Maintenance")
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.registrationNumber} — {v.model} ({v.capacityCases} cs)
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <Label>Driver *</Label>
              <Select
                required
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">Select driver...</option>
                {state.drivers
                  .filter((d) => d.status !== "Off Duty")
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.status})
                    </option>
                  ))}
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <Label className="mb-0">
                Select Ready Orders ({dispatchableOrders.length})
              </Label>
              {selectedVehicle && (
                <span
                  className={`font-medium tabular-nums ${
                    overCapacity ? "text-rose-600" : "text-slate-500"
                  }`}
                >
                  Load: ~{selectedRouteCases} / {selectedVehicle.capacityCases} cases
                </span>
              )}
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
              {dispatchableOrders.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">
                  No confirmed or picking orders available.
                </p>
              ) : (
                dispatchableOrders.map((ord) => {
                  const cust = state.customers.find(
                    (c) => c.id === ord.customerId
                  );
                  const checked = selectedOrders.includes(ord.id);
                  const estCases = estimateOrderCases(ord.id);
                  return (
                    <label
                      key={ord.id}
                      className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedOrders((prev) =>
                              e.target.checked
                                ? [...prev, ord.id]
                                : prev.filter((id) => id !== ord.id)
                            )
                          }
                        />
                        <span className="font-mono font-semibold">
                          {ord.orderNumber}
                        </span>
                        <span>{cust?.name}</span>
                        <span className="text-[11px] text-slate-400">
                          (~{estCases} cs)
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(ord.totalAmount)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || selectedOrders.length === 0 || overCapacity}
            >
              {submitting ? "Scheduling..." : "Dispatch Route"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Stop / POD Modal */}
      <Modal
        open={Boolean(stopModal)}
        onClose={() => setStopModal(null)}
        title="Record Delivery Outcome & POD"
        description="Support full, partial, or failed deliveries and reconcile cash collected by driver."
      >
        <form onSubmit={handleStopSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Delivery Outcome</Label>
              <Select
                value={stopStatus}
                onChange={(e) => {
                  const next = e.target.value as
                    | "Delivered"
                    | "Partial"
                    | "Failed";
                  setStopStatus(next);
                  if (next === "Failed") {
                    setDeliveredCases("0");
                    setCashCollected("0");
                    setCashReconciled(false);
                  } else if (next === "Delivered" && stopModal) {
                    setDeliveredCases(String(stopModal.stop.plannedCases));
                    setCashCollected(String(stopModal.stop.cashExpected));
                    setCashReconciled(true);
                  }
                }}
              >
                <option value="Delivered">Delivered (Full)</option>
                <option value="Partial">Partial Delivery</option>
                <option value="Failed">Failed Delivery</option>
              </Select>
            </div>
            <div>
              <Label>Total Cases Delivered</Label>
              <Input
                type="number"
                min={0}
                max={stopModal?.stop.plannedCases ?? undefined}
                disabled={stopStatus !== "Partial"}
                value={deliveredCases}
                onChange={(e) => setDeliveredCases(e.target.value)}
              />
            </div>
            <div>
              <Label>Cash Collected by Driver (LKR)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                disabled={stopStatus === "Failed"}
                value={cashCollected}
                onChange={(e) => setCashCollected(e.target.value)}
              />
            </div>
            <div>
              <Label>Proof of Delivery (Signed By)</Label>
              <Input
                value={podSignedBy}
                disabled={stopStatus === "Failed"}
                onChange={(e) => setPodSignedBy(e.target.value)}
                placeholder="Receiver name"
              />
            </div>
          </div>

          {stopStatus === "Partial" &&
            (stopModal?.stop.items?.length ?? 0) > 0 && (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <Label className="mb-0">
                  Delivered Quantity per SKU (undelivered stock releases automatically)
                </Label>
                <div className="divide-y divide-slate-100">
                  {stopModal!.stop.items!.map((it) => {
                    const prod = state.products.find(
                      (p) => p.id === it.productId
                    );
                    return (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-medium text-slate-900">
                            {prod?.name ?? it.productId}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Planned: {it.plannedQty} {it.unit}(s)
                          </p>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          max={it.plannedQty}
                          value={itemQtyMap[it.orderItemId] ?? "0"}
                          onChange={(e) =>
                            setItemQtyMap((prev) => ({
                              ...prev,
                              [it.orderItemId]: e.target.value,
                            }))
                          }
                          className="w-24 text-right tabular-nums"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {stopStatus === "Failed" && (
            <div>
              <Label>Failure Reason *</Label>
              <Input
                required
                value={failureReason}
                onChange={(e) => setFailureReason(e.target.value)}
                placeholder="Shop closed / unreachable / rejected"
              />
            </div>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              disabled={stopStatus === "Failed"}
              checked={cashReconciled}
              onChange={(e) => setCashReconciled(e.target.checked)}
            />
            Cash handed over &amp; reconciled with cashier
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStopModal(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={submitting}>
              {submitting ? "Saving POD..." : "Save Delivery POD"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
