"use client";

import * as React from "react";
import {
  Activity,
  CheckCircle2,
  Copy,
  MailPlus,
  Pencil,
  Plus,
  Shield,
  ShieldOff,
  Trash2,
  Users,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type {
  ActivityLog,
  ErpRoleDefinition,
  SystemUser,
  UserInvite,
  UserRole,
} from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";

const PERMISSION_GROUPS: {
  group: string;
  items: { key: string; label: string }[];
}[] = [
  {
    group: "Overview",
    items: [{ key: "dashboard:view", label: "View Dashboard" }],
  },
  {
    group: "Sales & Counter",
    items: [
      { key: "pos:access", label: "Counter POS" },
      { key: "orders:read", label: "View Orders" },
      { key: "orders:write", label: "Create & Edit Orders" },
      { key: "orders:high_discount", label: "Approve High Discounts (up to 50%)" },
      { key: "customers:read", label: "View Customers" },
      { key: "customers:write", label: "Create & Edit Customers" },
      { key: "invoices:read", label: "View Invoices" },
      { key: "invoices:write", label: "Issue & Void Invoices" },
    ],
  },
  {
    group: "Inventory & Supply",
    items: [
      { key: "products:read", label: "View Products" },
      { key: "products:write", label: "Manage Products" },
      { key: "inventory:read", label: "View Inventory" },
      { key: "inventory:write", label: "Adjust Stock" },
      { key: "inventory:manual_deduct", label: "Manual Stock Deduction (no reason code)" },
      { key: "purchases:read", label: "View Purchases" },
      { key: "purchases:write", label: "Create POs & Receive GRNs" },
      { key: "returns:read", label: "View Returns" },
      { key: "returns:write", label: "Create & Resolve Returns" },
    ],
  },
  {
    group: "Logistics & Fleet",
    items: [
      { key: "deliveries:read", label: "View Deliveries" },
      { key: "deliveries:write", label: "Dispatch & Complete Deliveries" },
      { key: "vehicles:read", label: "View Vehicles & Drivers" },
      { key: "vehicles:write", label: "Manage Vehicles & Drivers" },
      { key: "trips:read", label: "View Van Trips (all)" },
      { key: "trips:write", label: "Plan, Load & Dispatch Van Trips" },
      { key: "trips:settle", label: "Settle Van Trips (restock & cash)" },
      { key: "trips:approve_variance", label: "Approve Cash Shortages at End Day" },
      { key: "vansales:write", label: "Van Sales (rep: sell & take returns)" },
    ],
  },
  {
    group: "Finance & Analytics",
    items: [
      { key: "payments:read", label: "View Payments" },
      { key: "payments:write", label: "Record & Reverse Payments" },
      { key: "expenses:read", label: "View Expenses" },
      { key: "expenses:write", label: "Record & Delete Expenses" },
      { key: "accounting:read", label: "View Accounting" },
      { key: "reports:read", label: "View Reports & Analytics" },
    ],
  },
  {
    group: "Administration",
    items: [
      { key: "users:manage", label: "Manage Users, Roles & Logs" },
      { key: "settings:manage", label: "Manage System Settings" },
    ],
  },
];

const ALL_PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((g) =>
  g.items.map((item) => item.key)
);

const PERMISSION_LABEL_MAP = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => g.items.map((item) => [item.key, item.label]))
);

function formatPermissionBadge(perm: string): string {
  if (perm === "*") return "Full System Access";
  return PERMISSION_LABEL_MAP[perm] ?? perm;
}

