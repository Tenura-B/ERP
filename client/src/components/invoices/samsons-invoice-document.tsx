"use client";

import * as React from "react";
import { Handshake, Mail, MapPin, Phone } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/utils";

export const SAMSONS_AGENCY_INFO = {
  brandTitle: "SAMSONS",
  brandSubtitle: "DISTRIBUTING AGENCY",
  tagline: "DELIVERING REFRESHMENT. BUILDING TRUST.",
  address: "45 1/2 Mile post , Padiyathalawa Road, Mahiyanganaya",
  phone: "TP 0552258658 / 0776746495",
  email: "samsondistributingagency@gmail.com",
  logoUrl: "/images/samsons logo.png",
  bank: {
    accountName: "Samsons Distributing Agency",
    accountNo: "123-456-789-0",
    bankName: "Hatton National Bank",
    branch: "Mahiyanganaya",
  },
  defaultNotes:
    "Please send proof of payment to samsondistributingagency@gmail.com. For additional information, contact our office.",
  softwareCredit: {
    name: "Chronodec IT",
    phone: "0762801192",
    email: "chronodec@gmail.com",
    website: "chronodec.com",
  },
};

export interface SamsonsInvoiceItem {
  description: string;
  sku?: string;
  quantityLabel: string;
  unitPrice: number;
  amount: number;
  discountPct?: number;
  isFreeIssue?: boolean;
}

export interface SamsonsInvoiceData {
  documentTitle?: string;
  refNumber: string;
  orderNumber?: string;
  issueDate: string;
  dueDate?: string;
  statusLabel?: string;
  billedTo: {
    name: string;
    address?: string;
    phone?: string;
    email?: string;
  };
  shipTo: {
    name: string;
    address?: string;
    phone?: string;
  };
  items: SamsonsInvoiceItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount?: number;
  taxLabel?: string;
  deliveryCharge?: number;
  creditNoteAmount?: number;
  paidAmount?: number;
  totalAmount: number;
  amountDue: number;
  finalRowLabel?: string;
  finalRowValue?: number;
  paymentMethod?: string;
  amountTendered?: number;
  changeDue?: number;
  reference?: string;
  salesRepName?: string;
  notes?: string;
}

