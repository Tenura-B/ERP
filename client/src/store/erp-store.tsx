"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  apiClient,
  ApiError,
  setUnauthorizedHandler,
} from "@/lib/api-client";
import type {
  Customer,
  CustomerPayment,
  Driver,
  ErpRoleDefinition,
  ErpState,
  ExpenseRecord,
  OrderLineItem,
  PackagingUnit,
  PaymentMethod,
  Product,
  ReturnRecord,
  SalesOrder,
  SystemSettings,
  SystemUser,
  UserInvite,
  UserRole,
  Vehicle,
} from "@/types/erp";

const emptySettings: SystemSettings = {
  companyName: "DrinkFlow Distributors",
  currency: "LKR",
  warehouseName: "Central Distribution Warehouse",
  warehouseAddress: "",
  taxId: "",
  taxRatePct: 0,
  defaultCreditTermDays: 15,
  fefoEnabled: true,
  blockOverCreditLimit: true,
  lowStockAlertsEnabled: true,
  openingCashBalance: 0,
  openingBankBalance: 0,
};

const emptyErpState: ErpState = {
  products: [],
  batches: [],
  movements: [],
  suppliers: [],
  purchaseOrders: [],
  grns: [],
  supplierInvoices: [],
  customers: [],
  orders: [],
  invoices: [],
  creditNotes: [],
  customerPayments: [],
  supplierPayments: [],
  vehicles: [],
  drivers: [],
  deliveries: [],
  returns: [],
  expenses: [],
  routeTrips: [],
  routePlans: [],
  cheques: [],
  users: [],
  roles: [],
  invites: [],
  activityLogs: [],
  settings: emptySettings,
  activeUserId: "",
};

const guestUser: SystemUser = {
  id: "",
  name: "Guest",
  email: "",
  role: "",
  status: "Inactive",
  lastLogin: "",
  permissions: [],
};

export interface ProductStockSummary {
  onHandBottles: number;
  reservedBottles: number;
  availableBottles: number;
  quarantinedBottles: number;
  damagedBottles: number;
  stockValue: number;
  earliestExpiry: string | null;
}

export interface ActionResult<T = unknown> {
  ok: boolean;
  message: string;
  data?: T;
}

export type SaveProductInput = Omit<Product, "id" | "sku" | "barcode"> & {
  id?: string;
  sku?: string;
  openingCases?: number;
  openingExpiryDate?: string;
  openingBatchNumber?: string;
};

export interface PosCheckoutInput {
  walkInName?: string;
  customerId?: string;
  routeId?: string;
  paymentMethod: "Cash" | "Card" | "Bank Transfer" | "Online Payment" | "Credit";
  amountTendered?: number;
  cartDiscountType?: "percent" | "amount";
  cartDiscountValue?: number;
  reference?: string;
  notes?: string;
  items: {
    productId: string;
    unit: PackagingUnit;
    quantity: number;
    freeBottles?: number;
    discountPct?: number;
  }[];
}

export type PosHoldOrderInput = Omit<PosCheckoutInput, "amountTendered">;

export interface PosActionResult extends ActionResult {
  orderId?: string;
  orderNumber?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  receiptNumber?: string;
  paymentId?: string;
  totalAmount?: number;
  paidAmount?: number;
  amountDue?: number;
  changeDue?: number;
  payment?: CustomerPayment;
}

export type AuthStatus = "loading" | "unauthenticated" | "authenticated";

export interface OrderUpsertInput {
  orderType: "Quotation" | "Sales Order";
  initialStatus?: "Draft" | "Quotation" | "Pending Confirmation" | "Confirmed";
  customerId: string;
  orderDate?: string;
  deliveryDate: string;
  paymentType: "Cash" | "Credit";
  warehouseName?: string;
  salesRepId?: string;
  salesRepName?: string;
  orderDiscountType?: "percent" | "amount" | null;
  orderDiscountValue?: number;
  deliveryCharge?: number;
  advancePaymentAmount?: number;
  items: OrderLineItem[];
  notes?: string;
  internalNotes?: string;
  billingAddressSnapshot?: string;
  deliveryAddressSnapshot?: string;
  idempotencyKey?: string;
}

