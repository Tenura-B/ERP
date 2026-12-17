"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { formatDate } from "@/lib/utils";
import type { SamsonsInvoiceData } from "./samsons-invoice-document";
import { SAMSONS_AGENCY_INFO } from "./samsons-invoice-document";

/*
 * Print-only invoice for the Epson LQ-310 on "SFA NEW" continuous forms
 * (9.5in x 5.5in, tractor-fed). Layout mirrors the distributor's pre-existing
 * dot-matrix bill: plain monospace text, ruled item table, totals, signatures.
 * Rendered straight into <body> so nothing else from the page/modal prints;
 * see `.dm-print-root` rules in globals.css.
 */

function money(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function nowStamp(): string {
  return new Date().toLocaleString("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).replace(",", "");
}

const subscribeNoop = () => () => {};

export function DotMatrixInvoiceSheet({ data }: { data: SamsonsInvoiceData }) {
  // True only in the browser (false during SSR), without a setState-in-effect.
  const mounted = React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  if (!mounted) return null;

  const paidItems = data.items.filter((i) => !i.isFreeIssue);
  const freeItems = data.items.filter((i) => i.isFreeIssue);
  const gross = data.items.reduce((s, i) => s + i.amount, 0);
  const finalLabel =
    data.finalRowLabel ??
    (data.amountDue > 0 || !data.paymentMethod ? "Amount Due" : "Total Value of Supply");
  const finalValue =
    data.finalRowValue ??
    (data.amountDue > 0 || !data.paymentMethod ? data.amountDue : data.totalAmount);

  const row = (label: string, value: React.ReactNode) => (
    <>
      <span>{label}</span>
      <span>:</span>
      <span className="dm-val">{value}</span>
    </>
  );

  return createPortal(
    <div className="dm-print-root" aria-hidden="true">
      <div className="dm-sheet">
        <div className="dm-brand">
          <strong>{SAMSONS_AGENCY_INFO.brandTitle}</strong>
          <span>
            {SAMSONS_AGENCY_INFO.address} | {SAMSONS_AGENCY_INFO.phone}
          </span>
        </div>
        <div className="dm-title">{data.documentTitle ?? "Invoice"}</div>

        <div className="dm-head">
          <div className="dm-kv">
            {row("Date of Invoice", formatDate(data.issueDate))}
            {data.dueDate && row("Due Date", formatDate(data.dueDate))}
            {row("Sales Rep Name", data.salesRepName || "-")}
            {data.orderNumber && row("Order No", data.orderNumber)}
            {data.paymentMethod &&
              row(
                "Payment",
                `${data.paymentMethod}${data.reference ? ` (${data.reference})` : ""}`,
              )}
          </div>
          <div className="dm-kv">
            {row("Invoice No", data.refNumber)}
            {row("Outlet's Name", data.billedTo.name)}
            {data.billedTo.address && row("Address", data.billedTo.address)}
            {data.billedTo.phone && row("Telephone No", data.billedTo.phone)}
            {row("Print Date / Time", nowStamp())}
          </div>
        </div>

        <table className="dm-table">
          <thead>
            <tr>
              <th>No</th>
              <th>Product Code</th>
              <th>Product Name</th>
              <th>Qty</th>
              <th>Free</th>
              <th>Unit Price</th>
              <th>Total Amount</th>
              <th>Disc %</th>
              <th>Net Amount</th>
            </tr>
          </thead>
          <tbody>
            {[...paidItems, ...freeItems].map((item, idx) => (
              <tr key={idx}>
                <td className="c">{idx + 1}</td>
                <td>{item.sku ?? ""}</td>
                <td>{item.description}</td>
                <td className="c">{item.isFreeIssue ? "0" : item.quantityLabel}</td>
                <td className="c">{item.isFreeIssue ? item.quantityLabel : "0"}</td>
                <td className="r">{money(item.unitPrice)}</td>
                <td className="r">
                  {money(
                    (item.discountPct ?? 0) > 0 && (item.discountPct ?? 0) < 100
                      ? item.amount / (1 - (item.discountPct ?? 0) / 100)
                      : item.amount,
                  )}
                </td>
                <td className="r">{(item.discountPct ?? 0) > 0 ? item.discountPct : "0.00"}</td>
                <td className="r">{money(item.amount)}</td>
              </tr>
            ))}
            <tr className="dm-total">
              <td />
              <td />
              <td>TOTAL</td>
              <td colSpan={3} />
              <td />
              <td />
              <td className="r">{money(gross)}</td>
            </tr>
          </tbody>
        </table>

        <div className="dm-sum">
          {row("Gross Total", money(data.subtotal))}
          {data.discountAmount > 0 && row("Document Discount", money(data.discountAmount))}
          {(data.taxAmount ?? 0) > 0 && row(data.taxLabel ?? "Tax", money(data.taxAmount ?? 0))}
          {(data.deliveryCharge ?? 0) > 0 && row("Delivery", money(data.deliveryCharge ?? 0))}
          {(data.creditNoteAmount ?? 0) > 0 &&
            row("Credit Notes", money(data.creditNoteAmount ?? 0))}
          {(data.paidAmount ?? 0) > 0 && data.amountDue > 0 && row("Paid", money(data.paidAmount ?? 0))}
          {row(finalLabel, <strong>{money(finalValue)}</strong>)}
          {data.amountTendered !== undefined &&
            row("Cash / Change", `${money(data.amountTendered)} / ${money(data.changeDue ?? 0)}`)}
        </div>

        <div className="dm-sign">
          <span>Customer Signature ............................</span>
          <span>CSR Signature ............................</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
