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
  Supplier,
  SystemSettings,
  SystemUser,
  UserInvite,
  UserRole,
  Vehicle,
  WarehouseZone,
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
  openingZone?: WarehouseZone;
  openingExpiryDate?: string;
  openingBatchNumber?: string;
};

export interface PosCheckoutInput {
  customerId?: string;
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
  warehouseZone?: string;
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
    warehouseZone: WarehouseZone;
    type:
      | "ADJUSTMENT"
      | "DAMAGED_WRITEOFF"
      | "EXPIRED_WRITEOFF"
      | "PURCHASE_RECEIPT";
    deltaBottles: number;
    batchNumber?: string;
    expiryDate?: string;
    note: string;
  }) => Promise<ActionResult>;
  addSupplier: (
    supplier: Omit<Supplier, "id" | "outstandingPayable">
  ) => Promise<ActionResult>;
  updateSupplier: (
    supplierId: string,
    supplier: Omit<Supplier, "id" | "outstandingPayable">
  ) => Promise<ActionResult>;
  createPurchaseOrder: (input: {
    supplierId: string;
    expectedDate: string;
    notes?: string;
    items: { productId: string; casesOrdered: number; costPerCase: number }[];
  }) => Promise<ActionResult>;
  receivePurchaseOrder: (input: {
    poId: string;
    warehouseZone: WarehouseZone;
    paymentStatus?: "Unpaid" | "Paid";
    paymentMethod?: "Cash" | "Bank Transfer" | "Cheque";
    paymentReference?: string;
    items: {
      productId: string;
      casesReceived: number;
      batchNumber: string;
      expiryDate: string;
    }[];
  }) => Promise<ActionResult>;
  cancelPurchaseOrder: (poId: string) => Promise<ActionResult>;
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
  recordSupplierPayment: (input: {
    supplierId: string;
    supplierInvoiceId: string;
    method: PaymentMethod;
    amount: number;
    reference?: string;
  }) => Promise<ActionResult>;
  createDelivery: (input: {
    routeName?: string;
    warehouseName?: string;
    dispatchDate: string;
    expectedDeliveryDate?: string;
    vehicleId: string;
    driverId: string;
    orderIds: string[];
    notes?: string;
  }) => Promise<ActionResult>;
  updateDeliveryStatus: (
    deliveryId: string,
    status: "Pending Dispatch" | "Loading" | "In Transit"
  ) => Promise<ActionResult>;
  updateDeliveryStop: (input: {
    deliveryId: string;
    stopId: string;
    status: "Delivered" | "Partial" | "Failed";
    deliveredCases: number;
    deliveredItems?: { orderItemId: string; deliveredQty: number }[];
    cashCollected: number;
    cashReconciled: boolean;
    podSignedBy?: string;
    failureReason?: string;
  }) => Promise<ActionResult>;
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
  loadTrip: (
    tripId: string,
    items: { productId: string; unit: string; quantity: number }[]
  ) => Promise<ActionResult>;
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
  vanReturn: (
    tripId: string,
    input: {
      customerId: string;
      productId: string;
      unit: string;
      quantity: number;
      condition: "Good" | "Damaged" | "Expired";
      settlement: "Credit Account" | "Cash Refund";
      invoiceNumber?: string;
      reason?: string;
    }
  ) => Promise<ActionResult>;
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
      notes?: string;
    }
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
        if (batch.warehouseZone === "Quarantine Zone") {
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

  const addSupplier: ErpContextValue["addSupplier"] = (supplier) =>
    runMutation("post", "/purchases/suppliers", supplier, "Supplier added");

  const updateSupplier: ErpContextValue["updateSupplier"] = (
    supplierId,
    supplier
  ) =>
    runMutation(
      "patch",
      `/purchases/suppliers/${supplierId}`,
      supplier,
      "Supplier updated"
    );

  const createPurchaseOrder: ErpContextValue["createPurchaseOrder"] = (input) =>
    runMutation("post", "/purchases/orders", input, "Purchase order created");

  const receivePurchaseOrder: ErpContextValue["receivePurchaseOrder"] = (
    input
  ) =>
    runMutation(
      "post",
      `/purchases/orders/${input.poId}/receive`,
      {
        warehouseZone: input.warehouseZone,
        paymentStatus: input.paymentStatus,
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference,
        items: input.items,
      },
      "GRN received into warehouse inventory"
    );

  const cancelPurchaseOrder: ErpContextValue["cancelPurchaseOrder"] = (poId) =>
    runMutation(
      "patch",
      `/purchases/orders/${poId}/cancel`,
      {},
      "Purchase order cancelled"
    );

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

  const recordSupplierPayment: ErpContextValue["recordSupplierPayment"] = (
    input
  ) =>
    runMutation(
      "post",
      "/payments/supplier",
      input,
      "Supplier payment recorded"
    );

  const createDelivery: ErpContextValue["createDelivery"] = (input) =>
    runMutation("post", "/deliveries", input, "Delivery route created");

  const updateDeliveryStatus: ErpContextValue["updateDeliveryStatus"] = (
    deliveryId,
    status
  ) =>
    runMutation(
      "patch",
      `/deliveries/${deliveryId}/status`,
      { status },
      `Delivery marked ${status}`
    );

  const updateDeliveryStop: ErpContextValue["updateDeliveryStop"] = (input) =>
    runMutation(
      "patch",
      `/deliveries/${input.deliveryId}/stops/${input.stopId}`,
      {
        status: input.status,
        deliveredCases: input.deliveredCases,
        deliveredItems: input.deliveredItems,
        cashCollected: input.cashCollected,
        cashReconciled: input.cashReconciled,
        podSignedBy: input.podSignedBy,
        failureReason: input.failureReason,
      },
      "Delivery stop updated"
    );

  const createTrip: ErpContextValue["createTrip"] = (input) =>
    runMutation("post", "/route-trips", input, "Trip planned");

  const createRep: ErpContextValue["createRep"] = (name, email) =>
    runMutation("post", "/route-trips/reps", { name, email: email || undefined }, "Rep registered");

  const loadTrip: ErpContextValue["loadTrip"] = (tripId, items) =>
    runMutation("post", `/route-trips/${tripId}/load`, { items }, "Stock issued");

  const tripAction: ErpContextValue["tripAction"] = (tripId, action, body) =>
    runMutation("post", `/route-trips/${tripId}/${action}`, body ?? {}, "Trip updated");

  const vanSale: ErpContextValue["vanSale"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/sales`, input, "Sale completed");

  const vanReturn: ErpContextValue["vanReturn"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/returns`, input, "Return recorded");

  const addTripExpense: ErpContextValue["addTripExpense"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/expenses`, input, "Expense recorded");

  const settleTrip: ErpContextValue["settleTrip"] = (tripId, input) =>
    runMutation("post", `/route-trips/${tripId}/settle`, input, "Trip settled");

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
        addSupplier,
        updateSupplier,
        createPurchaseOrder,
        receivePurchaseOrder,
        cancelPurchaseOrder,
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
        recordSupplierPayment,
        createDelivery,
        updateDeliveryStatus,
        updateDeliveryStop,
        createTrip,
        createRep,
        loadTrip,
        tripAction,
        vanSale,
        vanReturn,
        addTripExpense,
        settleTrip,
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
