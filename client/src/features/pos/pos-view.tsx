"use client";

import * as React from "react";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Landmark,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  Wallet,
} from "lucide-react";
import { useErp } from "@/store/erp-store";
import { productName } from "@/features/route-trips/trip-modals";
import type { PaymentMethod, Product, SalesOrder } from "@/types/erp";
import { PageHeader, Tabs } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { StatusBadge } from "@/components/ui/status-badge";
import { Modal } from "@/components/ui/modal";
import {
  SamsonsInvoiceDocument,
  type SamsonsInvoiceData,
} from "@/components/invoices/samsons-invoice-document";
import { buildPaymentReceiptDocData } from "@/lib/samsons-invoice-mapper";
import { downloadSamsonsInvoicePdf } from "@/lib/samsons-invoice-pdf";
import { useLocalTodayIso } from "@/lib/use-local-today";
import { formatCurrency, formatDate, formatUnitsFromBottles } from "@/lib/utils";

interface CartLine {
  productId: string;
  unit: "Case" | "Bottle";
  quantity: number;
  freeBottles: number;
  discountPct: number;
}

interface CompletedReceipt {
  pendingCommit?: boolean;
  invoiceData: SamsonsInvoiceData;
}

export function PosView() {
  const {
    state,
    activeUser,
    hasPermission,
    getProductStock,
    posCheckout,
    posHoldOrder,
    posResumeHoldOrder,
    posRemoveHoldOrder,
    posDispatchOrder,
    posSettleCredit,
  } = useErp();

  const [tab, setTab] = React.useState<"counter" | "held" | "credit">(
    "counter"
  );
  const [search, setSearch] = React.useState("");
  const [brandFilter, setBrandFilter] = React.useState("All");

  // Counter Cart state
  const [customerId, setCustomerId] = React.useState("");
  const [walkInName, setWalkInName] = React.useState("");
  const [routeId, setRouteId] = React.useState("");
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
  const [submitting, setSubmitting] = React.useState<false | "checkout" | "hold">(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [holdSuccess, setHoldSuccess] = React.useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<CompletedReceipt | null>(null);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = React.useState(false);
  const todayIso = useLocalTodayIso();

  // Confirmed order pickup dispatch modal state
  const [pickupTarget, setPickupTarget] = React.useState<SalesOrder | null>(
    null
  );
  const [pickupMethod, setPickupMethod] = React.useState<
    "Cash" | "Card" | "Bank Transfer"
  >("Cash");
  const [pickupPayCreditNow, setPickupPayCreditNow] = React.useState(false);
  const [pickupTendered, setPickupTendered] = React.useState("");
  const [pickupRef, setPickupRef] = React.useState("");
  // true when an order was sent here from Sales & Orders for counter checkout
  const [orderCheckout, setOrderCheckout] = React.useState(false);
  const [heldSearch, setHeldSearch] = React.useState("");
  const [busyHoldId, setBusyHoldId] = React.useState<string | null>(null);
  const [heldFeedback, setHeldFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Credit account settlement state inside POS
  const [creditSearch, setCreditSearch] = React.useState("");
  const [creditFeedback, setCreditFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [settleModalOpen, setSettleModalOpen] = React.useState(false);
  const [settleCustomerId, setSettleCustomerId] = React.useState("");
  const [settleMethod, setSettleMethod] = React.useState<PaymentMethod>("Cash");
  const [settleAmount, setSettleAmount] = React.useState("");
  const [settleTendered, setSettleTendered] = React.useState("");
  const [settleInvoiceId, setSettleInvoiceId] = React.useState<string>("AUTO_FIFO");
  const [settleRef, setSettleRef] = React.useState("");
  const [settleError, setSettleError] = React.useState<string | null>(null);
  const [settlingCredit, setSettlingCredit] = React.useState(false);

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
        productName(p).toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, brandFilter, search]);

  const heldBills = React.useMemo(() => {
    const q = heldSearch.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (o.channel !== "POS" || o.status !== "On Hold") return false;
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === o.customerId);
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.orders, state.customers, heldSearch]);

  const creditCustomersWithDue = React.useMemo(() => {
    const q = creditSearch.trim().toLowerCase();
    return state.customers
      .filter((c) => c.outstandingBalance > 0)
      .map((c) => {
        const openInvoices = state.invoices
          .filter(
            (i) =>
              i.customerId === c.id &&
              i.status !== "Voided" &&
              i.status !== "Paid" &&
              i.totalAmount > i.paidAmount
          )
          .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
        return { customer: c, openInvoices };
      })
      .filter(({ customer, openInvoices }) => {
        if (!q) return true;
        return (
          customer.name.toLowerCase().includes(q) ||
          customer.code.toLowerCase().includes(q) ||
          openInvoices.some((inv) =>
            inv.invoiceNumber.toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => b.customer.outstandingBalance - a.customer.outstandingBalance);
  }, [state.customers, state.invoices, creditSearch]);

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
          sum +
          (l.unit === "Case" ? l.quantity * prod.bottlesPerCase : l.quantity) +
          (l.freeBottles || 0),
        0
      );
  };

  const addToCart = (prod: Product, unit: "Case" | "Bottle") => {
    setFormError(null);
    setHoldSuccess(null);
    const stock = getProductStock(prod.id);
    const deltaBottles = unit === "Case" ? prod.bottlesPerCase : 1;
    const usedBottles = getCartBottlesForProduct(prod.id);
    if (usedBottles + deltaBottles > stock.availableBottles) {
      setFormError(
        `Insufficient available stock for ${productName(prod)}. Only ${stock.availableBottles} bottle(s) available.`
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
          freeBottles: 0,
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
            `Cannot exceed available sellable stock (${stock.availableBottles} ea) for ${productName(prod)}.`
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
      (p) => p.sku.toLowerCase() === q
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
    const totalFreeBottles = detailed.reduce(
      (s, d) => s + (d.freeBottles || 0),
      0
    );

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
      totalFreeBottles,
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

  const buildCartPayload = () => {
    const billDiscNum = Math.max(0, Number(cartDiscountValue) || 0);
    return {
      customerId: customerId || undefined,
      walkInName: !customerId && walkInName.trim() ? walkInName.trim() : undefined,
      routeId: routeId || undefined,
      paymentMethod,
      cartDiscountType: billDiscNum > 0 ? cartDiscountType : undefined,
      cartDiscountValue: billDiscNum > 0 ? billDiscNum : undefined,
      reference: reference.trim() || undefined,
      notes: notes.trim() || undefined,
      items: cart.map((l) => ({
        productId: l.productId,
        unit: l.unit,
        quantity: l.quantity,
        freeBottles: l.freeBottles || 0,
        discountPct: l.discountPct,
      })),
    };
  };

  const resetCartAfterSubmit = () => {
    setCart([]);
    setWalkInName("");
    setCartDiscountValue("");
    setAmountTendered("");
    setReference("");
    setNotes("");
  };

  const selectedRoute = (state.routePlans ?? []).find((rp) => rp.id === routeId);
  const lorryLabel = selectedRoute
    ? `${state.vehicles.find((v) => v.id === selectedRoute.vehicleId)?.registrationNumber ?? "—"} · ${selectedRoute.name}`
    : "";

  const addToLorryLoad = async () => {
    setSubmitting("checkout");
    try {
      const res = await posCheckout({ ...buildCartPayload(), paymentMethod: "Cash" });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      resetCartAfterSubmit();
      setCheckoutSuccess(res.message || `Added to the load list of lorry ${lorryLabel}.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckout = () => {
    setFormError(null);
    setHoldSuccess(null);
    setCheckoutSuccess(null);
    setReceiptError(null);
    if (cart.length === 0) {
      setFormError("Add at least one beverage item to the counter cart.");
      return;
    }
    // Lorry load: not a sale, so no invoice and no payment. Straight onto the load list.
    if (routeId) {
      void addToLorryLoad();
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
      if (!customerId) {
        setFormError(
          "Part payment needs a registered customer. Register or select the customer first."
        );
        return;
      }
      if (tenderedNum <= 0) {
        setFormError("Enter the amount received, or use Credit for an unpaid sale.");
        return;
      }
    }

    if (cartSummary.exceedsCap) {
      setFormError(
        `Discount exceeds your role limit of ${maxRoleDiscountPct}% (${formatCurrency(cartSummary.maxTotalAllowedDiscount)} max).`
      );
      return;
    }

    const invoiceItems = cartSummary.detailed.flatMap((d) => {
      const prodName = d.prod ? productName(d.prod) : d.productId;
      const base = {
        description: prodName,
        sku: d.prod?.sku,
        quantityLabel: `${d.quantity} ${d.unit}${d.quantity === 1 ? "" : "s"}`,
        unitPrice: d.unitPrice,
        amount: d.lineTotal,
        discountPct: d.discountPct,
      };
      if (d.freeBottles > 0) {
        return [
          base,
          {
            description: `${prodName} (Free Issue)`,
            sku: d.prod?.sku,
            quantityLabel: `${d.freeBottles} Bottle${d.freeBottles === 1 ? "" : "s"}`,
            unitPrice: 0,
            amount: 0,
            discountPct: 0,
            isFreeIssue: true,
          },
        ];
      }
      return [base];
    });

    const isCredit = paymentMethod === "Credit";
    const previewPaid =
      paymentMethod === "Cash" && amountTendered !== ""
        ? tenderedNum
        : cartSummary.grandTotal;
    const isPartial = !isCredit && previewPaid < cartSummary.grandTotal;
    setReceipt({
      pendingCommit: true,
      invoiceData: {
        documentTitle: "INVOICE PREVIEW",
        refNumber: "Preview (Pending)",
        orderNumber: lorryLabel ? `Lorry ${lorryLabel}` : "Counter Sale",
        issueDate: todayIso,
        statusLabel: isCredit
          ? "Credit Sale"
          : isPartial
            ? "Partially Paid"
            : `Paid (${paymentMethod})`,
        billedTo: {
          name: selectedCustomer?.name ?? (walkInName.trim() || (routeId ? "Route Customer" : "Walk-In Counter Customer")),
          address: selectedCustomer?.billingAddress ?? "Warehouse Counter",
          phone: selectedCustomer?.phone,
          email: selectedCustomer?.email,
        },
        shipTo: {
          name: selectedCustomer?.name ?? (walkInName.trim() || (routeId ? "Route Customer" : "Walk-In Counter Customer")),
          address: selectedCustomer?.deliveryAddress ?? (lorryLabel ? `Delivery by lorry ${lorryLabel}` : "Counter Pickup"),
          phone: selectedCustomer?.phone,
        },
        items: invoiceItems,
        subtotal: cartSummary.grossSubtotal,
        discountAmount: cartSummary.discountAmount,
        taxAmount: cartSummary.taxAmount,
        taxLabel:
          cartSummary.taxRatePct > 0
            ? `Tax (${cartSummary.taxRatePct}%)`
            : "Tax",
        paidAmount: isCredit ? 0 : Math.min(previewPaid, cartSummary.grandTotal),
        totalAmount: cartSummary.grandTotal,
        amountDue: isCredit
          ? cartSummary.grandTotal
          : Math.max(0, cartSummary.grandTotal - previewPaid),
        paymentMethod,
        amountTendered:
          paymentMethod === "Cash" && amountTendered !== ""
            ? tenderedNum
            : undefined,
        changeDue:
          paymentMethod === "Cash" && amountTendered !== ""
            ? liveChangeDue
            : 0,
        reference: reference.trim() || undefined,
        salesRepName: activeUser.name,
        notes: notes.trim() || undefined,
      },
    });
  };

  const finalizePendingReceiptIfNeeded = async (): Promise<
    SamsonsInvoiceData | null
  > => {
    if (!receipt) return null;
    if (!receipt.pendingCommit) return receipt.invoiceData;

    setSubmitting("checkout");
    try {
      const res = await posCheckout({
        ...buildCartPayload(),
        amountTendered:
          paymentMethod === "Cash" && amountTendered !== ""
            ? tenderedNum
            : undefined,
      });

      if (!res.ok) {
        setReceiptError(res.message);
        return null;
      }

      const isCredit = paymentMethod === "Credit";
      const finalTotal = res.totalAmount ?? receipt.invoiceData.totalAmount;
      const finalized: SamsonsInvoiceData = {
        ...receipt.invoiceData,
        documentTitle: "INVOICE",
        refNumber: res.invoiceNumber || res.orderNumber || receipt.invoiceData.refNumber,
        orderNumber: res.orderNumber ?? receipt.invoiceData.orderNumber,
        totalAmount: finalTotal,
        paidAmount: isCredit ? 0 : res.paidAmount ?? finalTotal,
        amountDue: isCredit ? finalTotal : Math.max(0, finalTotal - (res.paidAmount ?? finalTotal)),
        changeDue: res.changeDue ?? receipt.invoiceData.changeDue,
      };
      setReceipt({ pendingCommit: false, invoiceData: finalized });
      resetCartAfterSubmit();
      setCheckoutSuccess(res.message);
      return finalized;
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportReceiptPdf = async () => {
    if (!receipt) return;
    setReceiptError(null);
    setExportingPdf(true);
    try {
      const finalized = await finalizePendingReceiptIfNeeded();
      if (!finalized) return;
      await downloadSamsonsInvoicePdf(finalized);
      setReceipt(null);
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!receipt) return;
    setReceiptError(null);
    const wasPending = Boolean(receipt.pendingCommit);
    const finalized = await finalizePendingReceiptIfNeeded();
    if (!finalized) return;

    if (wasPending) {
      window.setTimeout(() => {
        window.print();
        setReceipt(null);
      }, 60);
      return;
    }

    window.print();
    setReceipt(null);
  };

  const handleHoldOrder = async () => {
    setFormError(null);
    setHoldSuccess(null);
    if (cart.length === 0) {
      setFormError("Add at least one beverage item to save an order.");
      return;
    }
    if (paymentMethod === "Credit" && !customerId) {
      setFormError("Select a registered Credit Customer for Credit hold orders.");
      return;
    }
    if (cartSummary.exceedsCap) {
      setFormError(
        `Discount exceeds your role limit of ${maxRoleDiscountPct}% (${formatCurrency(cartSummary.maxTotalAllowedDiscount)} max).`
      );
      return;
    }

    setSubmitting("hold");
    try {
      const res = await posHoldOrder(buildCartPayload());
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setHoldSuccess(res.message);
      resetCartAfterSubmit();
    } finally {
      setSubmitting(false);
    }
  };

  const pickupInvoice = pickupTarget?.invoiceId
    ? state.invoices.find((i) => i.id === pickupTarget.invoiceId)
    : undefined;
  const pickupDue = pickupInvoice
    ? Math.max(0, pickupInvoice.totalAmount - pickupInvoice.paidAmount)
    : Math.max(
        0,
        (pickupTarget?.totalAmount ?? 0) -
          (pickupTarget?.advancePaymentAmount ?? 0)
      );
  const pickupNeedsPayment =
    Boolean(pickupTarget) &&
    pickupDue > 0 &&
    (pickupTarget?.paymentType === "Cash" || pickupPayCreditNow);
  const pickupTenderNum = Number(pickupTendered) || 0;

  const openPickupModal = (order: SalesOrder) => {
    setFormError(null);
    setPickupMethod("Cash");
    setPickupPayCreditNow(false);
    setPickupTendered("");
    setPickupRef("");
    setPickupTarget(order);
  };

  // Deep link from Sales & Orders: /pos?order=<id> opens that order's checkout.
  React.useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("order");
    if (!id) return;
    const order = state.orders.find(
      (o) => o.id === id && o.status === "Confirmed"
    );
    if (!order) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrderCheckout(true);
    setTab("counter");
    openPickupModal(order);
    window.history.replaceState(null, "", window.location.pathname);
  }, [state.orders]);

  const openSettleCreditModal = (
    targetCustomerId: string,
    targetInvoiceId = "AUTO_FIFO"
  ) => {
    const cust = state.customers.find((c) => c.id === targetCustomerId);
    const inv =
      targetInvoiceId !== "AUTO_FIFO"
        ? state.invoices.find((i) => i.id === targetInvoiceId)
        : undefined;
    const defaultAmt = inv
      ? Math.max(0, inv.totalAmount - inv.paidAmount)
      : Math.max(0, cust?.outstandingBalance ?? 0);

    setSettleError(null);
    setSettleCustomerId(targetCustomerId);
    setSettleInvoiceId(targetInvoiceId);
    setSettleMethod("Cash");
    setSettleAmount(defaultAmt > 0 ? String(defaultAmt) : "");
    setSettleTendered("");
    setSettleRef("");
    setSettleModalOpen(true);
  };

  const settleCustomer = state.customers.find((c) => c.id === settleCustomerId);
  const settleOpenInvoices = React.useMemo(
    () =>
      state.invoices
        .filter(
          (i) =>
            Boolean(settleCustomerId) &&
            i.customerId === settleCustomerId &&
            i.status !== "Voided" &&
            i.status !== "Paid" &&
            i.totalAmount > i.paidAmount
        )
        .sort((a, b) => a.issueDate.localeCompare(b.issueDate)),
    [state.invoices, settleCustomerId]
  );
  const settleAmountNum = Math.round((Number(settleAmount) || 0) * 100) / 100;
  const settleTenderedNum =
    Math.round((Number(settleTendered) || 0) * 100) / 100;
  const settleChangeDue =
    settleMethod === "Cash" && settleTendered !== ""
      ? Math.max(
          0,
          Math.round((settleTenderedNum - settleAmountNum) * 100) / 100
        )
      : 0;

  const handleSettleCreditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettleError(null);

    if (!settleCustomerId || !settleCustomer) {
      setSettleError("Please select a customer account.");
      return;
    }
    if (settleAmountNum <= 0) {
      setSettleError("Settlement amount must be greater than zero.");
      return;
    }
    if (
      settleMethod === "Customer Credit" &&
      settleAmountNum > (settleCustomer.creditBalance ?? 0) + 0.001
    ) {
      setSettleError(
        `Customer only has ${formatCurrency(settleCustomer.creditBalance ?? 0)} available credit balance.`
      );
      return;
    }
    if (
      settleMethod === "Cash" &&
      settleTendered !== "" &&
      settleTenderedNum < settleAmountNum
    ) {
      setSettleError(
        `Cash tendered (${formatCurrency(settleTenderedNum)}) is less than payment amount (${formatCurrency(settleAmountNum)}).`
      );
      return;
    }

    let explicitAllocs: { invoiceId: string; amount: number }[] = [];
    if (settleInvoiceId !== "AUTO_FIFO") {
      const targetInv = settleOpenInvoices.find((i) => i.id === settleInvoiceId);
      if (targetInv) {
        const invDue = Math.max(
          0,
          targetInv.totalAmount - targetInv.paidAmount
        );
        if (settleAmountNum > invDue + 0.001) {
          setSettleError(
            `Amount (${formatCurrency(settleAmountNum)}) exceeds balance due (${formatCurrency(invDue)}) on ${targetInv.invoiceNumber}. Switch to Auto-Allocate FIFO for lump-sum settlement across multiple bills.`
          );
          return;
        }
        explicitAllocs = [{ invoiceId: targetInv.id, amount: settleAmountNum }];
      }
    }

    setSettlingCredit(true);
    try {
      const res = await posSettleCredit({
        customerId: settleCustomerId,
        method: settleMethod,
        amount: settleAmountNum,
        amountTendered:
          settleMethod === "Cash" && settleTendered !== ""
            ? settleTenderedNum
            : undefined,
        allocations: explicitAllocs,
        autoAllocate: settleInvoiceId === "AUTO_FIFO",
        reference: settleRef.trim() || undefined,
        idempotencyKey: `pos-cr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
      if (!res.ok) {
        setSettleError(res.message);
        return;
      }

      setSettleModalOpen(false);
      setCreditFeedback({ ok: true, message: res.message });
      setCheckoutSuccess(res.message);

      if (res.payment) {
        const docData = buildPaymentReceiptDocData({
          payment: res.payment,
          customer: settleCustomer,
          invoices: state.invoices,
        });
        docData.amountTendered =
          settleMethod === "Cash" && settleTendered !== ""
            ? settleTenderedNum
            : undefined;
        docData.changeDue = res.changeDue ?? 0;
        setReceipt({ pendingCommit: false, invoiceData: docData });
      }
    } finally {
      setSettlingCredit(false);
    }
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

    setSubmitting("checkout");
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
      const settledMethod = pickupNeedsPayment
        ? pickupMethod
        : pickupTarget.paymentType;
      const dispatchTotal = res.totalAmount ?? pickupTarget.totalAmount;
      const finalPaid =
        res.paidAmount ?? (pickupNeedsPayment ? dispatchTotal : 0);
      const finalDue =
        res.amountDue ?? Math.max(0, dispatchTotal - finalPaid);
      const isCreditPickup = finalDue > 0;
      const subtotalRaw = pickupTarget.items.reduce(
        (s, it) => s + it.quantity * it.unitPrice,
        0
      );

      setReceipt({
        pendingCommit: false,
        invoiceData: {
          documentTitle: "INVOICE",
          refNumber:
            res.invoiceNumber || res.orderNumber || pickupTarget.orderNumber,
          orderNumber: res.orderNumber ?? pickupTarget.orderNumber,
          issueDate: todayIso,
          statusLabel:
            finalDue <= 0
              ? `Paid (${settledMethod})`
              : finalPaid > 0
                ? "Partially Paid"
                : "Credit",
          billedTo: {
            name: cust?.name ?? "Customer",
            address: cust?.billingAddress,
            phone: cust?.phone,
            email: cust?.email,
          },
          shipTo: {
            name: cust?.name ?? "Customer",
            address:
              pickupTarget.deliveryAddressSnapshot ?? cust?.deliveryAddress,
            phone: cust?.phone,
          },
          items: pickupTarget.items.map((it) => {
            const prod = state.products.find((p) => p.id === it.productId);
            const amt =
              it.quantity * it.unitPrice * (1 - (it.discountPct ?? 0) / 100);
            return {
              description: prod ? productName(prod) : it.productId,
              sku: prod?.sku,
              quantityLabel: `${it.quantity} ${it.unit}${it.quantity === 1 ? "" : "s"}`,
              unitPrice: it.unitPrice,
              amount: amt,
              discountPct: it.discountPct,
              isFreeIssue: it.unitPrice === 0,
            };
          }),
          subtotal: subtotalRaw,
          discountAmount: pickupTarget.discountAmount ?? 0,
          taxAmount: pickupTarget.taxAmount ?? 0,
          paidAmount: finalPaid,
          totalAmount: dispatchTotal,
          amountDue: finalDue,
          paymentMethod: isCreditPickup ? settledMethod : settledMethod,
          amountTendered:
            pickupNeedsPayment &&
            pickupMethod === "Cash" &&
            pickupTendered !== ""
              ? pickupTenderNum
              : undefined,
          changeDue: res.changeDue ?? 0,
          reference: pickupRef.trim() || undefined,
          salesRepName: pickupTarget.salesRepName ?? activeUser.name,
          notes: pickupTarget.notes,
        },
      });
      setPickupTarget(null);
      setOrderCheckout(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResumeHeldBill = async (ord: SalesOrder) => {
    if (
      cart.length > 0 &&
      !window.confirm(
        "Replace current items in Counter Cart with this held bill?"
      )
    ) {
      return;
    }

    setHeldFeedback(null);
    setBusyHoldId(ord.id);
    try {
      const res = await posResumeHoldOrder(ord.id);
      if (!res.ok) {
        setHeldFeedback({ ok: false, message: res.message });
        return;
      }

      const paidLines: CartLine[] = [];
      const freeByProduct = new Map<string, number>();

      for (const it of ord.items) {
        if (it.unitPrice === 0 && it.unit === "Bottle") {
          freeByProduct.set(
            it.productId,
            (freeByProduct.get(it.productId) ?? 0) + it.quantity
          );
          continue;
        }
        paidLines.push({
          productId: it.productId,
          unit: it.unit === "Bottle" ? "Bottle" : "Case",
          quantity: it.quantity,
          freeBottles: 0,
          discountPct: it.discountPct ?? 0,
        });
      }

      for (const [productId, freeQty] of freeByProduct.entries()) {
        const match = paidLines.find((l) => l.productId === productId);
        if (match) {
          match.freeBottles += freeQty;
        } else {
          paidLines.push({
            productId,
            unit: "Bottle",
            quantity: 0,
            freeBottles: freeQty,
            discountPct: 0,
          });
        }
      }

      const cust = state.customers.find((c) => c.id === ord.customerId);
      setCustomerId(cust && cust.category !== "Walk-In Retail" ? cust.id : "");
      setPaymentMethod(ord.paymentType === "Credit" ? "Credit" : "Cash");
      setCartDiscountType(
        ord.orderDiscountType === "amount" ? "amount" : "percent"
      );
      setCartDiscountValue(
        (ord.orderDiscountValue ?? 0) > 0 ? String(ord.orderDiscountValue) : ""
      );
      setNotes(ord.notes ?? "");
      setAmountTendered("");
      setReference("");
      setFormError(null);
      setCart(paidLines);
      setHoldSuccess(`${ord.orderNumber} loaded back into Counter Cart.`);
      setTab("counter");
    } finally {
      setBusyHoldId(null);
    }
  };

  const handleRemoveHeldBill = async (ord: SalesOrder) => {
    setHeldFeedback(null);
    setBusyHoldId(ord.id);
    try {
      const res = await posRemoveHoldOrder(ord.id);
      setHeldFeedback({ ok: res.ok, message: res.message });
    } finally {
      setBusyHoldId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Counter POS & Instant Dispatch"
        description="Process walk-in counter sales with instant FEFO stock deduction & invoicing, manage held bills, or dispatch confirmed pickup orders."
        actions={
          <Tabs
            active={tab}
            onChange={(t) => {
              setFormError(null);
              setHeldFeedback(null);
              setCreditFeedback(null);
              setTab(t);
            }}
            tabs={[
              { id: "counter", label: "Counter Checkout" },
              {
                id: "held",
                label: "Held Bills",
                count: heldBills.length,
              },
              {
                id: "credit",
                label: "Credit Accounts",
                count: creditCustomersWithDue.length,
              },
            ]}
          />
        }
      />

      {orderCheckout && pickupTarget ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Items auto-selected from the order (read-only) */}
          <div className="lg:col-span-7">
            <Card>
              <CardHeader>
                <CardTitle>
                  Checking out order {pickupTarget.orderNumber}
                </CardTitle>
                <p className="text-xs text-slate-500">
                  {state.customers.find((c) => c.id === pickupTarget.customerId)
                    ?.name ?? "Customer"}{" "}
                  · items are loaded from the order. To change them, edit the
                  order in Sales &amp; Orders.
                </p>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {pickupTarget.items.map((it) => {
                  const prod = state.products.find((p) => p.id === it.productId);
                  const net =
                    it.quantity * it.unitPrice * (1 - (it.discountPct ?? 0) / 100);
                  return (
                    <div
                      key={it.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">
                          {prod ? productName(prod) : it.productId}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {it.quantity} {it.unit}
                          {it.quantity === 1 ? "" : "s"} ×{" "}
                          {formatCurrency(it.unitPrice)}
                          {(it.discountPct ?? 0) > 0
                            ? ` · ${it.discountPct}% off`
                            : ""}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {formatCurrency(net)}
                      </span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          {/* Totals + payment */}
          <div className="lg:col-span-5">
            <Card>
              <CardContent className="pt-4">
                <form
                  onSubmit={handleConfirmPickupDispatch}
                  className="space-y-4 text-xs"
                >
                  {formError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-800">
                      {formError}
                    </div>
                  )}
                  <div className="space-y-1 tabular-nums text-slate-600">
                    {(pickupTarget.discountAmount ?? 0) > 0 && (
                      <div className="flex justify-between">
                        <span>Discount</span>
                        <span>-{formatCurrency(pickupTarget.discountAmount ?? 0)}</span>
                      </div>
                    )}
                    {(pickupTarget.taxAmount ?? 0) > 0 && (
                      <div className="flex justify-between">
                        <span>Tax</span>
                        <span>{formatCurrency(pickupTarget.taxAmount ?? 0)}</span>
                      </div>
                    )}
                    {(pickupTarget.deliveryCharge ?? 0) > 0 && (
                      <div className="flex justify-between">
                        <span>Delivery charge</span>
                        <span>{formatCurrency(pickupTarget.deliveryCharge ?? 0)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>Order total</span>
                      <span>{formatCurrency(pickupTarget.totalAmount)}</span>
                    </div>
                    {pickupTarget.totalAmount > pickupDue && (
                      <div className="flex justify-between">
                        <span>Already paid</span>
                        <span>
                          -{formatCurrency(pickupTarget.totalAmount - pickupDue)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                      <span>Balance to collect</span>
                      <span>{formatCurrency(pickupDue)}</span>
                    </div>
                  </div>

                  {pickupTarget.paymentType === "Credit" && pickupDue > 0 && (
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={pickupPayCreditNow}
                        onChange={(e) => setPickupPayCreditNow(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#163b6b]"
                      />
                      <span>Customer is paying now (otherwise stays on credit)</span>
                    </label>
                  )}

                  {pickupNeedsPayment && (
                    <div className="space-y-3">
                      <div>
                        <Label>Payment Method</Label>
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
                          {pickupTendered !== "" && pickupTenderNum >= pickupDue && (
                            <p className="mt-1 font-semibold text-emerald-700">
                              Change: {formatCurrency(pickupTenderNum - pickupDue)}
                            </p>
                          )}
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

                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={Boolean(submitting)}
                      onClick={() => {
                        setPickupTarget(null);
                        setOrderCheckout(false);
                      }}
                    >
                      Back
                    </Button>
                    <Button
                      type="submit"
                      variant="emerald"
                      className="flex-1"
                      disabled={Boolean(submitting)}
                    >
                      {submitting
                        ? "Processing..."
                        : pickupNeedsPayment
                          ? `Collect ${formatCurrency(pickupDue)} & Complete`
                          : "Complete Order"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : tab === "counter" ? (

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
                      placeholder="Search SKU or beverage name (Enter to quick-add case)..."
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
                                <p className="font-semibold text-xs text-slate-900 break-words">
                                  {productName(prod)}
                                </p>
                              </div>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                                {prod.sku} · {prod.bottlesPerCase} ea/case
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

                {holdSuccess && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    <span>{holdSuccess}</span>
                    <button
                      type="button"
                      onClick={() => setTab("held")}
                      className="shrink-0 font-semibold underline cursor-pointer"
                    >
                      View Held Bills
                    </button>
                  </div>
                )}

                {checkoutSuccess && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    <span>{checkoutSuccess}</span>
                    <button
                      type="button"
                      onClick={() => setCheckoutSuccess(null)}
                      className="shrink-0 font-semibold underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div>
                  <Label>Assign to Route / Lorry</Label>
                  <Select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
                    <option value="">Counter sale (no route)</option>
                    {(state.routePlans ?? []).filter((rp) => rp.active).map((rp) => {
                      const lorry = state.vehicles.find((v) => v.id === rp.vehicleId)?.registrationNumber;
                      return (
                        <option key={rp.id} value={rp.id}>
                          {rp.name}{lorry ? ` · ${lorry}` : ""}
                        </option>
                      );
                    })}
                  </Select>
                  {routeId && (
                    <p className="mt-1 text-[11px] text-blue-700">
                      Not a bill: these items go on the lorry&apos;s load list in Van Stock. Press Load there to put them on the lorry. Sales are counted at End Day.
                    </p>
                  )}
                </div>

                <div>
                  <Label>Customer Account</Label>
                  <Select
                    value={customerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCustomerId(nextId);
                      const outletRoute = state.customers.find((c) => c.id === nextId)?.routeId;
                      if (outletRoute) setRouteId(outletRoute);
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
                    <option value="">{routeId ? "Route Customer (type name below)" : "Walk-In Counter Customer (Cash/Card)"}</option>
                    {selectableCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.paymentTerms})
                      </option>
                    ))}
                  </Select>
                  {!selectedCustomer && (
                    <Input
                      className="mt-1.5"
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Customer name (optional, printed on bill)"
                      maxLength={80}
                    />
                  )}
                  {selectedCustomer && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <p className="text-slate-500 tabular-nums">
                        Current Balance:{" "}
                        <strong
                          className={
                            selectedCustomer.outstandingBalance > 0
                              ? "text-amber-700"
                              : "text-slate-700"
                          }
                        >
                          {formatCurrency(selectedCustomer.outstandingBalance)}
                        </strong>
                      </p>
                      {selectedCustomer.outstandingBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => openSettleCreditModal(selectedCustomer.id)}
                          className="inline-flex items-center gap-1 font-semibold text-[#163b6b] hover:underline cursor-pointer"
                        >
                          <Wallet className="h-3 w-3" />
                          Settle Credit Due
                        </button>
                      )}
                    </div>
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
                              {line.prod ? productName(line.prod) : line.productId}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {line.unit} · {formatCurrency(line.unitPrice)} each
                              {line.discountPct > 0
                                ? ` · ${line.discountPct}% off`
                                : ""}
                              {line.freeBottles > 0 && (
                                <span className="ml-1.5 inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  +{line.freeBottles} free ea
                                </span>
                              )}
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

                        <div className="flex flex-wrap items-center justify-between gap-2">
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

                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <label className="flex items-center gap-1.5">
                              <span>Free (ea)</span>
                              <Input
                                type="number"
                                min={0}
                                step="1"
                                aria-label="Free bonus bottles"
                                value={line.freeBottles}
                                onChange={(e) =>
                                  updateCartLine(idx, {
                                    freeBottles: Math.max(
                                      0,
                                      Math.trunc(Number(e.target.value) || 0)
                                    ),
                                  })
                                }
                                className="h-7 w-16 text-right text-xs tabular-nums"
                              />
                            </label>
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
                  {cartSummary.totalFreeBottles > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Free Issue Bonus</span>
                      <span className="tabular-nums">
                        +{cartSummary.totalFreeBottles} ea (Free)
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

                {/* Payment Method (not needed for a lorry load) */}
                <div className={routeId ? "hidden" : "space-y-2.5"}>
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
                          <p className="text-[10px] text-slate-500">{liveChangeDue < 0 ? "Balance Due" : "Change Due"}</p>
                          <p
                            className={`text-sm font-bold tabular-nums ${
                              liveChangeDue < 0
                                ? "text-rose-600"
                                : "text-emerald-700"
                            }`}
                          >
                            {formatCurrency(Math.abs(liveChangeDue))}
                          </p>
                        </div>
                      </div>
                      {liveChangeDue < 0 && (
                        <p className="text-[11px] text-amber-700">
                          Part payment: the balance stays on the customer&apos;s account (registered customers only).
                        </p>
                      )}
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

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full h-11 text-xs sm:text-sm"
                    disabled={Boolean(submitting) || cart.length === 0}
                    onClick={handleHoldOrder}
                  >
                    <Clock className="h-4 w-4" />
                    {submitting === "hold"
                      ? "Saving Order..."
                      : "Save / Hold Order"}
                  </Button>
                  <Button
                    type="button"
                    variant="emerald"
                    className="w-full h-11 text-xs sm:text-sm"
                    disabled={Boolean(submitting) || cart.length === 0}
                    onClick={handleCheckout}
                  >
                    <PackageCheck className="h-4 w-4" />
                    {submitting === "checkout"
                      ? routeId ? "Adding..." : "Dispatching..."
                      : routeId ? "Add to Lorry Load List" : "Complete Sale & Dispatch"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : tab === "held" ? (
        <Card>
          <CardHeader className="border-b border-slate-100 pb-3">
            <div>
              <CardTitle>Held Counter Bills</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Temporarily saved counter carts with reserved FEFO stock. Resume
                any bill to continue billing or remove it to release reserved
                stock.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={heldSearch}
                onChange={(e) => setHeldSearch(e.target.value)}
                placeholder="Search held bill # or customer..."
                className="pl-9"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {heldFeedback && (
              <div
                className={`mx-5 mt-4 flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs font-medium ${
                  heldFeedback.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span>{heldFeedback.message}</span>
                <button
                  type="button"
                  onClick={() => setHeldFeedback(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
            {heldBills.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No held counter bills right now. Use &ldquo;Save / Hold Order&rdquo;
                in Counter Checkout to park a customer&apos;s bill here.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {heldBills.map((ord) => {
                  const cust = state.customers.find(
                    (c) => c.id === ord.customerId
                  );
                  const isBusy = busyHoldId === ord.id;
                  return (
                    <div
                      key={ord.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#163b6b]">
                            {ord.orderNumber}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {cust?.name ?? ord.customerId}
                          </span>
                          <StatusBadge status={ord.status} />
                          <StatusBadge status={ord.paymentType} />
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Saved: {formatDate(ord.orderDate)} ·{" "}
                          {ord.items
                            .map((i) => {
                              const p = state.products.find(
                                (x) => x.id === i.productId
                              );
                              if (i.unitPrice === 0 && i.unit === "Bottle") {
                                return `${i.quantity} free ea ${p ? productName(p) : ""}`;
                              }
                              return `${i.quantity} ${i.unit} ${p ? productName(p) : ""}`;
                            })
                            .join(", ")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <span className="text-sm font-bold text-slate-900 tabular-nums mr-1.5">
                          {formatCurrency(ord.totalAmount)}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          onClick={() => void handleRemoveHeldBill(ord)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {isBusy ? "Removing..." : "Remove"}
                        </Button>
                        <Button
                          size="sm"
                          variant="default"
                          disabled={isBusy}
                          onClick={() => void handleResumeHeldBill(ord)}
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                          Continue
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : tab === "credit" ? (
        <Card>
          <CardHeader className="border-b border-slate-100 pb-3">
            <div>
              <CardTitle>Credit Customer Receivables &amp; Counter Settlement</CardTitle>
              <p className="mt-0.5 text-xs text-slate-500">
                Collect full or partial payments from Credit customers directly
                at the counter and issue a payment receipt.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={creditSearch}
                onChange={(e) => setCreditSearch(e.target.value)}
                placeholder="Search customer, code, or invoice #..."
                className="pl-9"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {creditFeedback && (
              <div
                className={`mx-5 mt-4 flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                  creditFeedback.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span>{creditFeedback.message}</span>
                <button
                  type="button"
                  onClick={() => setCreditFeedback(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
            {creditCustomersWithDue.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No customers currently carry an outstanding credit balance.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {creditCustomersWithDue.map(({ customer, openInvoices }) => (
                  <div
                    key={customer.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#163b6b]">
                          {customer.code}
                        </span>
                        <span className="text-xs font-semibold text-slate-900">
                          {customer.name}
                        </span>
                        <StatusBadge status={customer.paymentTerms} />
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {(customer.creditBalance ?? 0) > 0
                          ? `Advance Credit Available: ${formatCurrency(customer.creditBalance ?? 0)} · `
                          : ""}
                        {`${openInvoices.length} open invoice${openInvoices.length === 1 ? "" : "s"}`}
                      </p>
                      {openInvoices.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {openInvoices.slice(0, 4).map((inv) => {
                            const invDue = Math.max(
                              0,
                              inv.totalAmount - inv.paidAmount
                            );
                            return (
                              <button
                                key={inv.id}
                                type="button"
                                onClick={() =>
                                  openSettleCreditModal(customer.id, inv.id)
                                }
                                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-[#163b6b] hover:bg-blue-50 cursor-pointer tabular-nums"
                                title={`Click to settle ${inv.invoiceNumber}`}
                              >
                                <span className="font-mono font-semibold">
                                  {inv.invoiceNumber}
                                </span>
                                : {formatCurrency(invDue)}
                              </button>
                            );
                          })}
                          {openInvoices.length > 4 && (
                            <span className="text-[10px] text-slate-400 self-center">
                              +{openInvoices.length - 4} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">
                          Balance Due
                        </p>
                        <p className="text-sm font-bold text-amber-700 tabular-nums">
                          {formatCurrency(customer.outstandingBalance)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="emerald"
                        onClick={() => openSettleCreditModal(customer.id)}
                      >
                        <Banknote className="h-3.5 w-3.5" />
                        Settle Credit Due
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* POS Credit Account Settlement Modal */}
      <Modal
        open={settleModalOpen}
        onClose={() => {
          if (settlingCredit) return;
          setSettleModalOpen(false);
        }}
        title={`Settle Credit Account${settleCustomer ? ` · ${settleCustomer.name}` : ""}`}
        description="Collect full or partial payment against a Credit customer's outstanding balance and generate a POS receipt."
      >
        <form onSubmit={handleSettleCreditSubmit} className="space-y-4 text-xs">
          {settleError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-800">
              {settleError}
            </div>
          )}

          {settleCustomer && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
              <div>
                <span className="text-slate-500 block">Outstanding Balance</span>
                <span className="text-sm font-bold text-amber-700">
                  {formatCurrency(settleCustomer.outstandingBalance)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Open Invoices</span>
                <span className="text-sm font-semibold text-slate-800">
                  {settleOpenInvoices.length}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Advance Credit</span>
                <span className="text-sm font-semibold text-emerald-700">
                  {formatCurrency(settleCustomer.creditBalance ?? 0)}
                </span>
              </div>
            </div>
          )}

          <div>
            <Label>Allocation Target</Label>
            <Select
              value={settleInvoiceId}
              onChange={(e) => {
                const nextInvId = e.target.value;
                setSettleInvoiceId(nextInvId);
                if (nextInvId === "AUTO_FIFO") {
                  setSettleAmount(
                    settleCustomer
                      ? String(Math.max(0, settleCustomer.outstandingBalance))
                      : ""
                  );
                } else {
                  const inv = settleOpenInvoices.find((i) => i.id === nextInvId);
                  if (inv) {
                    setSettleAmount(
                      String(Math.max(0, inv.totalAmount - inv.paidAmount))
                    );
                  }
                }
              }}
            >
              <option value="AUTO_FIFO">
                Auto-Allocate Oldest Invoices First (FIFO)
              </option>
              {settleOpenInvoices.map((inv) => {
                const due = Math.max(0, inv.totalAmount - inv.paidAmount);
                return (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} — Due {formatCurrency(due)} (
                    {formatDate(inv.issueDate)})
                  </option>
                );
              })}
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Payment Method *</Label>
              <Select
                value={settleMethod}
                onChange={(e) =>
                  setSettleMethod(e.target.value as PaymentMethod)
                }
              >
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
                <option value="Online Payment">Online Payment</option>
                <option
                  value="Customer Credit"
                  disabled={(settleCustomer?.creditBalance ?? 0) <= 0}
                >
                  Customer Credit (
                  {formatCurrency(settleCustomer?.creditBalance ?? 0)})
                </option>
              </Select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <Label className="mb-0">Amount Received (LKR) *</Label>
                {settleCustomer && settleCustomer.outstandingBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettleInvoiceId("AUTO_FIFO");
                      setSettleAmount(
                        String(settleCustomer.outstandingBalance)
                      );
                    }}
                    className="text-[11px] font-semibold text-[#163b6b] hover:underline cursor-pointer"
                  >
                    Full Balance
                  </button>
                )}
              </div>
              <Input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={settleAmount}
                onChange={(e) => setSettleAmount(e.target.value)}
              />
            </div>

            {settleMethod === "Cash" && (
              <div>
                <Label>Cash Tendered (LKR)</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={settleAmount || "Exact cash"}
                  value={settleTendered}
                  onChange={(e) => setSettleTendered(e.target.value)}
                />
                {settleTendered !== "" && (
                  <p className="mt-1 text-[11px] font-semibold text-emerald-700 tabular-nums">
                    Change Due: {formatCurrency(settleChangeDue)}
                  </p>
                )}
              </div>
            )}

            <div className={settleMethod === "Cash" ? "" : "sm:col-span-2"}>
              <Label>Reference / Cheque / Slip #</Label>
              <Input
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="e.g. Counter cash receipt or bank transfer ref"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              disabled={settlingCredit}
              onClick={() => setSettleModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="emerald"
              disabled={settlingCredit}
            >
              <Banknote className="h-3.5 w-3.5" />
              {settlingCredit ? "Settling..." : "Collect & Print Receipt"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable POS Bill / Invoice Modal */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => {
          if (submitting || exportingPdf) return;
          setReceiptError(null);
          setReceipt(null);
        }}
        title={
          receipt?.pendingCommit
            ? "POS Bill Preview"
            : `Invoice ${receipt?.invoiceData.refNumber ?? ""}`
        }
        size="2xl"
        printable
      >
        {receipt && (
          <div className="space-y-4 text-xs">
            {receiptError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 no-print">
                {receiptError}
              </div>
            )}

            <SamsonsInvoiceDocument data={receipt.invoiceData} />

            <div className="flex flex-wrap justify-end gap-2 pt-2 no-print">
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(submitting) || exportingPdf}
                onClick={() => {
                  setReceiptError(null);
                  setReceipt(null);
                }}
              >
                Close
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(submitting) || exportingPdf}
                onClick={() => void handleExportReceiptPdf()}
              >
                <Download className="h-4 w-4" />
                {exportingPdf ? "Exporting PDF..." : "Export PDF"}
              </Button>
              <Button
                type="button"
                variant="emerald"
                disabled={Boolean(submitting) || exportingPdf}
                onClick={() => void handlePrintReceipt()}
              >
                <Printer className="h-4 w-4" />
                {submitting === "checkout"
                  ? "Finalizing & Printing..."
                  : "Print Receipt"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
