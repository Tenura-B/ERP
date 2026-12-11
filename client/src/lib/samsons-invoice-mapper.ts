import type { SamsonsInvoiceData } from "@/components/invoices/samsons-invoice-document";
import { formatDate } from "@/lib/utils";
import type {
  Customer,
  CustomerPayment,
  Product,
  SalesInvoice,
  SalesOrder,
} from "@/types/erp";

function qtyLabel(quantity: number, unit: string) {
  return `${quantity} ${unit}${quantity === 1 ? "" : "s"}`;
}

function mapOrderItemsToDocItems(
  items: SalesInvoice["items"],
  products: Product[]
): SamsonsInvoiceData["items"] {
  const mapped = items.map((item) => {
    const prod = products.find((p) => p.id === item.productId);
    return {
      productId: item.productId,
      free: item.unitPrice === 0,
      freeLabel: qtyLabel(item.quantity, item.unit),
      doc: {
        description: item.productNameSnapshot ?? prod?.name ?? item.productId,
        sku: item.productSkuSnapshot ?? prod?.sku,
        quantityLabel: qtyLabel(item.quantity, item.unit),
        unitPrice: item.unitPrice,
        amount:
          item.quantity * item.unitPrice * (1 - (item.discountPct ?? 0) / 100),
        discountPct: item.discountPct,
        isFreeIssue: item.unitPrice === 0,
      } as SamsonsInvoiceData["items"][number],
    };
  });

  // Free bottles print inside the product's own line, e.g. "Coca-Cola 1.5L (+6 Bottles free)",
  // instead of a separate FREE ISSUE row. A free line with no matching paid line stays as-is.
  const result: SamsonsInvoiceData["items"] = [];
  const paidRowByProduct = new Map<string, SamsonsInvoiceData["items"][number]>();
  for (const m of mapped) {
    if (!m.free) {
      result.push(m.doc);
      if (!paidRowByProduct.has(m.productId)) paidRowByProduct.set(m.productId, m.doc);
    }
  }
  for (const m of mapped) {
    if (!m.free) continue;
    const paid = paidRowByProduct.get(m.productId);
    if (paid) {
      paid.description = `${paid.description} (+${m.freeLabel} free)`;
    } else {
      result.push(m.doc);
    }
  }
  return result;
}

/** Builds Samsons invoice document data from a finalized SalesInvoice. */
export function buildInvoiceDocData({
  invoice,
  order,
  customer,
  products,
}: {
  invoice: SalesInvoice;
  order?: SalesOrder;
  customer?: Customer;
  products: Product[];
}): SamsonsInvoiceData {
  const customerName =
    invoice.customerNameSnapshot ?? customer?.name ?? invoice.customerId;
  const billingAddress =
    invoice.customerBillingAddressSnapshot ??
    customer?.billingAddress ??
    undefined;
  const phone = invoice.customerPhoneSnapshot ?? customer?.phone ?? undefined;

  return {
    documentTitle: "INVOICE",
    refNumber: invoice.invoiceNumber,
    orderNumber: order?.orderNumber,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    statusLabel: invoice.status,
    billedTo: {
      name: customerName,
      address: billingAddress,
      phone,
      email: customer?.email || undefined,
    },
    shipTo: {
      name: customerName,
      address:
        order?.deliveryAddressSnapshot ??
        customer?.deliveryAddress ??
        billingAddress,
      phone,
    },
    items: mapOrderItemsToDocItems(invoice.items, products),
    subtotal: invoice.subtotal,
    discountAmount: invoice.discountAmount,
    taxAmount: invoice.taxAmount ?? 0,
    deliveryCharge: invoice.deliveryCharge ?? 0,
    creditNoteAmount: invoice.creditNoteAmount,
    paidAmount: invoice.paidAmount,
    totalAmount: invoice.totalAmount,
    amountDue: Math.max(0, invoice.totalAmount - invoice.paidAmount),
    salesRepName: invoice.salesRepName ?? undefined,
    notes: invoice.notes ?? undefined,
  };
}

/**
 * Builds Samsons bill preview data for a SalesOrder or Quotation:
 * uses the linked SalesInvoice directly if already billed, otherwise formats
 * a clean Quotation or Proforma/Order Bill sheet.
 */
