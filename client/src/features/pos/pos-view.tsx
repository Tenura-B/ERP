"use client";

import * as React from "react";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Landmark,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import type { Product, SalesOrder } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDate, formatUnitsFromBottles } from "@/lib/utils";

interface CartLine {
  productId: string;
  unit: "Case" | "Bottle";
  quantity: number;
  discountPct: number;
}

interface CompletedReceipt {
  title: string;
  orderNumber: string;
  invoiceNumber: string;
  customerName: string;
  paymentMethod: string;
  discountAmount?: number;
  totalAmount: number;
  amountTendered?: number;
  changeDue: number;
  reference?: string;
  items: {
    name: string;
    unit: string;
    quantity: number;
    lineTotal: number;
  }[];
}

export function PosView() {
  const {
    state,
    activeUser,
    hasPermission,
    getProductStock,
    posCheckout,
    posDispatchOrder,
  } = useErp();

  const [tab, setTab] = React.useState<"counter" | "pickup">("counter");
  const [search, setSearch] = React.useState("");
  const [brandFilter, setBrandFilter] = React.useState("All");

  // Counter Cart state
  const [customerId, setCustomerId] = React.useState("");
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [cartDiscountType, setCartDiscountType] = React.useState<
    "percent" | "amount"
  >("percent");
  const [cartDiscountValue, setCartDiscountValue] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<
    "Cash" | "Card" | "Bank Transfer" | "Credit"
  >("Cash");
  const [amountTendered, setAmountTendered] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<CompletedReceipt | null>(null);

  // Confirmed order pickup dispatch modal state
  const [pickupTarget, setPickupTarget] = React.useState<SalesOrder | null>(
    null
  );
  const [pickupMethod, setPickupMethod] = React.useState<
    "Cash" | "Card" | "Bank Transfer"
  >("Cash");
  const [pickupTendered, setPickupTendered] = React.useState("");
  const [pickupRef, setPickupRef] = React.useState("");
  const [pickupSearch, setPickupSearch] = React.useState("");

  const activeProducts = React.useMemo(
    () => state.products.filter((p) => p.active),
    [state.products]
  );

  const brands = React.useMemo(
    () => Array.from(new Set(activeProducts.map((p) => p.brand))).sort(),
    [activeProducts]
  );

  const selectableCustomers = React.useMemo(
    () =>
      state.customers.filter(
        (c) => c.active !== false && c.category !== "Walk-In Retail"
      ),
    [state.customers]
  );

  const selectedCustomer = selectableCustomers.find((c) => c.id === customerId);
  const maxRoleDiscountPct =
    activeUser.role === "Admin" || hasPermission("orders:high_discount")
      ? 50
      : Math.max(selectedCustomer?.customDiscountPct ?? 0, 15);

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (brandFilter !== "All" && p.brand !== brandFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, brandFilter, search]);

  const pickupOrders = React.useMemo(() => {
    const q = pickupSearch.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (o.orderType !== "Sales Order") return false;
      if (!["Confirmed", "Picking & Packing"].includes(o.status)) return false;
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === o.customerId);
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.orders, state.customers, pickupSearch]);

  const computeUnitPrice = React.useCallback(
    (prod: Product, unit: "Case" | "Bottle") => {
      if (unit === "Bottle") return prod.sellingPricePerBottle;
      if (customerId && prod.customerPrices?.[customerId]) {
        return prod.customerPrices[customerId];
      }
      return prod.wholesalePricePerCase;
    },
    [customerId]
  );

  const getCartBottlesForProduct = (
    prodId: string,
    draftCart: CartLine[] = cart
  ): number => {
    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return 0;
    return draftCart
      .filter((l) => l.productId === prodId)
      .reduce(
        (sum, l) =>
          sum + (l.unit === "Case" ? l.quantity * prod.bottlesPerCase : l.quantity),
        0
      );
  };

  const addToCart = (prod: Product, unit: "Case" | "Bottle") => {
    setFormError(null);
    const stock = getProductStock(prod.id);
    const deltaBottles = unit === "Case" ? prod.bottlesPerCase : 1;
    const usedBottles = getCartBottlesForProduct(prod.id);
    if (usedBottles + deltaBottles > stock.availableBottles) {
      setFormError(
        `Insufficient available stock for ${prod.name}. Only ${stock.availableBottles} bottle(s) available.`
      );
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex(
        (l) => l.productId === prod.id && l.unit === unit
      );
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          unit,
          quantity: 1,
          discountPct: selectedCustomer?.customDiscountPct ?? 0,
        },
      ];
    });
  };

  const updateCartLine = (
    idx: number,
    patch: Partial<CartLine>
  ) => {
    setFormError(null);
    setCart((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const nextLine = { ...target, ...patch };
      if (nextLine.quantity <= 0) {
        return prev.filter((_, i) => i !== idx);
      }
      const nextCart = prev.map((l, i) => (i === idx ? nextLine : l));
      const prod = state.products.find((p) => p.id === nextLine.productId);
      if (prod) {
        const stock = getProductStock(prod.id);
        if (getCartBottlesForProduct(prod.id, nextCart) > stock.availableBottles) {
          setFormError(
            `Cannot exceed available sellable stock (${stock.availableBottles} btl) for ${prod.name}.`
          );
          return prev;
        }
      }
      return nextCart;
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = activeProducts.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    const hit = exact ?? (filteredProducts.length === 1 ? filteredProducts[0] : null);
    if (hit) {
      e.preventDefault();
      addToCart(hit, "Case");
      setSearch("");
    }
  };

  const cartSummary = React.useMemo(() => {
    const detailed = cart.map((line) => {
      const prod = state.products.find((p) => p.id === line.productId);
      const unitPrice = prod ? computeUnitPrice(prod, line.unit) : 0;
      const gross = line.quantity * unitPrice;
      const disc = gross * (line.discountPct / 100);
      return {
        ...line,
        prod,
        unitPrice,
        gross,
        disc,
        lineTotal: Math.round((gross - disc) * 100) / 100,
      };
    });

    const grossSubtotal = detailed.reduce((s, d) => s + d.gross, 0);
    const lineDiscountAmount = detailed.reduce((s, d) => s + d.disc, 0);
    const afterLineNet = Math.max(0, grossSubtotal - lineDiscountAmount);
    const maxTotalAllowedDiscount = grossSubtotal * (maxRoleDiscountPct / 100);
    const remainingAllowedDiscount = Math.max(
      0,
      maxTotalAllowedDiscount - lineDiscountAmount
    );
    const rawBillDisc = Math.max(0, Number(cartDiscountValue) || 0);
    const requestedBillDiscount =
      rawBillDisc > 0 && afterLineNet > 0
        ? cartDiscountType === "amount"
          ? rawBillDisc
          : afterLineNet * (Math.min(100, rawBillDisc) / 100)
        : 0;
    const billDiscountAmount = Math.min(
      afterLineNet,
      remainingAllowedDiscount,
      requestedBillDiscount
    );
    const exceedsCap = requestedBillDiscount > remainingAllowedDiscount + 0.01;
    const discountAmount = Math.round(lineDiscountAmount + billDiscountAmount);
    const netSubtotal = Math.max(0, grossSubtotal - discountAmount);
    const taxRatePct = state.settings.taxRatePct ?? 0;
    const taxAmount = Math.round(netSubtotal * (taxRatePct / 100) * 100) / 100;
    const grandTotal = Math.round((netSubtotal + taxAmount) * 100) / 100;

    return {
      detailed,
      grossSubtotal,
      lineDiscountAmount: Math.round(lineDiscountAmount),
      billDiscountAmount: Math.round(billDiscountAmount),
      maxTotalAllowedDiscount: Math.round(maxTotalAllowedDiscount),
      exceedsCap,
      discountAmount,
      taxRatePct,
      taxAmount,
      grandTotal,
    };
  }, [
    cart,
    state.products,
    state.settings.taxRatePct,
    computeUnitPrice,
    cartDiscountType,
    cartDiscountValue,
    maxRoleDiscountPct,
  ]);

  const tenderedNum = Number(amountTendered) || 0;
  const liveChangeDue =
    paymentMethod === "Cash" && amountTendered !== ""
      ? Math.round((tenderedNum - cartSummary.grandTotal) * 100) / 100
      : 0;

  const handleCheckout = async () => {
    setFormError(null);
    if (cart.length === 0) {
      setFormError("Add at least one beverage item to the counter cart.");
      return;
    }
    if (paymentMethod === "Credit" && !customerId) {
      setFormError("Select a registered Credit Customer for Credit checkout.");
      return;
    }
    if (
      paymentMethod === "Cash" &&
      amountTendered !== "" &&
      tenderedNum < cartSummary.grandTotal
    ) {
      setFormError(
        `Cash tendered (${formatCurrency(tenderedNum)}) is less than grand total (${formatCurrency(cartSummary.grandTotal)}).`
      );
      return;
    }

    if (cartSummary.exceedsCap) {
      setFormError(
        `Discount exceeds your role limit of ${maxRoleDiscountPct}% (${formatCurrency(cartSummary.maxTotalAllowedDiscount)} max).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const billDiscNum = Math.max(0, Number(cartDiscountValue) || 0);
      const res = await posCheckout({
        customerId: customerId || undefined,
        paymentMethod,
        amountTendered:
          paymentMethod === "Cash" && amountTendered !== ""
            ? tenderedNum
            : undefined,
        cartDiscountType: billDiscNum > 0 ? cartDiscountType : undefined,
        cartDiscountValue: billDiscNum > 0 ? billDiscNum : undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        items: cart.map((l) => ({
          productId: l.productId,
          unit: l.unit,
          quantity: l.quantity,
          discountPct: l.discountPct,
        })),
      });

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setReceipt({
        title: "Counter POS Sales & Dispatch Receipt",
        orderNumber: res.orderNumber ?? "",
        invoiceNumber: res.invoiceNumber ?? "",
        customerName: selectedCustomer?.name ?? "Walk-In Counter Customer",
        paymentMethod,
        discountAmount: cartSummary.discountAmount,
        totalAmount: res.totalAmount ?? cartSummary.grandTotal,
        amountTendered:
          paymentMethod === "Cash" && amountTendered !== ""
            ? tenderedNum
            : undefined,
        changeDue: res.changeDue ?? 0,
        reference: reference.trim() || undefined,
        items: cartSummary.detailed.map((d) => ({
          name: d.prod?.name ?? d.productId,
          unit: d.unit,
          quantity: d.quantity,
          lineTotal: d.lineTotal,
        })),
      });

      setCart([]);
      setCartDiscountValue("");
      setAmountTendered("");
      setReference("");
      setNotes("");
    } finally {
      setSubmitting(false);
    }
  };

  const pickupInvoice = pickupTarget?.invoiceId
    ? state.invoices.find((i) => i.id === pickupTarget.invoiceId)
    : undefined;
  const pickupDue = pickupInvoice
    ? Math.max(0, pickupInvoice.totalAmount - pickupInvoice.paidAmount)
    : pickupTarget?.totalAmount ?? 0;
  const pickupNeedsPayment =
    Boolean(pickupTarget) &&
    pickupTarget?.paymentType === "Cash" &&
    pickupDue > 0;
  const pickupTenderNum = Number(pickupTendered) || 0;

  const openPickupModal = (order: SalesOrder) => {
    setFormError(null);
    setPickupMethod("Cash");
    setPickupTendered("");
    setPickupRef("");
    setPickupTarget(order);
  };

  const handleConfirmPickupDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickupTarget) return;
    setFormError(null);

    if (
      pickupNeedsPayment &&
      pickupMethod === "Cash" &&
      pickupTendered !== "" &&
      pickupTenderNum < pickupDue
    ) {
      setFormError(
        `Cash tendered (${formatCurrency(pickupTenderNum)}) is less than balance due (${formatCurrency(pickupDue)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await posDispatchOrder(
        pickupTarget.id,
        pickupNeedsPayment
          ? {
              paymentMethod: pickupMethod,
              amountTendered:
                pickupMethod === "Cash" && pickupTendered !== ""
                  ? pickupTenderNum
                  : undefined,
              reference: pickupRef.trim() || undefined,
            }
          : {}
      );
      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      const cust = state.customers.find((c) => c.id === pickupTarget.customerId);
      setReceipt({
        title: "Counter Order Dispatch Receipt",
        orderNumber: res.orderNumber ?? pickupTarget.orderNumber,
        invoiceNumber: res.invoiceNumber ?? "",
        customerName: cust?.name ?? "Customer",
        paymentMethod: pickupNeedsPayment
          ? pickupMethod
          : pickupTarget.paymentType,
        totalAmount: res.totalAmount ?? pickupTarget.totalAmount,
        amountTendered:
          pickupNeedsPayment &&
          pickupMethod === "Cash" &&
          pickupTendered !== ""
            ? pickupTenderNum
            : undefined,
        changeDue: res.changeDue ?? 0,
        reference: pickupRef.trim() || undefined,
        items: pickupTarget.items.map((it) => ({
          name:
            state.products.find((p) => p.id === it.productId)?.name ??
            it.productId,
          unit: it.unit,
          quantity: it.quantity,
          lineTotal: it.quantity * it.unitPrice * (1 - it.discountPct / 100),
        })),
      });
      setPickupTarget(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Counter POS & Instant Dispatch"
        description="Process walk-in counter sales with instant FEFO stock deduction & invoicing, or hand over and dispatch confirmed pickup orders."
        actions={
          <Tabs
            active={tab}
            onChange={(t) => {
              setFormError(null);
              setTab(t);
            }}
            tabs={[
              { id: "counter", label: "Counter Checkout" },
              {
                id: "pickup",
                label: "Ready for Pickup",
                count: pickupOrders.length,
              },
            ]}
          />
        }
      />

      {tab === "counter" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Product Grid */}
          <div className="lg:col-span-7 space-y-4">
            <Card>
              <CardContent className="pt-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="Scan barcode or search SKU / beverage name (Enter to quick-add case)..."
                      className="pl-9"
                    />
                  </div>
                  <Select
                    value={brandFilter}
                    onChange={(e) => setBrandFilter(e.target.value)}
                    className="sm:w-44"
                  >
                    <option value="All">All Brands</option>
                    {brands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-h-[68vh] overflow-y-auto pr-1">
                  {filteredProducts.length === 0 ? (
                    <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                      No matching active beverage products.
                    </div>
                  ) : (
                    filteredProducts.map((prod) => {
                      const stock = getProductStock(prod.id);
                      const inCartBottles = getCartBottlesForProduct(prod.id);
                      const remBottles = Math.max(
                        0,
                        stock.availableBottles - inCartBottles
                      );
                      const casePrice = computeUnitPrice(prod, "Case");
                      const canAddCase = remBottles >= prod.bottlesPerCase;
                      const canAddBottle = remBottles >= 1;

                      return (
                        <div
                          key={prod.id}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: prod.brandColor }}
                                />
                                <p className="font-semibold text-xs text-slate-900 truncate">
                                  {prod.name}
                                </p>
                              </div>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                                {prod.sku} · {prod.bottlesPerCase} btl/case
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                remBottles > 0
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-600"
                              }`}
                            >
                              {formatUnitsFromBottles(
                                remBottles,
                                prod.bottlesPerCase
                              )}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={!canAddCase}
                              onClick={() => addToCart(prod, "Case")}
                              className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-left hover:border-[#163b6b] hover:bg-blue-50/50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            >
                              <p className="text-[10px] font-semibold uppercase text-slate-500">
                                + 1 Case
                              </p>
                              <p className="text-xs font-bold text-[#163b6b] tabular-nums">
                                {formatCurrency(casePrice)}
                              </p>
                            </button>
                            <button
                              type="button"
                              disabled={!canAddBottle}
                              onClick={() => addToCart(prod, "Bottle")}
                              className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-left hover:border-[#163b6b] hover:bg-blue-50/50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            >
                              <p className="text-[10px] font-semibold uppercase text-slate-500">
                                + 1 Bottle
                              </p>
                              <p className="text-xs font-bold text-slate-800 tabular-nums">
                                {formatCurrency(prod.sellingPricePerBottle)}
                              </p>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right: POS Cart & Settlement */}
          <div className="lg:col-span-5 space-y-4">
            <Card>
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-[#163b6b]" />
                  Counter Dispatch Cart ({cart.length})
                </CardTitle>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCart([]);
                      setCartDiscountValue("");
                      setFormError(null);
                    }}
                    className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                  >
                    Clear Cart
                  </button>
                )}
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                {formError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                    {formError}
                  </div>
                )}

                <div>
                  <Label>Customer Account</Label>
                  <Select
                    value={customerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCustomerId(nextId);
                      if (!nextId && paymentMethod === "Credit") {
                        setPaymentMethod("Cash");
                      }
                      const nextCust = selectableCustomers.find(
                        (c) => c.id === nextId
                      );
                      setCart((prev) =>
                        prev.map((l) => ({
                          ...l,
                          discountPct: nextCust?.customDiscountPct ?? 0,
                        }))
                      );
                    }}
                  >
                    <option value="">Walk-In Counter Customer (Cash/Card)</option>
                    {selectableCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.paymentTerms})
                      </option>
                    ))}
                  </Select>
                  {selectedCustomer && (
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      Credit Limit: {formatCurrency(selectedCustomer.creditLimit)}{" "}
                      · Current Balance:{" "}
                      {formatCurrency(selectedCustomer.outstandingBalance)}
                    </p>
                  )}
                </div>

                {/* Cart lines */}
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {cartSummary.detailed.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Click any beverage card on the left to add cases or
                      bottles.
                    </div>
                  ) : (
                    cartSummary.detailed.map((line, idx) => (
                      <div
                        key={`${line.productId}-${line.unit}`}
                        className="p-2.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {line.prod?.name ?? line.productId}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {line.unit} · {formatCurrency(line.unitPrice)} each
                              {line.discountPct > 0
                                ? ` · ${line.discountPct}% off`
                                : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="font-bold text-slate-900 tabular-nums mr-1">
                              {formatCurrency(line.lineTotal)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartLine(idx, { quantity: 0 })
                              }
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-md border border-slate-200">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartLine(idx, {
                                  quantity: line.quantity - 1,
                                })
                              }
                              className="px-2 py-1 hover:bg-slate-100 cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={line.quantity}
                              onChange={(e) =>
                                updateCartLine(idx, {
                                  quantity: Math.max(
                                    1,
                                    Math.trunc(Number(e.target.value) || 1)
                                  ),
                                })
                              }
                              className="w-12 text-center text-xs font-semibold tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateCartLine(idx, {
                                  quantity: line.quantity + 1,
                                })
                              }
                              className="px-2 py-1 hover:bg-slate-100 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span>Disc %</span>
                            <Input
                              type="number"
                              min={0}
                              max={maxRoleDiscountPct}
                              step="0.5"
                              value={line.discountPct}
                              onChange={(e) =>
                                updateCartLine(idx, {
                                  discountPct: Math.max(
                                    0,
                                    Math.min(
                                      maxRoleDiscountPct,
                                      Number(e.target.value) || 0
                                    )
                                  ),
                                })
                              }
                              className="h-7 w-16 text-right text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Bill / Order Discount */}
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Bill Discount (Max {maxRoleDiscountPct}%)
                    </span>
                    <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setCartDiscountType("percent");
                          setCartDiscountValue("");
                        }}
                        className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          cartDiscountType === "percent"
                            ? "bg-[#163b6b] text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        %
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCartDiscountType("amount");
                          setCartDiscountValue("");
                        }}
                        className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          cartDiscountType === "amount"
                            ? "bg-[#163b6b] text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        LKR
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={
                        cartDiscountType === "percent"
                          ? maxRoleDiscountPct
                          : undefined
                      }
                      step={cartDiscountType === "percent" ? "0.5" : "1"}
                      placeholder={
                        cartDiscountType === "percent"
                          ? "e.g. 5 or 10%"
                          : "e.g. 500 LKR"
                      }
                      value={cartDiscountValue}
                      onChange={(e) => setCartDiscountValue(e.target.value)}
                      disabled={cart.length === 0}
                      className="h-8 flex-1 min-w-[110px] text-xs tabular-nums"
                    />
                    {cartDiscountType === "percent" && (
                      <div className="flex items-center gap-1">
                        {[5, 10, 15]
                          .filter((pct) => pct <= maxRoleDiscountPct)
                          .map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              disabled={cart.length === 0}
                              onClick={() => setCartDiscountValue(String(pct))}
                              className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                                Number(cartDiscountValue) === pct
                                  ? "border-[#163b6b] bg-blue-50 text-[#163b6b]"
                                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                      </div>
                    )}
                    {cartDiscountValue !== "" && (
                      <button
                        type="button"
                        onClick={() => setCartDiscountValue("")}
                        className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {cartSummary.exceedsCap && (
                    <p className="text-[11px] font-medium text-rose-600">
                      Exceeds your {maxRoleDiscountPct}% max discount allowance (
                      {formatCurrency(cartSummary.maxTotalAllowedDiscount)}).
                    </p>
                  )}
                </div>

                {/* Totals */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="tabular-nums">
                      {formatCurrency(cartSummary.grossSubtotal)}
                    </span>
                  </div>
                  {cartSummary.lineDiscountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Line Discounts</span>
                      <span className="tabular-nums">
                        -{formatCurrency(cartSummary.lineDiscountAmount)}
                      </span>
                    </div>
                  )}
                  {cartSummary.billDiscountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Bill Discount</span>
                      <span className="tabular-nums">
                        -{formatCurrency(cartSummary.billDiscountAmount)}
                      </span>
                    </div>
                  )}
                  {cartSummary.taxRatePct > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Tax ({cartSummary.taxRatePct}%)</span>
                      <span className="tabular-nums">
                        {formatCurrency(cartSummary.taxAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span className="tabular-nums">
                      {formatCurrency(cartSummary.grandTotal)}
                    </span>
                  </div>
                </div>

                {/* Payment Method */}
                <div className="space-y-2.5">
                  <Label className="mb-0">Payment Settlement</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: "Cash", icon: Banknote },
                        { id: "Card", icon: CreditCard },
                        { id: "Bank Transfer", icon: Landmark },
                        { id: "Credit", icon: CheckCircle2 },
                      ] as const
                    ).map((m) => {
                      const disabled =
                        m.id === "Credit" &&
                        (!selectedCustomer ||
                          selectedCustomer.paymentTerms === "Cash");
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => setPaymentMethod(m.id)}
                          className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            paymentMethod === m.id
                              ? "border-[#163b6b] bg-[#163b6b] text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{m.id === "Bank Transfer" ? "Transfer" : m.id}</span>
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === "Cash" && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2 items-end">
                        <div>
                          <Label>Cash Tendered (LKR)</Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder={String(cartSummary.grandTotal)}
                            value={amountTendered}
                            onChange={(e) => setAmountTendered(e.target.value)}
                          />
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right">
                          <p className="text-[10px] text-slate-500">Change Due</p>
                          <p
                            className={`text-sm font-bold tabular-nums ${
                              liveChangeDue < 0
                                ? "text-rose-600"
                                : "text-emerald-700"
                            }`}
                          >
                            {formatCurrency(liveChangeDue)}
                          </p>
                        </div>
                      </div>
                      {cartSummary.grandTotal > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setAmountTendered(String(cartSummary.grandTotal))
                            }
                          >
                            Exact
                          </Button>
                          {[1000, 5000, 10000].map((note) => (
                            <Button
                              key={note}
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setAmountTendered(String(note))}
                            >
                              Rs {note.toLocaleString()}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {(paymentMethod === "Card" ||
                    paymentMethod === "Bank Transfer") && (
                    <div>
                      <Label>Terminal / Transfer Reference</Label>
                      <Input
                        placeholder="Card approval code or bank ref"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  variant="emerald"
                  className="w-full h-11 text-sm"
                  disabled={submitting || cart.length === 0}
                  onClick={handleCheckout}
                >
                  <PackageCheck className="h-4 w-4" />
                  {submitting
                    ? "Processing Dispatch..."
                    : "Complete Sale & Dispatch"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <Card>
          <CardHeader className="border-b border-slate-100 pb-3">
            <div>
              <CardTitle>Confirmed Orders Ready for Counter Pickup</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Hand over reserved warehouse cases at the counter, collect due
                Cash/Card payment, and close dispatch cleanly.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={pickupSearch}
                onChange={(e) => setPickupSearch(e.target.value)}
                placeholder="Search order # or customer..."
                className="pl-9"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {pickupOrders.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No Confirmed or Picking &amp; Packing orders queued for pickup.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {pickupOrders.map((ord) => {
                  const cust = state.customers.find(
                    (c) => c.id === ord.customerId
                  );
                  return (
                    <div
                      key={ord.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#163b6b]">
                            {ord.orderNumber}
                          </span>
                          <span className="text-xs font-semibold text-slate-900">
                            {cust?.name ?? ord.customerId}
                          </span>
                          <StatusBadge status={ord.status} />
                          <StatusBadge status={ord.paymentType} />
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Order Date: {formatDate(ord.orderDate)} ·{" "}
                          {ord.items
                            .map((i) => {
                              const p = state.products.find(
                                (x) => x.id === i.productId
                              );
                              return `${i.quantity} ${i.unit} ${p?.name ?? ""}`;
                            })
                            .join(", ")}
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatCurrency(ord.totalAmount)}
                        </span>
                        <Button
                          size="sm"
                          variant="emerald"
                          onClick={() => openPickupModal(ord)}
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          Dispatch at Counter
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Counter Pickup Order Settlement Modal */}
      <Modal
        open={Boolean(pickupTarget)}
        onClose={() => setPickupTarget(null)}
        title={`Dispatch Order — ${pickupTarget?.orderNumber ?? ""}`}
        description="Deducts reserved stock, posts invoice & payment if Cash, and generates pickup receipt."
      >
        {pickupTarget && (
          <form onSubmit={handleConfirmPickupDispatch} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {formError}
              </div>
            )}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <p>
                <strong>Customer:</strong>{" "}
                {
                  state.customers.find((c) => c.id === pickupTarget.customerId)
                    ?.name
                }
              </p>
              <p>
                <strong>Terms:</strong> {pickupTarget.paymentType}
              </p>
              <p className="text-sm font-bold text-slate-900 tabular-nums pt-1">
                {pickupNeedsPayment ? "Balance to Collect: " : "Order Total: "}
                {formatCurrency(
                  pickupNeedsPayment ? pickupDue : pickupTarget.totalAmount
                )}
              </p>
            </div>

            {pickupNeedsPayment && (
              <div className="space-y-3">
                <div>
                  <Label>Settlement Method</Label>
                  <Select
                    value={pickupMethod}
                    onChange={(e) =>
                      setPickupMethod(
                        e.target.value as "Cash" | "Card" | "Bank Transfer"
                      )
                    }
                  >
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </Select>
                </div>
                {pickupMethod === "Cash" ? (
                  <div>
                    <Label>Cash Tendered (LKR)</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder={String(pickupDue)}
                      value={pickupTendered}
                      onChange={(e) => setPickupTendered(e.target.value)}
                    />
                  </div>
                ) : (
                  <div>
                    <Label>Reference</Label>
                    <Input
                      placeholder="Card / Bank reference"
                      value={pickupRef}
                      onChange={(e) => setPickupRef(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPickupTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="emerald" disabled={submitting}>
                {submitting ? "Dispatching..." : "Confirm Counter Dispatch"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Printable POS Receipt Modal */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt?.invoiceNumber ? `POS Receipt — ${receipt.invoiceNumber}` : "POS Receipt"}
        size="md"
        printable
      >
        {receipt && (
          <div className="space-y-4 text-xs">
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <p className="text-sm font-bold text-slate-900">
                {state.settings.companyName}
              </p>
              <p className="text-slate-500">{state.settings.warehouseName}</p>
              {state.settings.warehouseAddress && (
                <p className="text-[11px] text-slate-400">
                  {state.settings.warehouseAddress}
                </p>
              )}
              <p className="mt-1 font-semibold text-emerald-700">
                {receipt.title}
              </p>
            </div>

            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">Order #</span>
                <span className="font-mono font-semibold">{receipt.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Invoice #</span>
                <span className="font-mono font-semibold">{receipt.invoiceNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Customer</span>
                <span className="font-medium">{receipt.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Settlement</span>
                <span className="font-medium">{receipt.paymentMethod}</span>
              </div>
              {receipt.reference && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Reference</span>
                  <span className="font-mono">{receipt.reference}</span>
                </div>
              )}
            </div>

            <div className="border-y border-dashed border-slate-300 py-2 space-y-1.5">
              {receipt.items.map((it, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span>
                    {it.name} × {it.quantity} {it.unit}
                  </span>
                  <span className="font-semibold tabular-nums shrink-0">
                    {formatCurrency(it.lineTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs">
              {(receipt.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount Applied</span>
                  <span className="tabular-nums">
                    -{formatCurrency(receipt.discountAmount ?? 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold text-sm text-slate-900">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatCurrency(receipt.totalAmount)}
                </span>
              </div>
              {receipt.amountTendered !== undefined && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>Cash Tendered</span>
                    <span className="tabular-nums">
                      {formatCurrency(receipt.amountTendered)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Change Due</span>
                    <span className="tabular-nums">
                      {formatCurrency(receipt.changeDue)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 no-print">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReceipt(null)}
              >
                Close
              </Button>
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Receipt
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