export function UsersView() {
  const {
    state,
    activeUser,
    addUser,
    updateUserRole,
    approveUser,
    revokeUserSessions,
    createInvite,
    createRole,
    updateRole,
    deleteRole,
  } = useErp();

  const [tab, setTab] = React.useState<"users" | "roles" | "invites" | "logs">(
    "users"
  );
  const [userModalOpen, setUserModalOpen] = React.useState(false);
  const [inviteModalOpen, setInviteModalOpen] = React.useState(false);
  const [roleModalOpen, setRoleModalOpen] = React.useState(false);
  const [editingRole, setEditingRole] =
    React.useState<ErpRoleDefinition | null>(null);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const availableRoleNames = React.useMemo(
    () => ["Admin", ...state.roles.map((r) => r.name)],
    [state.roles]
  );

  // Add User state
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>("Admin");

  // Invite User state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<UserRole>("Admin");
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);

  // Create / Edit Role state
  const [roleName, setRoleName] = React.useState("");
  const [roleDescription, setRoleDescription] = React.useState("");
  const [rolePermissions, setRolePermissions] = React.useState<string[]>([
    "dashboard:view",
  ]);

  const defaultRole = state.roles[0]?.name ?? "Admin";
  const selectedRole = availableRoleNames.includes(role) ? role : defaultRole;
  const selectedInviteRole = availableRoleNames.includes(inviteRole)
    ? inviteRole
    : defaultRole;

  const runFeedbackAction = async (
    action: () => Promise<{ ok: boolean; message: string }>
  ) => {
    const res = await action();
    setFeedback(res);
  };

  const openCreateRoleModal = () => {
    setEditingRole(null);
    setRoleName("");
    setRoleDescription("");
    setRolePermissions(["dashboard:view"]);
    setRoleModalOpen(true);
  };

  const openEditRoleModal = (r: ErpRoleDefinition) => {
    setEditingRole(r);
    setRoleName(r.name);
    setRoleDescription(r.description);
    setRolePermissions(r.permissions.filter((p) => p !== "*"));
    setRoleModalOpen(true);
  };

  const togglePermission = (perm: string) => {
    setRolePermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: roleName.trim(),
      description: roleDescription.trim(),
      permissions: rolePermissions,
    };
    const res = editingRole
      ? await updateRole(editingRole.id, payload)
      : await createRole(payload);
    setFeedback({ ok: res.ok, message: res.message });
    if (res.ok) {
      setRoleModalOpen(false);
      setTab("roles");
    }
  };

  const userColumns: ColumnDef<SystemUser>[] = [
    {
      key: "name",
      header: "User",
      cell: (u) => (
        <div>
          <p className="font-semibold text-slate-900">
            {u.name}{" "}
            {u.id === activeUser.id && (
              <span className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                You
              </span>
            )}
          </p>
          <p className="text-[11px] text-slate-500">{u.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      cell: (u) => {
        const activeAdmins = state.users.filter(
          (x) => x.role === "Admin" && x.status === "Active"
        ).length;
        const lockedSoleAdmin =
          u.role === "Admin" && u.status === "Active" && activeAdmins <= 1;
        const roleOptions = availableRoleNames.includes(u.role)
          ? availableRoleNames
          : [u.role, ...availableRoleNames];

        return (
          <Select
            aria-label={`Role for ${u.name}`}
            value={u.role}
            disabled={lockedSoleAdmin}
            title={
              lockedSoleAdmin
                ? "Cannot demote the sole active Admin account"
                : undefined
            }
            onChange={(e) =>
              void runFeedbackAction(() =>
                updateUserRole(u.id, e.target.value as UserRole, u.status)
              )
            }
            className="h-8 w-44 text-xs"
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        );
      },
    },
    {
      key: "perms",
      header: "Assigned Permissions",
      cell: (u) => {
        const visiblePerms = u.permissions.slice(0, 4);
        const remaining = u.permissions.length - visiblePerms.length;
        return (
          <div className="flex flex-wrap gap-1">
            {u.permissions.length === 0 ? (
              <span className="text-[11px] text-slate-400">
                No permissions assigned
              </span>
            ) : (
              <>
                {visiblePerms.map((p) => (
                  <span
                    key={p}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                  >
                    {formatPermissionBadge(p)}
                  </span>
                ))}
                {remaining > 0 && (
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                    +{remaining} more
                  </span>
                )}
              </>
            )}
          </div>
        );
      },
    },
    {
      key: "login",
      header: "Last Activity",
      cell: (u) => (
        <span className="text-[11px] text-slate-500">{u.lastLogin}</span>
      ),
    },
    {
      key: "status",
      header: "Status & Actions",
      cell: (u) => {
        const canApprove = availableRoleNames.includes(u.role);
        return (
          <div className="flex items-center gap-2">
            {u.status === "Pending" ? (
              <Button
                size="sm"
                onClick={() =>
                  void runFeedbackAction(() =>
                    approveUser(
                      u.id,
                      canApprove ? u.role : (state.roles[0]?.name ?? "Admin")
                    )
                  )
                }
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve
              </Button>
            ) : (
              <button
                type="button"
                disabled={u.id === activeUser.id}
                title={
                  u.id === activeUser.id
                    ? "Cannot deactivate your own account"
                    : "Toggle Active / Inactive status"
                }
                onClick={() =>
                  void runFeedbackAction(() =>
                    updateUserRole(
                      u.id,
                      u.role,
                      u.status === "Active" ? "Inactive" : "Active"
                    )
                  )
                }
                className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
              >
                <StatusBadge status={u.status} />
              </button>
            )}
            <Button
              size="sm"
              variant="outline"
              title="Revoke all refresh sessions for this user"
              onClick={() =>
                void runFeedbackAction(() => revokeUserSessions(u.id))
              }
            >
              <ShieldOff className="h-3.5 w-3.5" />
              Revoke
            </Button>
          </div>
        );
      },
    },
  ];

  const roleColumns: ColumnDef<ErpRoleDefinition>[] = [
    {
      key: "name",
      header: "Role Name",
      cell: (r) => (
        <div>
          <p className="font-semibold text-slate-900">{r.name}</p>
          {r.description && (
            <p className="text-[11px] text-slate-500">{r.description}</p>
          )}
        </div>
      ),
    },
    {
      key: "permissions",
      header: "Permissions",
      cell: (r) => {
        const visible = r.permissions.slice(0, 5);
        const extra = r.permissions.length - visible.length;
        return (
          <div className="flex flex-wrap gap-1">
            {visible.map((p) => (
              <span
                key={p}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
              >
                {formatPermissionBadge(p)}
              </span>
            ))}
            {extra > 0 && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                +{extra} more
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "users",
      header: "Assigned Users",
      cell: (r) => {
        const count = state.users.filter((u) => u.role === r.name).length;
        return <span className="text-xs font-medium text-slate-700">{count}</span>;
      },
    },
    {
      key: "actions",
      header: "Actions",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditRoleModal(r)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void runFeedbackAction(() => deleteRole(r.id))}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const inviteColumns: ColumnDef<UserInvite>[] = [
    {
      key: "email",
      header: "Invited Email",
      cell: (inv) => (
        <span className="font-medium text-slate-900">{inv.email}</span>
      ),
    },
    {
      key: "role",
      header: "Assigned Role",
      cell: (inv) => (
        <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
          {inv.role}
        </span>
      ),
    },
    {
      key: "code",
      header: "Invite Code",
      cell: (inv) => (
        <span className="font-mono text-xs font-semibold text-slate-800">
          {inv.code}
        </span>
      ),
    },
    {
      key: "expires",
      header: "Expires",
      cell: (inv) => (
        <span className="text-xs text-slate-500">
          {inv.expiresAt.slice(0, 10)}
        </span>
      ),
    },
    {
      key: "copy",
      header: "Share Link",
      cell: (inv) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const url = `${window.location.origin}/signup?invite=${encodeURIComponent(
              inv.code
            )}&email=${encodeURIComponent(inv.email)}`;
            void navigator.clipboard.writeText(url);
            setCopiedCode(inv.code);
            setTimeout(() => setCopiedCode(null), 2000);
          }}
        >
          <Copy className="h-3.5 w-3.5" />
          {copiedCode === inv.code ? "Copied!" : "Copy Signup Link"}
        </Button>
      ),
    },
  ];

  const logColumns: ColumnDef<ActivityLog>[] = [
    {
      key: "ts",
      header: "Time",
      cell: (l) => (
        <span className="font-mono text-[11px] text-slate-500">
          {l.timestamp}
        </span>
      ),
    },
    {
      key: "user",
      header: "User",
      cell: (l) => (
        <span>
          <strong>{l.userName}</strong>{" "}
          <span className="text-slate-400">({l.role})</span>
        </span>
      ),
    },
    { key: "mod", header: "Module", cell: (l) => l.module },
    { key: "act", header: "Action", cell: (l) => l.action },
    { key: "det", header: "Details", cell: (l) => l.details },
  ];

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addUser({
      name,
      email,
      password,
      role: selectedRole,
      status: "Active",
    });
    setFeedback(res);
    if (res.ok) {
      setUserModalOpen(false);
      setName("");
      setEmail("");
      setPassword("");
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createInvite({
      email: inviteEmail,
      role: selectedInviteRole,
    });
    setFeedback({ ok: res.ok, message: res.message });
    if (res.ok) {
      setInviteModalOpen(false);
      setInviteEmail("");
      setTab("invites");
    }
  };

  const pendingUsersCount = state.users.filter(
    (u) => u.status === "Pending"
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users, Roles & Activity Logs"
        description="Create custom roles with granular permissions, provision employees, revoke sessions, and review audit logs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={openCreateRoleModal}>
              <Shield className="h-4 w-4" />
              Create Role
            </Button>
            <Button variant="outline" onClick={() => setInviteModalOpen(true)}>
              <MailPlus className="h-4 w-4" />
              Invite Employee
            </Button>
            <Button onClick={() => setUserModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Add System User
            </Button>
          </div>
        }
      />

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Active Users"
          value={String(state.users.filter((u) => u.status === "Active").length)}
          sublabel={
            pendingUsersCount > 0
              ? `${pendingUsersCount} account(s) awaiting approval`
              : `Out of ${state.users.length} provisioned users`
          }
          icon={Users}
          tone="navy"
        />
        <KpiCard
          title="RBAC Roles"
          value={`${state.roles.length + 1} Role${state.roles.length === 0 ? "" : "s"}`}
          sublabel={
            state.roles.length === 0
              ? "Built-in Admin only — create custom roles anytime"
              : `Admin + ${state.roles.length} custom role(s)`
          }
          icon={Shield}
          tone="emerald"
        />
        <KpiCard
          title="Audit Events"
          value={String(state.activityLogs.length)}
          sublabel="Traceable ERP transactions"
          icon={Activity}
          tone="purple"
        />
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "users", label: "Users & Permissions", count: state.users.length },
              {
                id: "roles",
                label: "Roles & Permissions",
                count: state.roles.length + 1,
              },
              {
                id: "invites",
                label: "Pending Invites",
                count: state.invites.length,
              },
              {
                id: "logs",
                label: "Activity Audit Logs",
                count: state.activityLogs.length,
              },
            ]}
          />
          {tab === "users" ? (
            <DataTable
              data={state.users}
              columns={userColumns}
              keyExtractor={(u) => u.id}
            />
          ) : tab === "roles" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Admin <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">Built-in</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Full unrestricted system access (`*`) — cannot be modified or deleted.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-600">
                  {state.users.filter((u) => u.role === "Admin").length} user(s)
                </span>
              </div>
              <DataTable
                data={state.roles}
                columns={roleColumns}
                keyExtractor={(r) => r.id}
                emptyMessage="No custom roles created yet. Click Create Role to define roles for your team."
              />
            </div>
          ) : tab === "invites" ? (
            <DataTable
              data={state.invites}
              columns={inviteColumns}
              keyExtractor={(inv) => inv.id}
              emptyMessage="No pending invite codes. Use Invite Employee to issue one."
            />
          ) : (
            <DataTable
              data={state.activityLogs}
              columns={logColumns}
              keyExtractor={(l) => l.id}
            />
          )}
        </CardContent>
      </Card>

      {/* Add User Directly Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title="Add Samsons Distributing OS User"
        description="Creates an active employee login immediately with Argon2id password protection."
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <Label>Full Name *</Label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label>Work Email *</Label>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <Label>Initial Password *</Label>
            <Input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 chars, upper, lower, number & symbol"
            />
          </div>
          <div>
            <Label>Assigned Role</Label>
            <Select
              value={selectedRole}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {availableRoleNames.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
            {state.roles.length === 0 && (
              <p className="mt-1 text-[11px] text-slate-500">
                Only built-in Admin exists so far. Use Create Role to add custom roles first.
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUserModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Create User</Button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Role Modal */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title={editingRole ? `Edit Role: ${editingRole.name}` : "Create Custom Role"}
        description="Choose the exact ERP module permissions for employees assigned to this role."
        size="lg"
      >
        <form onSubmit={handleSaveRole} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Role Name *</Label>
              <Input
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="e.g. Sales Supervisor, Cashier, Dispatcher"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Input
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                placeholder="Optional summary of responsibilities"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Module Permissions ({rolePermissions.length} selected)</Label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRolePermissions(ALL_PERMISSION_KEYS)}
                  className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setRolePermissions(["dashboard:view"])}
                  className="text-[11px] font-medium text-slate-500 hover:underline cursor-pointer"
                >
                  Reset minimal
                </button>
              </div>
            </div>

            <div className="max-h-72 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              {PERMISSION_GROUPS.map((grp) => (
                <div key={grp.group} className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {grp.group}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {grp.items.map((item) => {
                      const checked = rolePermissions.includes(item.key);
                      return (
                        <label
                          key={item.key}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                            checked
                              ? "border-blue-300 bg-blue-50/80 text-slate-900"
                              : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePermission(item.key)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                          />
                          <span>{item.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRoleModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={rolePermissions.length === 0}>
              {editingRole ? "Save Role Changes" : "Create Role"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Invite Employee Modal */}
      <Modal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title="Invite Employee to Samsons Distributing OS"
        description="Generates a 7-day single-use code so your teammate can set their own password on /signup."
        size="md"
      >
        <form onSubmit={handleCreateInvite} className="space-y-4">
          <div>
            <Label>Employee Work Email *</Label>
            <Input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="staff@company.com"
            />
          </div>
          <div>
            <Label>Assigned Role</Label>
            <Select
              value={selectedInviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
            >
              {availableRoleNames.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setInviteModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Generate Invite Code</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
