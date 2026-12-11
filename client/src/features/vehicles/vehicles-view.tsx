"use client";

import * as React from "react";
import { Edit3, Fuel, Plus, Truck, UserPlus, Wrench } from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Driver, Vehicle } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { RecordsModal } from "./records-modal";
import {
  formatCurrency,
  formatDate,
  formatNumber,
  localTodayIso,
} from "@/lib/utils";

function addLocalDaysIso(days: number): string {
  const now = new Date();
  return localTodayIso(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  );
}

export function VehiclesView() {
  const {
    state,
    hasPermission,
    addVehicle,
    updateVehicle,
    addDriver,
    updateDriver,
  } = useErp();

  const canWrite = hasPermission("vehicles:write");

  const [tab, setTab] = React.useState<"vehicles" | "drivers">("vehicles");
  const [records, setRecords] = React.useState<{ kind: "vehicle" | "driver"; id: string } | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [driverModalOpen, setDriverModalOpen] = React.useState(false);
  const [editingVehicleId, setEditingVehicleId] = React.useState<string | null>(
    null
  );
  const [editingDriverId, setEditingDriverId] = React.useState<string | null>(
    null
  );
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [reg, setReg] = React.useState("");
  const [model, setModel] = React.useState("");
  const [type, setType] = React.useState<Vehicle["type"]>("Distribution Lorry");
  const [capacity, setCapacity] = React.useState("");
  const [driverId, setDriverId] = React.useState("");
  const [vehStatus, setVehStatus] =
    React.useState<Vehicle["status"]>("Operational");
  const [nextServiceDate, setNextServiceDate] = React.useState("");
  const [mileageKm, setMileageKm] = React.useState("");

  const [drvName, setDrvName] = React.useState("");
  const [drvPhone, setDrvPhone] = React.useState("");
  const [drvLicense, setDrvLicense] = React.useState("");
  const [drvStatus, setDrvStatus] =
    React.useState<Driver["status"]>("Available");

  const openNewVehicleModal = () => {
    setFormError(null);
    setEditingVehicleId(null);
    setReg("");
    setModel("");
    setType("Distribution Lorry");
    setCapacity("");
    setDriverId("");
    setVehStatus("Operational");
    setNextServiceDate(addLocalDaysIso(90));
    setMileageKm("");
    setModalOpen(true);
  };

  const openEditVehicleModal = (v: Vehicle) => {
    setFormError(null);
    setEditingVehicleId(v.id);
    setReg(v.registrationNumber);
    setModel(v.model);
    setType(v.type);
    setCapacity(String(v.capacityCases));
    setDriverId(v.driverId);
    setVehStatus(v.status);
    setNextServiceDate(v.nextServiceDate);
    setMileageKm(String(v.mileageKm));
    setModalOpen(true);
  };

  const openNewDriverModal = () => {
    setFormError(null);
    setEditingDriverId(null);
    setDrvName("");
    setDrvPhone("");
    setDrvLicense("");
    setDrvStatus("Available");
    setDriverModalOpen(true);
  };

  const openEditDriverModal = (d: Driver) => {
    setFormError(null);
    setEditingDriverId(d.id);
    setDrvName(d.name);
    setDrvPhone(d.phone);
    setDrvLicense(d.licenseNumber);
    setDrvStatus(d.status);
    setDriverModalOpen(true);
  };

  const totalFuel = state.vehicles.reduce((s, v) => s + v.monthlyFuelCost, 0);
  const totalMaint = state.vehicles.reduce(
    (s, v) => s + v.monthlyMaintenanceCost,
    0
  );

  const vehicleColumns: ColumnDef<Vehicle>[] = [
    {
      key: "reg",
      header: "Vehicle",
      cell: (v) => (
        <div>
          <p className="font-mono font-bold text-slate-900">
            {v.registrationNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            {v.model} · {v.type}
          </p>
        </div>
      ),
    },
    {
      key: "driver",
      header: "Assigned Driver",
      cell: (v) =>
        state.drivers.find((d) => d.id === v.driverId)?.name ?? "Unassigned",
    },
    {
      key: "cap",
      header: "Capacity",
      align: "center",
      cell: (v) => (
        <span className="tabular-nums font-medium">{v.capacityCases} cases</span>
      ),
    },
    {
      key: "service",
      header: "Service & Mileage",
      cell: (v) => (
        <div className="text-[11px]">
          <p className="text-slate-700">
            Next service: {formatDate(v.nextServiceDate)}
          </p>
          <p className="text-slate-400 tabular-nums">
            {formatNumber(v.mileageKm)} km
          </p>
        </div>
      ),
    },
    {
      key: "costs",
      header: "MTD Fuel + Maint.",
      align: "right",
      cell: (v) => (
        <div className="tabular-nums text-right">
          <p className="font-semibold text-slate-900">
            {formatCurrency(v.monthlyFuelCost + v.monthlyMaintenanceCost)}
          </p>
          <p className="text-[11px] text-slate-400">
            Fuel {formatCurrency(v.monthlyFuelCost)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (v) => <StatusBadge status={v.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (v) => (
        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="outline" onClick={() => setRecords({ kind: "vehicle", id: v.id })}>
            Records
          </Button>
          {canWrite && (
            <Button size="sm" variant="outline" onClick={() => openEditVehicleModal(v)}>
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  const driverColumns: ColumnDef<Driver>[] = [
    {
      key: "name",
      header: "Driver",
      cell: (d) => (
        <div>
          <p className="font-semibold text-slate-900">{d.name}</p>
          <p className="text-[11px] text-slate-500">{d.phone}</p>
        </div>
      ),
    },
    {
      key: "lic",
      header: "License #",
      cell: (d) => <span className="font-mono text-xs">{d.licenseNumber}</span>,
    },
    {
      key: "veh",
      header: "Assigned Vehicle",
      cell: (d) =>
        state.vehicles.find((v) => v.driverId === d.id)?.registrationNumber ??
        "—",
    },
    {
      key: "status",
      header: "Status",
      cell: (d) => <StatusBadge status={d.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (d) => (
        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="outline" onClick={() => setRecords({ kind: "driver", id: d.id })}>
            Records
          </Button>
          {canWrite && (
            <Button size="sm" variant="outline" onClick={() => openEditDriverModal(d)}>
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const capNum = Math.trunc(Number(capacity) || 0);
    if (capNum < 10) {
      setFormError("Case capacity must be at least 10 cases.");
      return;
    }

    const existing = editingVehicleId
      ? state.vehicles.find((v) => v.id === editingVehicleId)
      : null;

    setSubmitting(true);
    try {
      const payload = {
        registrationNumber: reg.trim(),
        model: model.trim(),
        type,
        capacityCases: capNum,
        driverId,
        status: vehStatus,
        lastServiceDate: existing?.lastServiceDate ?? localTodayIso(),
        nextServiceDate: nextServiceDate || addLocalDaysIso(90),
        mileageKm: Math.max(0, Math.trunc(Number(mileageKm) || 0)),
        monthlyFuelCost: existing?.monthlyFuelCost ?? 0,
        monthlyMaintenanceCost: existing?.monthlyMaintenanceCost ?? 0,
      };
      const res = editingVehicleId
        ? await updateVehicle(editingVehicleId, payload)
        : await addVehicle(payload);
      if (res.ok) {
        setFeedback(res);
        setModalOpen(false);
        setEditingVehicleId(null);
      } else {
        setFormError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDriverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        name: drvName.trim(),
        phone: drvPhone.trim(),
        licenseNumber: drvLicense.trim(),
        status: drvStatus,
      };
      const res = editingDriverId
        ? await updateDriver(editingDriverId, payload)
        : await addDriver(payload);
      if (res.ok) {
        setFeedback(res);
        setDriverModalOpen(false);
        setEditingDriverId(null);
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
        title="Vehicle & Driver Management"
        description="Track company distribution trucks, driver assignments, maintenance schedules, fuel expenses, and fleet costs."
        actions={
          canWrite ? (
            <>
              <Button variant="outline" onClick={openNewDriverModal}>
                <UserPlus className="h-4 w-4" />
                Register Driver
              </Button>
              <Button onClick={openNewVehicleModal}>
                <Plus className="h-4 w-4" />
                Register Vehicle
              </Button>
            </>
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
          title="Company Fleet"
          value={`${state.vehicles.length} Vehicles`}
          sublabel={`${state.vehicles.filter((v) => v.status !== "In Maintenance").length} operational`}
          icon={Truck}
          tone="navy"
        />
        <KpiCard
          title="Monthly Fuel Spend"
          value={formatCurrency(totalFuel)}
          sublabel="Fleet diesel & fuel logs"
          icon={Fuel}
          tone="amber"
        />
        <KpiCard
          title="Maintenance Spend"
          value={formatCurrency(totalMaint)}
          sublabel="Scheduled service & repairs"
          icon={Wrench}
          tone="rose"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              {
                id: "vehicles",
                label: "Company Vehicles",
                count: state.vehicles.length,
              },
              {
                id: "drivers",
                label: "Drivers",
                count: state.drivers.length,
              },
            ]}
          />
          {tab === "vehicles" ? (
            <DataTable
              data={state.vehicles}
              columns={vehicleColumns}
              keyExtractor={(v) => v.id}
              onRowClick={(v) => setRecords({ kind: "vehicle", id: v.id })}
            />
          ) : (
            <DataTable
              data={state.drivers}
              columns={driverColumns}
              keyExtractor={(d) => d.id}
              onRowClick={(d) => setRecords({ kind: "driver", id: d.id })}
            />
          )}
        </CardContent>
      </Card>

      <RecordsModal kind={records?.kind ?? "vehicle"} id={records?.id ?? null} onClose={() => setRecords(null)} />
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingVehicleId
            ? "Edit Company Vehicle"
            : "Register Company Delivery Vehicle"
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
              <Label>Registration Number *</Label>
              <Input
                required
                value={reg}
                onChange={(e) => setReg(e.target.value)}
                placeholder="e.g. WP KJ-5520"
              />
            </div>
            <div>
              <Label>Vehicle Model *</Label>
              <Input
                required
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. Isuzu Elf 12ft"
              />
            </div>
            <div>
              <Label>Vehicle Type</Label>
              <Select
                value={type}
                onChange={(e) => setType(e.target.value as Vehicle["type"])}
              >
                <option value="Distribution Lorry">Distribution Lorry</option>
                <option value="Box Truck">Box Truck</option>
                <option value="Refrigerated Van">Refrigerated Van</option>
              </Select>
            </div>
            <div>
              <Label>Case Capacity *</Label>
              <Input
                type="number"
                min={10}
                required
                placeholder="e.g. 200"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div>
              <Label>Assign Driver</Label>
              <Select
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {state.drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.status})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Operational Status</Label>
              <Select
                value={vehStatus}
                onChange={(e) =>
                  setVehStatus(e.target.value as Vehicle["status"])
                }
              >
                <option value="Operational">Operational</option>
                <option value="On Route">On Route</option>
                <option value="In Maintenance">In Maintenance</option>
              </Select>
            </div>
            <div>
              <Label>Next Service Date</Label>
              <Input
                type="date"
                value={nextServiceDate}
                onChange={(e) => setNextServiceDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Odometer (km)</Label>
              <Input
                type="number"
                min={0}
                placeholder="0"
                value={mileageKm}
                onChange={(e) => setMileageKm(e.target.value)}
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
                : editingVehicleId
                  ? "Save Changes"
                  : "Save Vehicle"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={driverModalOpen}
        onClose={() => setDriverModalOpen(false)}
        title={
          editingDriverId ? "Edit Driver Details" : "Register Delivery Driver"
        }
      >
        <form onSubmit={handleDriverSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}
          <div>
            <Label>Driver Full Name *</Label>
            <Input
              required
              placeholder="Full name"
              value={drvName}
              onChange={(e) => setDrvName(e.target.value)}
            />
          </div>
          <div>
            <Label>Phone Number *</Label>
            <Input
              required
              placeholder="+94..."
              value={drvPhone}
              onChange={(e) => setDrvPhone(e.target.value)}
            />
          </div>
          <div>
            <Label>Driving License Number *</Label>
            <Input
              required
              placeholder="e.g. B4819201"
              value={drvLicense}
              onChange={(e) => setDrvLicense(e.target.value)}
            />
          </div>
          {editingDriverId && (
            <div>
              <Label>Driver Status</Label>
              <Select
                value={drvStatus}
                onChange={(e) =>
                  setDrvStatus(e.target.value as Driver["status"])
                }
              >
                <option value="Available">Available</option>
                <option value="On Route">On Route</option>
                <option value="Off Duty">Off Duty</option>
              </Select>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDriverModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingDriverId
                  ? "Save Changes"
                  : "Save Driver"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