export function buildOrderDocData({
  order,
  invoice,
  customer,
  products,
}: {
  order: SalesOrder;
  invoice?: SalesInvoice;
  customer?: Customer;
  products: Product[];
}): SamsonsInvoiceData {
  if (invoice) {
    return buildInvoiceDocData({ invoice, order, customer, products });
  }

  const grossSubtotal = order.items.reduce(
    (sum, it) => sum + it.quantity * it.unitPrice,
    0
  );
  const advancePaid = Math.max(0, order.advancePaymentAmount ?? 0);
  const amountDue = Math.max(0, order.totalAmount - advancePaid);
  const customerName = customer?.name ?? order.customerId;
  const billingAddr =
    order.billingAddressSnapshot ?? customer?.billingAddress ?? undefined;
  const deliveryAddr =
    order.deliveryAddressSnapshot ??
    customer?.deliveryAddress ??
    billingAddr;

  return {
    documentTitle:
      order.orderType === "Quotation" ? "QUOTATION" : "ORDER BILL",
    refNumber: order.orderNumber,
    issueDate: order.orderDate,
    dueDate: order.deliveryDate,
    statusLabel: order.status,
    billedTo: {
      name: customerName,
      address: billingAddr,
      phone: customer?.phone || undefined,
      email: customer?.email || undefined,
    },
    shipTo: {
      name: customerName,
      address: deliveryAddr,
      phone: customer?.phone || undefined,
    },
    items: mapOrderItemsToDocItems(order.items, products),
    subtotal: grossSubtotal,
    discountAmount: order.discountAmount ?? 0,
    taxAmount: order.taxAmount ?? 0,
    deliveryCharge: order.deliveryCharge ?? 0,
    paidAmount: advancePaid,
    totalAmount: order.totalAmount,
    amountDue,
    paymentMethod: order.paymentType,
    finalRowLabel:
      order.orderType === "Quotation" ? "Quoted Total" : "Amount Due",
    finalRowValue:
      order.orderType === "Quotation" ? order.totalAmount : amountDue,
    salesRepName: order.salesRepName ?? undefined,
    notes: order.notes ?? undefined,
  };
}

/** Builds Samsons payment/refund receipt sheet data from a CustomerPayment. */
export function buildPaymentReceiptDocData({
  payment,
  customer,
  invoices,
}: {
  payment: CustomerPayment;
  customer?: Customer;
  invoices: SalesInvoice[];
}): SamsonsInvoiceData {
  const isRefund = payment.type === "Refund";
  const customerName = customer?.name ?? payment.customerId;
  const items: SamsonsInvoiceData["items"] =
    payment.allocations.length > 0
      ? payment.allocations.map((alloc) => {
          const inv = invoices.find((i) => i.id === alloc.invoiceId);
          const invRef = inv?.invoiceNumber ?? alloc.invoiceId;
          const dateNote = inv ? ` (Issued ${formatDate(inv.issueDate)})` : "";
          return {
            description: `${isRefund ? "Refund" : "Invoice Settlement"} — ${invRef}${dateNote}`,
            sku: inv?.invoiceNumber,
            quantityLabel: "1 Allocation",
            unitPrice: alloc.amount,
            amount: alloc.amount,
          };
        })
      : [
          {
            description: isRefund
              ? "Customer Credit / Overpayment Refund"
              : "On-Account Customer Advance Receipt",
            quantityLabel: "1 Entry",
            unitPrice: payment.amount,
            amount: payment.amount,
          },
        ];

  return {
    documentTitle: isRefund ? "REFUND RECEIPT" : "PAYMENT RECEIPT",
    refNumber: payment.receiptNumber,
    issueDate: payment.date,
    statusLabel: payment.status ?? "Posted",
    billedTo: {
      name: customerName,
      address: customer?.billingAddress || undefined,
      phone: customer?.phone || undefined,
      email: customer?.email || undefined,
    },
    shipTo: {
      name: customerName,
      address: customer?.deliveryAddress || customer?.billingAddress || undefined,
      phone: customer?.phone || undefined,
    },
    items,
    subtotal: payment.amount,
    discountAmount: 0,
    paidAmount: payment.amount,
    totalAmount: payment.amount,
    amountDue: 0,
    finalRowLabel: isRefund ? "Total Refunded" : "Total Paid",
    finalRowValue: payment.amount,
    paymentMethod: payment.method,
    reference: payment.reference,
    salesRepName: payment.collectedBy || undefined,
    notes:
      payment.status === "Reversed" && payment.reversalReason
        ? `REVERSED (${payment.reversedBy ?? "Admin"}): ${payment.reversalReason}`
        : undefined,
  };
}