interface ErpContextValue {
  state: ErpState;
  activeUser: SystemUser;
  currentUser: SystemUser | null;
  authStatus: AuthStatus;
  hydrated: boolean;
  loading: boolean;
  serverError: string | null;
  hasPermission: (permission: string) => boolean;
  refreshState: () => Promise<void>;
  getProductStock: (productId: string) => ProductStockSummary;
  login: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  signup: (input: {
    name: string;
    email: string;
    password: string;
    inviteCode?: string;
  }) => Promise<{
    ok: boolean;
    authenticated: boolean;
    pendingApproval: boolean;
    message?: string;
    error?: string;
  }>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<ActionResult>;
  saveProduct: (
    product: SaveProductInput
  ) => Promise<ActionResult<Product>>;
  archiveProduct: (productId: string, active: boolean) => Promise<ActionResult>;
  deleteProduct: (productId: string) => Promise<ActionResult>;
  adjustStock: (input: {
    productId: string;
    batchId?: string;
    type:
      | "ADJUSTMENT"
      | "DAMAGED_WRITEOFF"
      | "EXPIRED_WRITEOFF"
      | "MANUAL_DEDUCTION"
      | "PURCHASE_RECEIPT";
    deltaBottles: number;
    batchNumber?: string;
    expiryDate?: string;
    note: string;
  }) => Promise<ActionResult>;
  addCustomer: (
    customer: Omit<Customer, "id" | "outstandingBalance" | "creditBalance">
  ) => Promise<ActionResult>;
  updateCustomer: (
    customerId: string,
    customer: Omit<Customer, "id" | "outstandingBalance" | "creditBalance">
  ) => Promise<ActionResult>;
  createOrder: (input: OrderUpsertInput) => Promise<ActionResult>;
  updateOrder: (
    orderId: string,
    input: OrderUpsertInput
  ) => Promise<ActionResult>;
  advanceOrderStatus: (
    orderId: string,
    nextStatus: SalesOrder["status"],
    reason?: string
  ) => Promise<ActionResult>;
  convertOrderToInvoice: (
    orderId: string,
    idempotencyKey?: string
  ) => Promise<ActionResult>;
  collectOrderPayment: (
    orderId: string,
    input: {
      method: PaymentMethod;
      amount: number;
      amountTendered?: number;
      reference?: string;
      markStatus?: "Delivered" | "Completed";
      reason?: string;
      idempotencyKey?: string;
    }
  ) => Promise<ActionResult>;
  createCreditNote: (input: {
    invoiceId: string;
    reason: string;
    amount: number;
  }) => Promise<ActionResult>;
  voidInvoice: (invoiceId: string) => Promise<ActionResult>;
  recordCustomerPayment: (input: {
    customerId: string;
    method: PaymentMethod;
    type?: "Payment" | "Refund";
    amount: number;
    allocations: { invoiceId: string; amount: number }[];
    autoAllocate?: boolean;
    reference?: string;
    idempotencyKey?: string;
  }) => Promise<ActionResult>;
  reverseCustomerPayment: (
    paymentId: string,
    reason?: string
  ) => Promise<ActionResult>;
  createTrip: (input: {
    tripDate: string;
    routeName?: string;
    vehicleId: string;
    driverId: string;
    repIds?: string[];
    openingCash?: number;
    startMileage?: number;
    notes?: string;
    items?: { productId: string; unit: string; quantity: number }[];
  }) => Promise<ActionResult>;
  createRep: (name: string, email?: string) => Promise<ActionResult>;
  loadLorryBills: (
    routeId: string,
    orderIds?: string[],
    items?: { productId: string; bottles: number }[]
  ) => Promise<ActionResult>;
  loadTrip: (
    tripId: string,
    items: { productId: string; unit: string; quantity: number }[]
  ) => Promise<ActionResult>;
  /** Admin: cancel the lorry's latest load; the stock goes back to the warehouse. */
  cancelLoad: (tripId: string, loadId: string) => Promise<ActionResult>;
  tripAction: (
    tripId: string,
    action: "depart" | "return" | "cancel",
    body?: { endMileage?: number }
  ) => Promise<ActionResult>;
  vanSale: (
    tripId: string,
    input: {
      customerId: string;
      paymentMethod: "Cash" | "Bank Transfer" | "Credit";
      amountTendered?: number;
      cartDiscountType?: "percent" | "amount";
      cartDiscountValue?: number;
      notes?: string;
      items: {
        productId: string;
        unit: string;
        quantity: number;
        freeBottles?: number;
        discountPct?: number;
      }[];
    }
  ) => Promise<ActionResult>;
  /** Lorry return by value: no products, only what the returned goods are worth. */
  vanReturn: (
    tripId: string,
    input: { amount: number; settlement: "Cash Refund" | "Credit Account"; type: "Expired" | "Damaged" | "Other"; customerId?: string; note?: string }
  ) => Promise<ActionResult>;
  /** Only while the lorry's day is open. */
  cancelTripEntry: (tripId: string, kind: "return" | "expense", entryId: string) => Promise<ActionResult>;
  addTripExpense: (
    tripId: string,
    input: {
      category: string;
      amount: number;
      description: string;
      paidTo: string;
      paymentMethod: string;
    }
  ) => Promise<ActionResult>;
  settleTrip: (
    tripId: string,
    input: {
      cashHandedIn?: number;
      endMileage?: number;
      carryOver?: boolean;
      items?: {
        vanStockItemId: string;
        countedGoodBottles: number;
        damagedOnVanBottles: number;
      }[];
      products?: {
        productId: string;
        returnedBottles: number;
        damagedBottles: number;
      }[];
      collections?: {
        customerId: string;
        method: "Cash" | "Cheque";
        amount: number;
        chequeNumber?: string;
        bankName?: string;
        branch?: string;
        chequeDate?: string;
      }[];
      outletSales?: {
        customerId: string;
        method: "Credit" | "Cheque";
        amount: number;
        chequeNumber?: string;
        bankName?: string;
        branch?: string;
        chequeDate?: string;
      }[];
      discounts?: { customerId?: string; outletName?: string; amount: number; note?: string }[];
      denominations?: Record<string, number>;
      varianceReason?: "Counting error" | "Change given" | "Driver shortage" | "Unrecorded expense" | "Other";
      varianceNote?: string;
      shortageChargedTo?: "Driver" | "Company";
      notes?: string;
    }
  ) => Promise<ActionResult>;
  saveRoutePlan: (
    id: string | null,
    route: {
      name: string;
      fromPlace?: string;
      toPlace?: string;
      color: string;
      dayOfWeek: string;
      vehicleId: string | null;
      repName: string;
      notes?: string | null;
    }
  ) => Promise<ActionResult>;
  deleteRoutePlan: (id: string) => Promise<ActionResult>;
  recordCheque: (input: {
    customerId: string;
    chequeNumber: string;
    bankName: string;
    branch?: string;
    chequeDate: string;
    amount: number;
    allocations?: { invoiceId: string; amount: number }[];
    tripId?: string;
    notes?: string;
  }) => Promise<ActionResult>;
  chequeAction: (
    id: string,
    action: "deposit" | "clear" | "return",
    body?: { date?: string; reason?: string }
  ) => Promise<ActionResult>;
  setRouteOutlets: (id: string, customerIds: string[]) => Promise<ActionResult>;
  setOutletLocation: (
    customerId: string,
    latitude: number | null,
    longitude: number | null
  ) => Promise<ActionResult>;
  addVehicle: (vehicle: Omit<Vehicle, "id">) => Promise<ActionResult>;
  updateVehicle: (
    vehicleId: string,
    vehicle: Omit<Vehicle, "id">
  ) => Promise<ActionResult>;
  addDriver: (
    driver: Omit<Driver, "id" | "vehicleId">
  ) => Promise<ActionResult>;
  updateDriver: (
    driverId: string,
    driver: Omit<Driver, "id" | "vehicleId">
  ) => Promise<ActionResult>;
  createReturn: (
    input: Omit<ReturnRecord, "id" | "returnNumber" | "resolution">
  ) => Promise<ActionResult>;
  resolveReturn: (
    returnId: string,
    resolution:
      | "Restocked"
      | "Quarantined"
      | "Written Off"
      | "Returned to Supplier"
  ) => Promise<ActionResult>;
  addExpense: (expense: Omit<ExpenseRecord, "id">) => Promise<ActionResult>;
  deleteExpense: (expenseId: string) => Promise<ActionResult>;
  posCheckout: (input: PosCheckoutInput) => Promise<PosActionResult>;
  posHoldOrder: (input: PosHoldOrderInput) => Promise<PosActionResult>;
  posResumeHoldOrder: (orderId: string) => Promise<PosActionResult>;
  posRemoveHoldOrder: (orderId: string) => Promise<PosActionResult>;
  posDispatchOrder: (
    orderId: string,
    input: {
      paymentMethod?: "Cash" | "Card" | "Bank Transfer" | "Online Payment";
      amountTendered?: number;
      reference?: string;
    }
  ) => Promise<PosActionResult>;
  posSettleCredit: (input: {
    customerId: string;
    method: PaymentMethod;
    amount: number;
    amountTendered?: number;
    allocations?: { invoiceId: string; amount: number }[];
    autoAllocate?: boolean;
    reference?: string;
    idempotencyKey?: string;
  }) => Promise<PosActionResult>;
  addUser: (
    user: Omit<SystemUser, "id" | "lastLogin" | "permissions"> & {
      password?: string;
    }
  ) => Promise<ActionResult>;
  updateUserRole: (
    userId: string,
    role: SystemUser["role"],
    status: SystemUser["status"]
  ) => Promise<ActionResult>;
  approveUser: (userId: string, role?: UserRole) => Promise<ActionResult>;
  revokeUserSessions: (userId: string) => Promise<ActionResult>;
  createInvite: (input: {
    email: string;
    role: UserRole;
  }) => Promise<ActionResult & { invite?: UserInvite }>;
  createRole: (input: {
    name: string;
    description?: string;
    permissions: string[];
  }) => Promise<ActionResult & { role?: ErpRoleDefinition }>;
  updateRole: (
    roleId: string,
    input: { name: string; description?: string; permissions: string[] }
  ) => Promise<ActionResult & { role?: ErpRoleDefinition }>;
  deleteRole: (roleId: string) => Promise<ActionResult>;
  updateSettings: (settings: SystemSettings) => Promise<ActionResult>;
}

