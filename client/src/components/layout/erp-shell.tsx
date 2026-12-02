"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  Home,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Navigation,
  Package,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import { cn, daysUntil, formatCurrency } from "@/lib/utils";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";

interface NavItem {
  label: string;
  href: string;
  permission: string;
  icon: React.ComponentType<{ className?: string }>;
  hidden?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/", permission: "dashboard:view", icon: Home },
    ],
  },
  {
    id: "sales-counter",
    label: "Sales & Counter",
    items: [
      { label: "Counter POS", href: "/pos", permission: "pos:access", icon: ShoppingBag },
      { label: "Sales & Orders", href: "/orders", permission: "orders:read", icon: FileText },
      { label: "Customers", href: "/customers", permission: "customers:read", icon: Users },
      { label: "Invoices", href: "/invoices", permission: "invoices:read", icon: Receipt },
    ],
  },
  {
    id: "inventory-supply",
    label: "Inventory & Supply",
    items: [
      { label: "Products", href: "/products", permission: "products:read", icon: Package },
      { label: "Inventory", href: "/inventory", permission: "inventory:read", icon: Boxes },
      { label: "Purchases", href: "/purchases", permission: "purchases:read", icon: ShoppingCart },
      { label: "Returns", href: "/returns", permission: "returns:read", icon: RotateCcw },
    ],
  },
  {
    id: "logistics-fleet",
    label: "Logistics & Fleet",
    items: [
      { label: "Deliveries", href: "/deliveries", permission: "deliveries:read", icon: Navigation },
      { label: "Vehicles & Drivers", href: "/vehicles", permission: "vehicles:read", icon: Truck },
    ],
  },
  {
    id: "finance-analytics",
    label: "Finance & Analytics",
    items: [
      { label: "Payments", href: "/payments", permission: "payments:read", icon: CreditCard },
      { label: "Expenses", href: "/expenses", permission: "expenses:read", icon: Wallet, hidden: true },
      { label: "Accounting", href: "/accounting", permission: "accounting:read", icon: Calculator, hidden: true },
      { label: "Reports & Analytics", href: "/reports", permission: "reports:read", icon: BarChart3 },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    items: [
      { label: "Users & Roles", href: "/users", permission: "users:manage", icon: Shield },
      { label: "Settings", href: "/settings", permission: "settings:manage", icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

function getRequiredPermission(pathname: string): string | null {
  if (pathname === "/") return "dashboard:view";
  const match = ALL_NAV_ITEMS.find(
    (m) => m.href !== "/" && pathname.startsWith(m.href)
  );
  return match?.permission ?? null;
}

export function ErpShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    state,
    activeUser,
    authStatus,
    loading,
    serverError,
    hasPermission,
    refreshState,
    logout,
    logoutAll,
    changePassword,
    getProductStock,
  } = useErp();

  const isAuthRoute =
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/signup" ||
    pathname.startsWith("/signup/");

  const [collapsed, setCollapsed] = React.useState(false);
  const [collapsedGroups, setCollapsedGroups] = React.useState<
    Record<string, boolean>
  >({});
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [menuQuery, setMenuQuery] = React.useState("");
  const [alertsOpen, setAlertsOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [pwFeedback, setPwFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [pwSubmitting, setPwSubmitting] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [commandQuery, setCommandQuery] = React.useState("");
  const todayStr = useLocalTodayIso();

  React.useEffect(() => {
    if (isAuthRoute) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAuthRoute]);

  React.useEffect(() => {
    if (!isAuthRoute && authStatus === "unauthenticated" && !serverError) {
      const nextParam =
        pathname && pathname !== "/"
          ? `?next=${encodeURIComponent(pathname)}`
          : "";
      router.replace(`/login${nextParam}`);
    }
  }, [authStatus, isAuthRoute, pathname, router, serverError]);

  const permittedGroups = React.useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) => !item.hidden && hasPermission(item.permission)
        ),
      })).filter((group) => group.items.length > 0),
    [hasPermission]
  );

  const permittedMenu = React.useMemo(
    () => permittedGroups.flatMap((group) => group.items),
    [permittedGroups]
  );

  const alerts = React.useMemo(() => {
    if (authStatus !== "authenticated") return [];
    const items: { id: string; title: string; detail: string; href: string }[] = [];

    if (state.settings.lowStockAlertsEnabled) {
      for (const prod of state.products) {
        if (!prod.active) continue;
        const stock = getProductStock(prod.id);
        const casesAvail = Math.floor(
          stock.availableBottles / Math.max(1, prod.bottlesPerCase)
        );
        if (casesAvail <= prod.lowStockThresholdCases) {
          items.push({
            id: `low-${prod.id}`,
            title: `Low Stock: ${prod.name}`,
            detail: `${casesAvail} cases available (min ${prod.lowStockThresholdCases})`,
            href: "/inventory",
          });
        }
      }

      for (const batch of state.batches) {
        if (!todayStr || batch.onHandBottles <= 0) continue;
        const days = daysUntil(batch.expiryDate, todayStr);
        if (days <= 30) {
          const prod = state.products.find((p) => p.id === batch.productId);
          items.push({
            id: `exp-${batch.id}`,
            title: `Expiring Batch: ${prod?.name ?? batch.productId}`,
            detail: `Batch ${batch.batchNumber} expires in ${days} day(s)`,
            href: "/inventory",
          });
        }
      }
    }

    for (const inv of state.invoices) {
      if (inv.status === "Overdue") {
        const cust = state.customers.find((c) => c.id === inv.customerId);
        items.push({
          id: `inv-${inv.id}`,
          title: `Overdue Invoice ${inv.invoiceNumber}`,
          detail: `${cust?.name ?? "Customer"} owes ${formatCurrency(inv.totalAmount - inv.paidAmount)}`,
          href: "/invoices",
        });
      }
    }

    return items;
  }, [
    authStatus,
    state.settings.lowStockAlertsEnabled,
    state.products,
    state.batches,
    state.invoices,
    state.customers,
    getProductStock,
    todayStr,
  ]);

  const filteredGroups = React.useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    if (!q) return permittedGroups;
    return permittedGroups
      .map((group) => {
        if (group.label.toLowerCase().includes(q)) return group;
        return {
          ...group,
          items: group.items.filter((m) => m.label.toLowerCase().includes(q)),
        };
      })
      .filter((group) => group.items.length > 0);
  }, [menuQuery, permittedGroups]);

  const navBadges = React.useMemo(() => {
    if (authStatus !== "authenticated") return {} as Record<string, number>;
    const openOrders = state.orders.filter(
      (o) =>
        o.status === "Pending Approval" ||
        o.status === "Confirmed" ||
        o.status === "Picking & Packing"
    ).length;
    const pendingReturns = state.returns.filter(
      (r) => r.resolution === "Pending Review"
    ).length;
    const activeDeliveries = state.deliveries.filter(
      (d) =>
        d.status === "Pending Dispatch" ||
        d.status === "Loading" ||
        d.status === "In Transit"
    ).length;

    return {
      "/orders": openOrders,
      "/returns": pendingReturns,
      "/deliveries": activeDeliveries,
      "/vehicles": state.vehicles.length,
    } as Record<string, number>;
  }, [
    authStatus,
    state.orders,
    state.returns,
    state.deliveries,
    state.vehicles.length,
  ]);

  const toggleGroup = React.useCallback((groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  }, []);

  const quickSearchResults = React.useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    const pages = permittedMenu
      .filter((m) => !q || m.label.toLowerCase().includes(q))
      .map((m) => ({
        id: `nav-${m.href}`,
        group: "Module",
        label: m.label,
        sub: m.href,
        href: m.href,
      }));

    if (!q) return pages.slice(0, 8);

    const prods = hasPermission("products:read")
      ? state.products
          .filter(
            (p) =>
              p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
          )
          .slice(0, 4)
          .map((p) => ({
            id: p.id,
            group: "Product",
            label: p.name,
            sub: `${p.sku} · ${formatCurrency(p.wholesalePricePerCase)}/case`,
            href: "/products",
          }))
      : [];

    const custs = hasPermission("customers:read")
      ? state.customers
          .filter((c) => c.name.toLowerCase().includes(q))
          .slice(0, 4)
          .map((c) => ({
            id: c.id,
            group: "Customer",
            label: c.name,
            sub: `${c.category} · ${c.paymentTerms}`,
            href: "/customers",
          }))
      : [];

    return [...pages, ...prods, ...custs].slice(0, 10);
  }, [commandQuery, permittedMenu, hasPermission, state.products, state.customers]);

  if (isAuthRoute) {
    return <>{children}</>;
  }

  const authPending =
    authStatus === "loading" ||
    (authStatus === "unauthenticated" && !serverError);
  const authOffline = authStatus !== "authenticated" && Boolean(serverError);
  const requiredPerm = getRequiredPermission(pathname);
  const routeForbidden = requiredPerm ? !hasPermission(requiredPerm) : false;
  const hideChildContent =
    authPending ||
    authOffline ||
    loading ||
    Boolean(activeUser.mustChangePassword) ||
    routeForbidden;

  const initials = activeUser.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    setPwSubmitting(true);
    const res = await changePassword(currentPassword, newPassword);
    setPwSubmitting(false);
    setPwFeedback(res);
    if (res.ok) {
      setCurrentPassword("");
      setNewPassword("");
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[var(--border)]">
      {/* Brand Lockup */}
      <div className="flex h-15 items-center justify-between px-4 border-b border-slate-100">
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white font-bold shadow-xs">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M10 2h4v3l2.5 3.2A2 2 0 0 1 17 9.4V20a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9.4a2 2 0 0 1 .5-1.2L10 5V2Z" />
              <path d="M7 13h10" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-slate-900 leading-tight">
                DrinkFlow
              </div>
              <span className="inline-block rounded bg-emerald-50 px-1.5 py-0.2 text-[10px] font-semibold tracking-wider text-emerald-700">
                ERP
              </span>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-md p-1 text-slate-400 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Menu Search */}
      {!collapsed && (
        <div className="px-3 pt-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={menuQuery}
              onChange={(e) => setMenuQuery(e.target.value)}
              placeholder="Search menu..."
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-11 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[var(--primary)] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="absolute right-1.5 top-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-mono text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Open Quick Search (Ctrl+K)"
            >
              ⌘K
            </button>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-3">
        {filteredGroups.length === 0 ? (
          !collapsed && (
            <p className="px-2.5 py-4 text-center text-xs text-slate-400">
              No matching modules
            </p>
          )
        ) : (
          filteredGroups.map((group, groupIndex) => {
            const hasSearchQuery = menuQuery.trim().length > 0;
            const isGroupExpanded =
              collapsed || hasSearchQuery || !collapsedGroups[group.id];
            const groupHasActive = group.items.some((item) =>
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href)
            );

            return (
              <div
                key={group.id}
                className={cn(
                  groupIndex > 0 && "pt-2.5 border-t border-slate-100"
                )}
              >
                {!collapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={isGroupExpanded}
                    className="group/hdr flex w-full items-center justify-between rounded-md px-2.5 pb-1.5 pt-0.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span>{group.label}</span>
                      {!isGroupExpanded && groupHasActive && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      )}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 shrink-0 text-slate-300 transition-transform group-hover/hdr:text-slate-500",
                        !isGroupExpanded && "-rotate-90"
                      )}
                    />
                  </button>
                )}

                {isGroupExpanded && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        item.href === "/"
                          ? pathname === "/"
                          : pathname.startsWith(item.href);
                      const badgeCount = navBadges[item.href] ?? 0;

                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileOpen(false)}
                          title={collapsed ? item.label : undefined}
                          className={cn(
                            "group relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                            isActive
                              ? "bg-blue-50/80 text-[#163b6b] font-semibold"
                              : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                            collapsed && "justify-center px-2"
                          )}
                        >
                          {isActive && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-emerald-500" />
                          )}
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={cn(
                                "h-4 w-4 shrink-0",
                                isActive
                                  ? "text-[#163b6b]"
                                  : "text-slate-400 group-hover:text-slate-700"
                              )}
                            />
                            {!collapsed && (
                              <span className="truncate">{item.label}</span>
                            )}
                          </span>
                          {!collapsed && badgeCount > 0 && (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                                isActive
                                  ? "bg-blue-100/90 text-[#163b6b]"
                                  : "bg-slate-100 text-slate-600"
                              )}
                            >
                              {badgeCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden lg:block shrink-0 transition-all duration-200 no-print sticky top-0 h-screen",
          collapsed ? "w-[68px]" : "w-[238px]"
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between gap-4 border-b border-[var(--border)] bg-white/95 backdrop-blur-xs px-4 sm:px-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
              <Warehouse className="h-3.5 w-3.5 text-emerald-600" />
              <span className="font-medium text-slate-700 truncate max-w-[240px]">
                {state.settings.warehouseName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden md:inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-400 hover:border-slate-300 hover:text-slate-600 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Quick jump to module, SKU, customer...</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] text-slate-500">
                Ctrl+K
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Alerts Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((o) => !o)}
                aria-label="System notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {alerts.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                    {alerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setAlertsOpen(false)}
                  />
                  <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                      <span className="text-xs font-semibold text-slate-900">
                        Operational Alerts ({alerts.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setAlertsOpen(false)}
                        className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {alerts.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">
                          No operational alerts right now.
                        </p>
                      ) : (
                        alerts.map((al) => (
                          <Link
                            key={al.id}
                            href={al.href}
                            onClick={() => setAlertsOpen(false)}
                            className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-slate-50"
                          >
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-800 truncate">
                                {al.title}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {al.detail}
                              </p>
                            </div>
                          </Link>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Authenticated Account Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((o) => !o)}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#163b6b] text-[11px] font-bold text-white">
                  {initials || "DF"}
                </div>
                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-[13px] font-semibold text-slate-900">
                    {activeUser.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500">
                    {activeUser.role}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {accountOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setAccountOpen(false)}
                  />
                  <div className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {activeUser.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {activeUser.email}
                      </p>
                      <span className="mt-1 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        {activeUser.role}
                      </span>
                    </div>
                    <div className="pt-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          setPwFeedback(null);
                          setPasswordModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                        Change Password
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          void logout();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5 text-slate-400" />
                        Sign Out
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          void logoutAll();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        Sign Out All Devices
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-5 sm:p-7 lg:p-8 max-w-[1440px] w-full mx-auto">
          {serverError && !authOffline && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 no-print">
              <span>
                <strong>Backend API disconnected:</strong> {serverError}. Ensure{" "}
                <code className="font-mono">server/</code> is running on port
                5000 and MySQL is active.
              </span>
              <button
                type="button"
                onClick={() => void refreshState()}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          )}

          {authOffline ? (
            <div className="mx-auto max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-sm space-y-4 text-center mt-10">
              <p className="text-sm font-semibold text-rose-800">
                Unable to verify session with API server
              </p>
              <p className="text-xs text-slate-600">
                {serverError}. Ensure <code className="font-mono">server/</code>{" "}
                is running on port 5000 and MySQL is active.
              </p>
              <div className="flex items-center justify-center gap-2">
                <Button onClick={() => void refreshState()}>
                  Retry Connection
                </Button>
                <Button variant="outline" onClick={() => router.replace("/login")}>
                  Go to Sign In
                </Button>
              </div>
            </div>
          ) : authPending ? (
            <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#163b6b]" />
              <p className="text-sm font-medium text-slate-700">
                {authStatus === "unauthenticated"
                  ? "Redirecting to sign in..."
                  : "Verifying DrinkFlow ERP session..."}
              </p>
            </div>
          ) : loading ? (
            <div className="flex min-h-[50vh] items-center justify-center text-xs text-slate-500">
              Loading live DrinkFlow ERP data from MySQL...
            </div>
          ) : activeUser.mustChangePassword ? (
            <div className="mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-sm space-y-4 mt-10">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Password Update Required
                  </h2>
                  <p className="text-xs text-slate-500">
                    Replace your temporary password before accessing ERP modules.
                  </p>
                </div>
              </div>
              <form onSubmit={handlePasswordChange} className="space-y-3">
                {pwFeedback && (
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs",
                      pwFeedback.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    )}
                  >
                    {pwFeedback.message}
                  </div>
                )}
                <div>
                  <Label>Temporary / Current Password</Label>
                  <Input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div>
                  <Label>New Strong Password</Label>
                  <Input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Min 8 chars with uppercase, lowercase, number, and symbol.
                  </p>
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={pwSubmitting}
                >
                  {pwSubmitting ? "Updating..." : "Set Permanent Password"}
                </Button>
              </form>
            </div>
          ) : routeForbidden ? (
            <div className="mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-xs space-y-3 mt-10">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Access Restricted
              </h2>
              <p className="text-xs text-slate-600">
                Your role (<strong>{activeUser.role}</strong>) does not have
                permission to access this module. Contact your Administrator if
                you need elevated access.
              </p>
              <Button onClick={() => router.replace("/")}>
                Back to Dashboard
              </Button>
            </div>
          ) : null}

          <div
            className={hideChildContent ? "hidden" : undefined}
            aria-hidden={hideChildContent || undefined}
          >
            {children}
          </div>
        </main>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Change Account Password"
        description="Use at least 8 characters with uppercase, lowercase, number, and symbol."
        size="md"
      >
        <form onSubmit={handlePasswordChange} className="space-y-4">
          {pwFeedback && (
            <div
              className={cn(
                "rounded-lg border px-3 py-2 text-xs",
                pwFeedback.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              )}
            >
              {pwFeedback.message}
            </div>
          )}
          <div>
            <Label>Current Password</Label>
            <Input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div>
            <Label>New Password</Label>
            <Input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPasswordModalOpen(false)}
            >
              Close
            </Button>
            <Button type="submit" disabled={pwSubmitting}>
              {pwSubmitting ? "Updating..." : "Update Password"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Command Search Modal */}
      <Modal
        open={commandOpen}
        onClose={() => {
          setCommandOpen(false);
          setCommandQuery("");
        }}
        title="Quick Navigation & Lookup"
        description="Jump directly to any DrinkFlow ERP module, beverage SKU, or customer."
        size="md"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              autoFocus
              type="text"
              value={commandQuery}
              onChange={(e) => setCommandQuery(e.target.value)}
              placeholder="Type a module, SKU, or customer name..."
              className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-[var(--primary)] focus:outline-none"
            />
          </div>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {quickSearchResults.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => {
                  setCommandOpen(false);
                  setCommandQuery("");
                  router.push(res.href);
                }}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    {res.label}
                  </p>
                  <p className="text-[11px] text-slate-500">{res.sub}</p>
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  {res.group}
                </span>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