function formatMoneyNumber(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

/**
 * Industry-grade Samsons Distributing Agency invoice / counter bill sheet
 * used identically for screen preview, browser print, and direct PDF export.
 */
export function SamsonsInvoiceDocument({
  data,
}: {
  data: SamsonsInvoiceData;
}) {
  const showDueHighlight = data.amountDue > 0 || !data.paymentMethod;
  const finalLabel =
    data.finalRowLabel ?? (showDueHighlight ? "Amount Due" : "Net Total");
  const finalValue =
    data.finalRowValue ?? (showDueHighlight ? data.amountDue : data.totalAmount);
  const showPaidRow =
    (data.paidAmount ?? 0) > 0 &&
    !data.finalRowLabel &&
    (data.amountDue > 0 || !data.paymentMethod);

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 shadow-xs print:rounded-none print:border-0 print:shadow-none">
      {/* Top Navy & Gold Header */}
      <div className="relative overflow-hidden bg-[#132f55] px-6 py-5 text-white">
        {/* Decorative diagonal gold & navy stripes matching Samsons brand template */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-25"
          style={{
            backgroundImage:
              "repeating-linear-gradient(-42deg, transparent 0px, transparent 18px, #c5a059 18px, #c5a059 22px, transparent 22px, transparent 34px)",
          }}
        />

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-stretch gap-3.5">
            <div className="w-1 shrink-0 rounded-full bg-[#c5a059]" />
            <div>
              <p className="text-2xl sm:text-3xl font-extrabold tracking-wide leading-none text-white">
                {SAMSONS_AGENCY_INFO.brandTitle}
              </p>
              <p className="mt-1.5 text-xs font-bold tracking-[0.16em] text-slate-100">
                {SAMSONS_AGENCY_INFO.brandSubtitle}
              </p>
              <p className="mt-1 text-[9px] font-medium tracking-[0.18em] text-slate-300">
                {SAMSONS_AGENCY_INFO.tagline}
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-2xl sm:text-3xl font-extrabold tracking-wider text-white">
              {data.documentTitle ?? "INVOICE"}
            </p>
            <p className="mt-0.5 text-xs font-medium text-slate-200">
              Ref No. <span className="font-mono font-semibold">{data.refNumber}</span>
            </p>
            {data.orderNumber && (
              <p className="text-[11px] text-slate-300">
                Order: <span className="font-mono">{data.orderNumber}</span>
              </p>
            )}
          </div>
        </div>

        <div className="relative z-10 mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-3 text-[11px] text-slate-200">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#c5a059]" />
              <span>{SAMSONS_AGENCY_INFO.address}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 shrink-0 text-[#c5a059]" />
              <span>{SAMSONS_AGENCY_INFO.phone}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#c5a059]" />
              <span>{SAMSONS_AGENCY_INFO.email}</span>
            </p>
          </div>

          <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right tabular-nums">
            <span className="text-slate-300 text-left">Invoice Date :</span>
            <span className="font-medium text-white">
              {formatDate(data.issueDate)}
            </span>
            {data.dueDate && (
              <>
                <span className="text-slate-300 text-left">Due Date :</span>
                <span className="font-medium text-white">
                  {formatDate(data.dueDate)}
                </span>
              </>
            )}
            {data.statusLabel && (
              <>
                <span className="text-slate-300 text-left">Status :</span>
                <span className="font-semibold text-[#e6c785]">
                  {data.statusLabel}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main White Body with Premium Typographic Watermark */}
      <div className="relative px-6 py-6 space-y-5 overflow-hidden">
        {/* Centered premium typographic watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center select-none"
        >
          <div className="-rotate-12 flex flex-col items-center text-center">
            <p className="text-6xl sm:text-7xl font-black tracking-[0.24em] text-[#132f55]/[0.075] leading-none">
              {SAMSONS_AGENCY_INFO.brandTitle}
            </p>
            <div className="my-2.5 h-0.5 w-48 bg-[#c5a059]/25" />
            <p className="text-xs sm:text-sm font-extrabold tracking-[0.38em] text-[#132f55]/[0.08]">
              {SAMSONS_AGENCY_INFO.brandSubtitle}
            </p>
            <p className="mt-1 text-[9px] font-semibold tracking-[0.28em] text-[#132f55]/[0.065]">
              {SAMSONS_AGENCY_INFO.tagline}
            </p>
          </div>
        </div>

        {/* Billed To & Ship To */}
        <div className="relative z-10 grid grid-cols-1 gap-6 sm:grid-cols-2 text-xs">
          <div>
            <p className="border-b border-[#132f55]/45 pb-1 text-sm font-bold text-[#132f55]">
              Billed To:
            </p>
            <div className="mt-2 space-y-0.5 text-slate-700">
              <p className="font-semibold text-slate-900">
                {data.billedTo.name}
              </p>
              {data.billedTo.address && <p>{data.billedTo.address}</p>}
              {data.billedTo.phone && <p>TP: {data.billedTo.phone}</p>}
              {data.billedTo.email && <p>Email: {data.billedTo.email}</p>}
            </div>
          </div>

          <div>
            <p className="border-b border-[#132f55]/45 pb-1 text-sm font-bold text-[#132f55]">
              Ship To:
            </p>
            <div className="mt-2 space-y-0.5 text-slate-700">
              <p className="font-semibold text-slate-900">{data.shipTo.name}</p>
              {data.shipTo.address && <p>{data.shipTo.address}</p>}
              {data.shipTo.phone && <p>TP: {data.shipTo.phone}</p>}
            </div>
          </div>
        </div>

        {/* Items & Attached Totals Table */}
        <div className="relative z-10 overflow-hidden rounded-sm border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#132f55] text-white text-[11px] font-semibold">
                <th className="w-12 px-3 py-2.5 text-center border-r border-white/15">
                  No.
                </th>
                <th className="px-3 py-2.5 text-left border-r border-white/15">
                  Description
                </th>
                <th className="px-3 py-2.5 text-center border-r border-white/15 whitespace-nowrap">
                  Quantity
                </th>
                <th className="px-3 py-2.5 text-right border-r border-white/15 whitespace-nowrap">
                  Unit Price (LKR)
                </th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">
                  Amount (LKR)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.items.map((item, idx) => (
                <tr
                  key={idx}
                  className={idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}
                >
                  <td className="px-3 py-2 text-center text-slate-600 tabular-nums border-r border-slate-200">
                    {idx + 1}
                  </td>
                  <td className="px-3 py-2 border-r border-slate-200">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-900">
                        {item.description}
                      </span>
                      {item.isFreeIssue && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          FREE ISSUE
                        </span>
                      )}
                    </div>
                    {(item.sku || (item.discountPct ?? 0) > 0) && (
                      <p className="text-[10px] text-slate-400">
                        {item.sku ? `SKU: ${item.sku}` : ""}
                        {item.sku && (item.discountPct ?? 0) > 0 ? " · " : ""}
                        {(item.discountPct ?? 0) > 0
                          ? `Disc: ${item.discountPct}%`
                          : ""}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center text-slate-700 border-r border-slate-200 whitespace-nowrap">
                    {item.quantityLabel}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-700 tabular-nums border-r border-slate-200 whitespace-nowrap">
                    {formatMoneyNumber(item.unitPrice)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatMoneyNumber(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-white">
                <td colSpan={3} rowSpan={8} className="align-top border-r border-slate-200" />
                <td className="px-3 py-1.5 text-center font-medium text-slate-600 border-r border-b border-slate-200">
                  Sub Total
                </td>
                <td className="px-3 py-1.5 text-right font-medium text-slate-800 tabular-nums border-b border-slate-200 whitespace-nowrap">
                  {formatMoneyNumber(data.subtotal)}
                </td>
              </tr>
              {data.discountAmount > 0 && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-slate-600 border-r border-b border-slate-200">
                    Discounts
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium text-rose-600 tabular-nums border-b border-slate-200 whitespace-nowrap">
                    -{formatMoneyNumber(data.discountAmount)}
                  </td>
                </tr>
              )}
              {(data.taxAmount ?? 0) > 0 && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-slate-600 border-r border-b border-slate-200">
                    {data.taxLabel ?? "Tax"}
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium text-slate-800 tabular-nums border-b border-slate-200 whitespace-nowrap">
                    {formatMoneyNumber(data.taxAmount ?? 0)}
                  </td>
                </tr>
              )}
              {(data.deliveryCharge ?? 0) > 0 && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-slate-600 border-r border-b border-slate-200">
                    Delivery
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium text-slate-800 tabular-nums border-b border-slate-200 whitespace-nowrap">
                    {formatMoneyNumber(data.deliveryCharge ?? 0)}
                  </td>
                </tr>
              )}
              {(data.creditNoteAmount ?? 0) > 0 && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-emerald-700 border-r border-b border-slate-200">
                    Credit Notes
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium text-emerald-700 tabular-nums border-b border-slate-200 whitespace-nowrap">
                    -{formatMoneyNumber(data.creditNoteAmount ?? 0)}
                  </td>
                </tr>
              )}
              {showPaidRow && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-emerald-700 border-r border-b border-slate-200">
                    Paid
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium text-emerald-700 tabular-nums border-b border-slate-200 whitespace-nowrap">
                    {formatMoneyNumber(data.paidAmount ?? 0)}
                  </td>
                </tr>
              )}
              <tr>
                <td className="bg-[#132f55] px-3 py-2 text-center font-bold text-white border-r border-slate-200 whitespace-nowrap">
                  {finalLabel}
                </td>
                <td className="bg-slate-100 px-3 py-2 text-right font-extrabold text-[#132f55] tabular-nums whitespace-nowrap">
                  {formatCurrency(finalValue)}
                </td>
              </tr>
              {data.amountTendered !== undefined && (
                <tr>
                  <td className="px-3 py-1.5 text-center font-medium text-slate-600 border-r border-t border-slate-200">
                    Cash / Change
                  </td>
                  <td className="px-3 py-1.5 text-right text-[11px] font-medium text-slate-700 tabular-nums border-t border-slate-200 whitespace-nowrap">
                    {formatMoneyNumber(data.amountTendered)} /{" "}
                    <span className="text-emerald-700 font-semibold">
                      {formatMoneyNumber(data.changeDue ?? 0)}
                    </span>
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>

        {/* Payment Info, Notes & Authorized Signature */}
        <div className="relative z-10 grid grid-cols-1 gap-6 sm:grid-cols-12 pt-1 text-xs">
          <div className="sm:col-span-7 space-y-4">
            <div>
              <p className="text-sm font-bold text-[#132f55]">Payment Info</p>
              <div className="mt-1.5 grid grid-cols-[95px_1fr] gap-y-0.5 text-[11px] text-slate-700">
                {data.paymentMethod && (
                  <>
                    <span className="font-medium text-slate-500">
                      Settlement :
                    </span>
                    <span className="font-semibold text-slate-900">
                      {data.paymentMethod}
                      {data.reference ? ` (Ref: ${data.reference})` : ""}
                    </span>
                  </>
                )}
                <span className="font-medium text-slate-500">Account Name :</span>
                <span>{SAMSONS_AGENCY_INFO.bank.accountName}</span>
                <span className="font-medium text-slate-500">Account No. :</span>
                <span className="font-mono">
                  {SAMSONS_AGENCY_INFO.bank.accountNo}
                </span>
                <span className="font-medium text-slate-500">Bank :</span>
                <span>{SAMSONS_AGENCY_INFO.bank.bankName}</span>
                <span className="font-medium text-slate-500">Branch :</span>
                <span>{SAMSONS_AGENCY_INFO.bank.branch}</span>
              </div>
            </div>

            <div>
              <p className="text-sm font-bold text-[#132f55]">Notes</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                {data.notes?.trim() || SAMSONS_AGENCY_INFO.defaultNotes}
              </p>
            </div>
          </div>

          <div className="sm:col-span-5 flex flex-col justify-end items-center sm:items-end pb-1">
            <div className="w-48 text-center">
              <p className="font-serif italic text-xl text-slate-700 tracking-wide select-none">
                {data.salesRepName ? data.salesRepName : "S. Fernando"}
              </p>
              <div className="mt-1 border-t border-slate-700 pt-1.5 text-[11px] font-medium text-slate-700">
                Authorized Signature
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Contact Strip & Navy/Gold Brand Accent Bar */}
      <div className="border-t border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-[11px] font-medium text-[#132f55]">
          <span className="inline-flex items-center gap-1.5">
            <Handshake className="h-3.5 w-3.5 text-[#132f55]" />
            Thank you for choosing Samsons Distributing Agency!
          </span>
          <span className="hidden sm:inline text-slate-300">|</span>
          <span className="inline-flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5 text-[#132f55]" />
            {SAMSONS_AGENCY_INFO.email}
          </span>
          <span className="hidden sm:inline text-slate-300">|</span>
          <span className="inline-flex items-center gap-1.5">
            <Phone className="h-3.5 w-3.5 text-[#132f55]" />
            {SAMSONS_AGENCY_INFO.phone}
          </span>
        </div>
        <div className="h-1.5 w-full bg-[#e6c785]" />
        <div className="bg-[#132f55] px-5 py-2 text-center text-[10px] font-medium tracking-wide text-slate-200">
          Software by{" "}
          <span className="font-semibold text-white">
            {SAMSONS_AGENCY_INFO.softwareCredit.name}
          </span>{" "}
          <span className="mx-1.5 text-[#c5a059]">·</span>{" "}
          {SAMSONS_AGENCY_INFO.softwareCredit.phone}{" "}
          <span className="mx-1.5 text-[#c5a059]">·</span>{" "}
          {SAMSONS_AGENCY_INFO.softwareCredit.email}{" "}
          <span className="mx-1.5 text-[#c5a059]">·</span>{" "}
          {SAMSONS_AGENCY_INFO.softwareCredit.website}
        </div>
      </div>
    </div>
  );
}