const ErpContext = React.createContext<ErpContextValue | null>(null);

function isPublicAuthPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/signup";
}

export function ErpProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [state, setState] = React.useState<ErpState>(emptyErpState);
  const [currentUser, setCurrentUser] = React.useState<SystemUser | null>(null);
  const [authStatus, setAuthStatus] = React.useState<AuthStatus>("loading");
  const [loading, setLoading] = React.useState<boolean>(true);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const loadAuthenticatedWorkspace = React.useCallback(async () => {
    const me = await apiClient.get<SystemUser>("/auth/me");
    setCurrentUser(me);
    setAuthStatus("authenticated");
    if (me.mustChangePassword) {
      setServerError(null);
      return;
    }
    const data = await apiClient.get<ErpState>("/bootstrap");
    setState({
      ...emptyErpState,
      ...data,
      roles: data.roles ?? [],
      invites: data.invites ?? [],
    });
    setServerError(null);
  }, []);

  const refreshState = React.useCallback(async () => {
    try {
      await loadAuthenticatedWorkspace();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthStatus("unauthenticated");
        setCurrentUser(null);
        setState(emptyErpState);
        setServerError(null);
        if (!isPublicAuthPath(pathname)) {
          const nextParam =
            pathname && pathname !== "/"
              ? `?next=${encodeURIComponent(pathname)}`
              : "";
          router.replace(`/login${nextParam}`);
        }
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to connect to NestJS backend API.";
        setServerError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [loadAuthenticatedWorkspace, pathname, router]);

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthStatus("unauthenticated");
      setCurrentUser(null);
      setState(emptyErpState);
      if (!isPublicAuthPath(pathname)) {
        const nextParam =
          pathname && pathname !== "/"
            ? `?next=${encodeURIComponent(pathname)}`
            : "";
        router.replace(`/login${nextParam}`);
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [pathname, router]);

  React.useEffect(() => {
    let active = true;
    apiClient
      .get<SystemUser>("/auth/me")
      .then(async (me) => {
        if (!active) return;
        setCurrentUser(me);
        setAuthStatus("authenticated");
        if (me.mustChangePassword) {
          setServerError(null);
          return;
        }
        const data = await apiClient.get<ErpState>("/bootstrap");
        if (!active) return;
        setState({
          ...emptyErpState,
          ...data,
          roles: data.roles ?? [],
          invites: data.invites ?? [],
        });
        setServerError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setAuthStatus("unauthenticated");
          setCurrentUser(null);
          setState(emptyErpState);
          setServerError(null);
          if (!isPublicAuthPath(pathname)) {
            const nextParam =
              pathname && pathname !== "/"
                ? `?next=${encodeURIComponent(pathname)}`
                : "";
            router.replace(`/login${nextParam}`);
          }
        } else {
          const msg =
            err instanceof Error
              ? err.message
              : "Unable to connect to NestJS backend API.";
          setServerError(msg);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pathname, router]);

  const activeUser = currentUser ?? guestUser;

  const hasPermission = React.useCallback(
    (permission: string): boolean => {
      if (!currentUser) return false;
      if (currentUser.permissions.includes("*")) return true;
      return currentUser.permissions.includes(permission);
    },
    [currentUser]
  );

  const login: ErpContextValue["login"] = async (email, password) => {
    try {
      const res = await apiClient.post<{ authenticated: boolean; user: SystemUser }>(
        "/auth/login",
        { email, password }
      );
      setCurrentUser(res.user);
      setAuthStatus("authenticated");
      await refreshState();
      return { ok: true };
    } catch (err) {
      const error =
        err instanceof Error ? err.message : "Invalid email or password.";
      return { ok: false, error };
    }
  };

  const signup: ErpContextValue["signup"] = async (input) => {
    try {
      const res = await apiClient.post<{
        authenticated: boolean;
        pendingApproval: boolean;
        user?: SystemUser;
        message?: string;
      }>("/auth/signup", input);

      if (res.authenticated && res.user) {
        setCurrentUser(res.user);
        setAuthStatus("authenticated");
        await refreshState();
      }

      return {
        ok: true,
        authenticated: res.authenticated,
        pendingApproval: res.pendingApproval,
        message: res.message,
      };
    } catch (err) {
      const error =
        err instanceof Error ? err.message : "Unable to create account.";
      return {
        ok: false,
        authenticated: false,
        pendingApproval: false,
        error,
      };
    }
  };

  const logout = React.useCallback(async () => {
    try {
      await apiClient.post("/auth/logout");
    } finally {
      setCurrentUser(null);
      setAuthStatus("unauthenticated");
      setState(emptyErpState);
      router.replace("/login");
    }
  }, [router]);

  const logoutAll = React.useCallback(async () => {
    try {
      await apiClient.post("/auth/logout-all");
    } finally {
      setCurrentUser(null);
      setAuthStatus("unauthenticated");
      setState(emptyErpState);
      router.replace("/login");
    }
  }, [router]);

  const changePassword: ErpContextValue["changePassword"] = async (
    currentPassword,
    newPassword
  ) => {
    try {
      const res = await apiClient.post<{ ok: boolean; message: string }>(
        "/auth/change-password",
        { currentPassword, newPassword }
      );
      await refreshState();
      return { ok: true, message: res.message ?? "Password updated." };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update password";
      return { ok: false, message };
    }
  };

  const runMutation = React.useCallback(
    async (
      method: "post" | "put" | "patch" | "delete",
      path: string,
      body?: unknown,
      fallbackOkMessage = "Saved successfully"
    ): Promise<ActionResult> => {
      try {
        const res =
          method === "delete"
            ? await apiClient.delete<{ ok?: boolean; message?: string }>(path)
            : await apiClient[method]<{ ok?: boolean; message?: string }>(
                path,
                body
              );
        await refreshState();
        return {
          ok: true,
          message: res?.message ?? fallbackOkMessage,
          data: res,
        };
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Request failed";
        return { ok: false, message: msg };
      }
    },
    [refreshState]
  );

  const getProductStock = React.useCallback(
    (productId: string): ProductStockSummary => {
      const matching = state.batches.filter((b) => b.productId === productId);
      let onHandBottles = 0;
      let reservedBottles = 0;
      let sellableBottles = 0;
      let quarantinedBottles = 0;
      let damagedBottles = 0;
      let stockValue = 0;
      let earliestExpiry: string | null = null;

      for (const batch of matching) {
        onHandBottles += batch.onHandBottles;
        reservedBottles += batch.reservedBottles;
        damagedBottles += batch.damagedBottles;
        stockValue += batch.onHandBottles * batch.unitCostPerBottle;
        if (batch.quarantined) {
          quarantinedBottles += batch.onHandBottles;
        } else {
          sellableBottles += Math.max(
            0,
            batch.onHandBottles - batch.reservedBottles
          );
          if (
            batch.onHandBottles > 0 &&
            (!earliestExpiry || batch.expiryDate < earliestExpiry)
          ) {
            earliestExpiry = batch.expiryDate;
          }
        }
      }

      return {
        onHandBottles,
        reservedBottles,
        availableBottles: sellableBottles,
        quarantinedBottles,
        damagedBottles,
        stockValue,
        earliestExpiry,
      };
    },
    [state.batches]
  );

  const saveProduct: ErpContextValue["saveProduct"] = async (product) => {
    const { id, ...payload } = product;
    try {
      const saved = id
        ? await apiClient.put<Product>(`/products/${id}`, payload)
        : await apiClient.post<Product>("/products", payload);
      await refreshState();
      return {
        ok: true,
        message: id
          ? `Updated ${saved.sku} (${saved.name}).`
          : `Created ${saved.sku} (${saved.name}).`,
        data: saved,
      };
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Request failed";
      return { ok: false, message: msg };
    }
  };

  const archiveProduct: ErpContextValue["archiveProduct"] = (
    productId,
    active
  ) =>
    runMutation(
      "patch",
      `/products/${productId}/archive`,
      { active },
      active ? "Product activated" : "Product archived"
    );

  const deleteProduct: ErpContextValue["deleteProduct"] = (productId) =>
    runMutation("delete", `/products/${productId}`, undefined, "Product deleted");

  const adjustStock: ErpContextValue["adjustStock"] = (input) =>
    runMutation("post", "/inventory/adjust", input, "Stock movement posted");

  const addCustomer: ErpContextValue["addCustomer"] = (customer) =>
    runMutation("post", "/customers", customer, "Customer registered");

  const updateCustomer: ErpContextValue["updateCustomer"] = (
    customerId,
    customer
  ) =>
    runMutation("put", `/customers/${customerId}`, customer, "Customer updated");

  const createOrder: ErpContextValue["createOrder"] = (input) =>
    runMutation("post", "/orders", input, "Order created");

  const updateOrder: ErpContextValue["updateOrder"] = (orderId, input) =>
    runMutation("put", `/orders/${orderId}`, input, "Order updated");

  const advanceOrderStatus: ErpContextValue["advanceOrderStatus"] = (
    orderId,
    nextStatus,
    reason
  ) =>
    runMutation(
      "patch",
      `/orders/${orderId}/status`,
      { status: nextStatus, reason },
      `Order updated to ${nextStatus}`
    );

  const convertOrderToInvoice: ErpContextValue["convertOrderToInvoice"] = (
    orderId,
    idempotencyKey
  ) =>
    runMutation(
      "post",
      `/orders/${orderId}/invoice`,
      idempotencyKey ? { idempotencyKey } : undefined,
      "Sales invoice generated"
    );

  const collectOrderPayment: ErpContextValue["collectOrderPayment"] = (
    orderId,
    input
  ) =>
    runMutation(
      "post",
      `/orders/${orderId}/collect-payment`,
      input,
      "Payment collected and allocated"
    );

  const createCreditNote: ErpContextValue["createCreditNote"] = (input) =>
    runMutation(
      "post",
      `/invoices/${input.invoiceId}/credit-notes`,
      { reason: input.reason, amount: input.amount },
      "Credit note issued"
    );

  const voidInvoice: ErpContextValue["voidInvoice"] = (invoiceId) =>
    runMutation("patch", `/invoices/${invoiceId}/void`, {}, "Invoice voided");

  const recordCustomerPayment: ErpContextValue["recordCustomerPayment"] = (
    input
  ) =>
    runMutation(
      "post",
      "/payments/customer",
      input,
      input.type === "Refund"
        ? "Customer refund processed"
        : "Payment recorded and allocated"
    );

  const reverseCustomerPayment: ErpContextValue["reverseCustomerPayment"] = (
    paymentId,
    reason
  ) =>
    runMutation(
      "post",
      `/payments/customer/${paymentId}/reverse`,
      reason ? { reason } : {},
      "Payment reversed"
    );

  const createTrip: ErpContextValue["createTrip"] = (input) =>
    runMutation("post", "/route-trips", input, "Trip planned");

  const createRep: ErpContextValue["createRep"] = (name, email) =>
    runMutation("post", "/route-trips/reps", { name, email: email || undefined }, "Rep registered");

  const loadLorryBills: ErpContextValue["loadLorryBills"] = (routeId, orderIds, items) =>
    runMutation("post", "/route-trips/load-from-bills", { routeId, orderIds, items }, "Lorry loaded");

  const loadTrip: ErpContextValue["loadTrip"] = (tripId, items) =>
    runMutation("post", `/route-trips/${tripId}/load`, { items }, "Stock issued");

  const cancelLoad: ErpContextValue["cancelLoad"] = (tripId, loadId) =>
    runMutation("post", `/route-trips/${tripId}/loads/${loadId}/cancel`, {}, "Load cancelled");

  const tripAction: ErpContextValue["tripAction"] = (tripId, action, body) =>
    runMutation("post", `/route-trips/${tripId}/${action}`, body ?? {}, "Trip updated");

  const vanSale: ErpContextValue["vanSale"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/sales`, input, "Sale completed");

  const vanReturn: ErpContextValue["vanReturn"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/return-values`, input, "Return recorded");

  const cancelTripEntry: ErpContextValue["cancelTripEntry"] = (tripId, kind, entryId) =>
    runMutation("delete", `/route-trips/${tripId}/${kind === "return" ? "return-values" : "expenses"}/${entryId}`, undefined, "Cancelled");

  const addTripExpense: ErpContextValue["addTripExpense"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/expenses`, input, "Expense recorded");

  const settleTrip: ErpContextValue["settleTrip"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/settle`, input, "Trip settled");

  const saveRoutePlan: ErpContextValue["saveRoutePlan"] = (id, route) =>
    id
      ? runMutation("patch", `/route-plans/${id}`, route, "Route updated")
      : runMutation("post", "/route-plans", route, "Route created");

  const recordCheque: ErpContextValue["recordCheque"] = (input) =>
    runMutation("post", "/cheques", input, "Cheque recorded");

  const chequeAction: ErpContextValue["chequeAction"] = (id, action, body) =>
    runMutation("post", `/cheques/${id}/${action}`, body ?? {}, "Cheque updated");

  const deleteRoutePlan: ErpContextValue["deleteRoutePlan"] = (id) =>
    runMutation("delete", `/route-plans/${id}`, undefined, "Route deleted");

  const setRouteOutlets: ErpContextValue["setRouteOutlets"] = (id, customerIds) =>
    runMutation("put", `/route-plans/${id}/outlets`, { customerIds }, "Route outlets saved");

  const setOutletLocation: ErpContextValue["setOutletLocation"] = (
    customerId,
    latitude,
    longitude
  ) =>
    runMutation(
      "patch",
      `/route-plans/outlets/${customerId}/location`,
      { latitude, longitude },
      "Location saved"
    );

  const addVehicle: ErpContextValue["addVehicle"] = (vehicle) =>
    runMutation("post", "/vehicles", vehicle, "Vehicle registered");

  const updateVehicle: ErpContextValue["updateVehicle"] = (
    vehicleId,
    vehicle
  ) =>
    runMutation("put", `/vehicles/${vehicleId}`, vehicle, "Vehicle updated");

  const addDriver: ErpContextValue["addDriver"] = (driver) =>
    runMutation("post", "/vehicles/drivers", driver, "Driver registered");

  const updateDriver: ErpContextValue["updateDriver"] = (driverId, driver) =>
    runMutation(
      "put",
      `/vehicles/drivers/${driverId}`,
      driver,
      "Driver updated"
    );

  const createReturn: ErpContextValue["createReturn"] = (input) =>
    runMutation("post", "/returns", input, "Return logged");

  const resolveReturn: ErpContextValue["resolveReturn"] = (
    returnId,
    resolution
  ) =>
    runMutation(
      "patch",
      `/returns/${returnId}/resolve`,
      { resolution },
      `Return resolved as ${resolution}`
    );

  const addExpense: ErpContextValue["addExpense"] = (expense) =>
    runMutation("post", "/expenses", expense, "Expense recorded");

  const deleteExpense: ErpContextValue["deleteExpense"] = (expenseId) =>
    runMutation("delete", `/expenses/${expenseId}`, undefined, "Expense deleted");

  const runPosAction = async (
    request: () => Promise<PosActionResult>,
    fallbackError: string
  ): Promise<PosActionResult> => {
    try {
      const res = await request();
      await refreshState();
      return { ...res, ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : fallbackError;
      return { ok: false, message };
    }
  };

  const posCheckout: ErpContextValue["posCheckout"] = (input) =>
    runPosAction(
      () => apiClient.post<PosActionResult>("/pos/checkout", input),
      "POS checkout failed"
    );

  const posHoldOrder: ErpContextValue["posHoldOrder"] = (input) =>
    runPosAction(
      () => apiClient.post<PosActionResult>("/pos/hold", input),
      "Saving counter order failed"
    );

  const posResumeHoldOrder: ErpContextValue["posResumeHoldOrder"] = (orderId) =>
    runPosAction(
      () => apiClient.post<PosActionResult>(`/pos/hold/${orderId}/resume`, {}),
      "Failed to resume held bill"
    );

  const posRemoveHoldOrder: ErpContextValue["posRemoveHoldOrder"] = (orderId) =>
    runPosAction(
      () => apiClient.delete<PosActionResult>(`/pos/hold/${orderId}`),
      "Failed to remove held bill"
    );

  const posDispatchOrder: ErpContextValue["posDispatchOrder"] = (
    orderId,
    input
  ) =>
    runPosAction(
      () => apiClient.post<PosActionResult>(`/pos/dispatch-order/${orderId}`, input),
      "Counter dispatch failed"
    );

  const posSettleCredit: ErpContextValue["posSettleCredit"] = (input) =>
    runPosAction(
      () => apiClient.post<PosActionResult>("/pos/settle-credit", input),
      "Credit payment settlement failed"
    );

  const addUser: ErpContextValue["addUser"] = (user) =>
    runMutation("post", "/admin/users", user, "User created");

  const updateUserRole: ErpContextValue["updateUserRole"] = (
    userId,
    role,
    status
  ) =>
    runMutation(
      "patch",
      `/admin/users/${userId}`,
      { role, status },
      "User permissions updated"
    );

  const approveUser: ErpContextValue["approveUser"] = (userId, role) =>
    runMutation(
      "post",
      `/admin/users/${userId}/approve`,
      role ? { role } : {},
      "User approved and activated"
    );

  const revokeUserSessions: ErpContextValue["revokeUserSessions"] = (userId) =>
    runMutation(
      "post",
      `/admin/users/${userId}/revoke-sessions`,
      {},
      "Active sessions revoked"
    );

  const createInvite: ErpContextValue["createInvite"] = async (input) => {
    try {
      const invite = await apiClient.post<UserInvite>("/admin/invites", input);
      await refreshState();
      return {
        ok: true,
        invite,
        message: `Invite code ${invite.code} created for ${invite.email}`,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to create invite";
      return { ok: false, message };
    }
  };

  const createRole: ErpContextValue["createRole"] = async (input) => {
    try {
      const role = await apiClient.post<ErpRoleDefinition>("/admin/roles", input);
      await refreshState();
      return {
        ok: true,
        role,
        message: `Role "${role.name}" created`,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to create role";
      return { ok: false, message };
    }
  };

  const updateRole: ErpContextValue["updateRole"] = async (roleId, input) => {
    try {
      const role = await apiClient.patch<ErpRoleDefinition>(
        `/admin/roles/${roleId}`,
        input
      );
      await refreshState();
      return {
        ok: true,
        role,
        message: `Role "${role.name}" updated`,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update role";
      return { ok: false, message };
    }
  };

  const deleteRole: ErpContextValue["deleteRole"] = (roleId) =>
    runMutation("delete", `/admin/roles/${roleId}`, undefined, "Role deleted");

  const updateSettings: ErpContextValue["updateSettings"] = (settings) =>
    runMutation("patch", "/admin/settings", settings, "Settings saved");

  return (
    <ErpContext.Provider
      value={{
        state,
        activeUser,
        currentUser,
        authStatus,
        hydrated: !loading,
        loading,
        serverError,
        hasPermission,
        refreshState,
        getProductStock,
        login,
        signup,
        logout,
        logoutAll,
        changePassword,
        saveProduct,
        archiveProduct,
        deleteProduct,
        adjustStock,
        addCustomer,
        updateCustomer,
        createOrder,
        updateOrder,
        advanceOrderStatus,
        convertOrderToInvoice,
        collectOrderPayment,
        createCreditNote,
        voidInvoice,
        recordCustomerPayment,
        reverseCustomerPayment,
        createTrip,
        createRep,
        loadLorryBills,
        loadTrip,
        cancelLoad,
        tripAction,
        vanSale,
        vanReturn,
        addTripExpense,
        cancelTripEntry,
        settleTrip,
        saveRoutePlan,
        deleteRoutePlan,
        recordCheque,
        chequeAction,
        setRouteOutlets,
        setOutletLocation,
        addVehicle,
        updateVehicle,
        addDriver,
        updateDriver,
        createReturn,
        resolveReturn,
        addExpense,
        deleteExpense,
        posCheckout,
        posHoldOrder,
        posResumeHoldOrder,
        posRemoveHoldOrder,
        posDispatchOrder,
        posSettleCredit,
        addUser,
        updateUserRole,
        approveUser,
        revokeUserSessions,
        createInvite,
        createRole,
        updateRole,
        deleteRole,
        updateSettings,
      }}
    >
      {children}
    </ErpContext.Provider>
  );
}

export function useErp(): ErpContextValue {
  const ctx = React.useContext(ErpContext);
  if (!ctx) throw new Error("useErp must be used inside ErpProvider");
  return ctx;
}
