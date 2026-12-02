"use client";

import * as React from "react";
import {
  Activity,
  CheckCircle2,
  Copy,
  MailPlus,
  Plus,
  Shield,
  ShieldOff,
  Users,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { ActivityLog, SystemUser, UserInvite, UserRole } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";

const ROLES: UserRole[] = [
  "Admin",
  "Manager",
  "Sales Staff",
  "Warehouse Staff",
  "Accountant",
  "Driver",
];

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  Admin: ["All Modules", "Counter POS", "User Management", "System Settings"],
  Manager: ["Orders", "Counter POS", "Purchases", "Pricing", "Reports"],
  "Sales Staff": ["Sales & Orders", "Counter POS", "Customers", "Invoices"],
  "Warehouse Staff": ["Inventory", "Counter POS", "GRN Receiving", "Loading"],
  Accountant: ["Invoices", "Payments", "Accounting", "Expenses", "Reports"],
  Driver: ["Assigned Deliveries", "POD Upload", "Cash Collection"],
};

export function UsersView() {
  const {
    state,
    activeUser,
    addUser,
    updateUserRole,
    approveUser,
    revokeUserSessions,
    createInvite,
  } = useErp();

  const [tab, setTab] = React.useState<"users" | "invites" | "logs">("users");
  const [userModalOpen, setUserModalOpen] = React.useState(false);
  const [inviteModalOpen, setInviteModalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Add User state
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>("Sales Staff");

  // Invite User state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<UserRole>("Sales Staff");
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);

  const runFeedbackAction = async (
    action: () => Promise<{ ok: boolean; message: string }>
  ) => {
    const res = await action();
    setFeedback(res);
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
            className="h-8 w-40 text-xs"
          >
            {ROLES.map((r) => (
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
      cell: (u) => (
        <div className="flex flex-wrap gap-1">
          {ROLE_PERMISSIONS[u.role].map((p) => (
            <span
              key={p}
              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
            >
              {p}
            </span>
          ))}
        </div>
      ),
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
      cell: (u) => (
        <div className="flex items-center gap-2">
          {u.status === "Pending" ? (
            <Button
              size="sm"
              onClick={() =>
                void runFeedbackAction(() => approveUser(u.id, u.role))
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
      role,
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
      role: inviteRole,
    });
    setFeedback({ ok: res.ok, message: res.message });
    if (res.ok) {
      setInviteModalOpen(false);
      setInviteEmail("");
      setTab("invites");
    }
  };

  const pendingUsersCount = state.users.filter((u) => u.status === "Pending").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users, Roles & Activity Logs"
        description="Provision employees with invite codes, approve pending accounts, revoke sessions, and review audit logs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
          value="6 Roles"
          sublabel="Admin, Manager, Sales, Warehouse, Accountant, Driver"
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
              { id: "invites", label: "Pending Invites", count: state.invites.length },
              { id: "logs", label: "Activity Audit Logs", count: state.activityLogs.length },
            ]}
          />
          {tab === "users" ? (
            <DataTable
              data={state.users}
              columns={userColumns}
              keyExtractor={(u) => u.id}
            />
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
        title="Add DrinkFlow ERP User"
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
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {ROLES.map((r) => (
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
              onClick={() => setUserModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Create User</Button>
          </div>
        </form>
      </Modal>

      {/* Invite Employee Modal */}
      <Modal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title="Invite Employee to DrinkFlow ERP"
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
              placeholder="warehouse@company.com"
            />
          </div>
          <div>
            <Label>Assigned Role</Label>
            <Select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
            >
              {ROLES.map((r) => (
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
