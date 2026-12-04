import {
  SAMSONS_AGENCY_INFO,
  type SamsonsInvoiceData,
} from "@/components/invoices/samsons-invoice-document";
import { formatCurrency, formatDate } from "@/lib/utils";

function formatMoneyNumber(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a JPEG image (exact canvas pixel dimensions) into a single-page A4 PDF binary
 * without invoking window.print() or external runtime dependencies.
 */
function buildSinglePagePdfFromJpeg(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number
): Blob {
  const pageWidthPt = 595.28;
  const pageHeightPt = 841.89;
  const encoder = new TextEncoder();

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let bytePos = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    bytePos += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    bytePos += b.length;
  };
  const startObj = (id: number) => {
    offsets[id] = bytePos;
    pushStr(`${id} 0 obj\n`);
  };

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  startObj(2);
  pushStr("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const content = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

  const xrefOffset = bytePos;
  pushStr("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const combined = new Uint8Array(bytePos);
  let cursor = 0;
  for (const chunk of chunks) {
    combined.set(chunk, cursor);
    cursor += chunk.length;
  }
  return new Blob([combined], { type: "application/pdf" });
}

/**
 * Renders the Samsons Invoice directly into a clean A4 PDF file and downloads it
 * silently without triggering browser print dialogs.
 */
export async function downloadSamsonsInvoicePdf(
  data: SamsonsInvoiceData
): Promise<void> {
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Page background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Top Navy Header Banner
  const headerH = 310;
  ctx.fillStyle = "#132f55";
  ctx.fillRect(0, 0, W, headerH);

  // Diagonal Gold Accent Stripes on right side of header
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, headerH);
  ctx.clip();
  ctx.strokeStyle = "rgba(197, 160, 89, 0.25)";
  ctx.lineWidth = 7;
  for (let x = 580; x < W + 380; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, headerH + 20);
    ctx.lineTo(x + 280, -20);
    ctx.stroke();
  }
  ctx.restore();

  // Left Gold Accent Bar & Brand Title (clean typographic header without logo)
  const padX = 72;
  ctx.fillStyle = "#c5a059";
  ctx.fillRect(padX, 52, 6, 98);

  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 50px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(SAMSONS_AGENCY_INFO.brandTitle, padX + 24, 96);
  ctx.font = "700 21px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(SAMSONS_AGENCY_INFO.brandSubtitle, padX + 24, 126);
  ctx.font = "500 13px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(SAMSONS_AGENCY_INFO.tagline, padX + 24, 150);

  // Right Title & Reference
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 46px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(data.documentTitle ?? "INVOICE", W - padX, 96);
  ctx.font = "600 19px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(`Ref No. ${data.refNumber}`, W - padX, 130);
  if (data.orderNumber) {
    ctx.font = "500 16px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(`Order: ${data.orderNumber}`, W - padX, 154);
  }

  // Subtle header separator
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(padX, 184, W - padX * 2, 1.5);

  // Agency Contact Details (left)
  ctx.textAlign = "left";
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "500 16px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(SAMSONS_AGENCY_INFO.address, padX, 220);
  ctx.fillText(SAMSONS_AGENCY_INFO.phone, padX, 248);
  ctx.fillText(SAMSONS_AGENCY_INFO.email, padX, 276);

  // Dates (right)
  ctx.textAlign = "right";
  ctx.fillText(`Invoice Date : ${formatDate(data.issueDate)}`, W - padX, 220);
  if (data.dueDate) {
    ctx.fillText(`Due Date : ${formatDate(data.dueDate)}`, W - padX, 248);
  }
  if (data.statusLabel) {
    ctx.fillStyle = "#e6c785";
    ctx.font = "700 16px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(`Status : ${data.statusLabel}`, W - padX, 276);
  }

  // Premium Typographic Watermark on White Body
  ctx.save();
  ctx.translate(W / 2, 860);
  ctx.rotate(-0.2);
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(19, 47, 85, 0.075)";
  ctx.font = "900 124px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(SAMSONS_AGENCY_INFO.brandTitle, 0, -10);
  ctx.fillStyle = "rgba(197, 160, 89, 0.22)";
  ctx.fillRect(-190, 14, 380, 3);
  ctx.fillStyle = "rgba(19, 47, 85, 0.08)";
  ctx.font = "800 26px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(SAMSONS_AGENCY_INFO.brandSubtitle, 0, 52);
  ctx.fillStyle = "rgba(19, 47, 85, 0.06)";
  ctx.font = "600 15px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(SAMSONS_AGENCY_INFO.tagline, 0, 80);
  ctx.restore();

  // Billed To & Ship To Section
  ctx.textAlign = "left";
  const addrTop = 365;
  const colWidth = 500;
  const shipX = W - padX - colWidth;

  ctx.fillStyle = "#132f55";
  ctx.font = "700 22px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Billed To:", padX, addrTop);
  ctx.fillText("Ship To:", shipX, addrTop);

  ctx.fillStyle = "#132f55";
  ctx.fillRect(padX, addrTop + 10, colWidth, 1.5);
  ctx.fillRect(shipX, addrTop + 10, colWidth, 1.5);

  ctx.fillStyle = "#0f172a";
  ctx.font = "600 18px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(fitText(ctx, data.billedTo.name, colWidth), padX, addrTop + 40);
  ctx.fillText(fitText(ctx, data.shipTo.name, colWidth), shipX, addrTop + 40);

  ctx.fillStyle = "#334155";
  ctx.font = "400 16px system-ui, -apple-system, Segoe UI, sans-serif";
  let billY = addrTop + 66;
  if (data.billedTo.address) {
    for (const line of wrapText(ctx, data.billedTo.address, colWidth, 2)) {
      ctx.fillText(line, padX, billY);
      billY += 22;
    }
  }
  if (data.billedTo.phone) {
    ctx.fillText(`TP: ${data.billedTo.phone}`, padX, billY);
    billY += 22;
  }
  if (data.billedTo.email) {
    ctx.fillText(`Email: ${data.billedTo.email}`, padX, billY);
  }

  let shipY = addrTop + 66;
  if (data.shipTo.address) {
    for (const line of wrapText(ctx, data.shipTo.address, colWidth, 2)) {
      ctx.fillText(line, shipX, shipY);
      shipY += 22;
    }
  }
  if (data.shipTo.phone) {
    ctx.fillText(`TP: ${data.shipTo.phone}`, shipX, shipY);
  }

  // Items Table
  const tableTop = 530;
  const tableW = W - padX * 2;
  const colWidths = [74, 476, 170, 188, 188]; // sum = 1096 = 1240 - 144
  const colX: number[] = [];
  let accX = padX;
  for (const cw of colWidths) {
    colX.push(accX);
    accX += cw;
  }

  const thH = 44;
  ctx.fillStyle = "#132f55";
  ctx.fillRect(padX, tableTop, tableW, thH);

  ctx.fillStyle = "#ffffff";
  ctx.font = "600 17px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("No.", colX[0] + colWidths[0] / 2, tableTop + 28);
  ctx.textAlign = "left";
  ctx.fillText("Description", colX[1] + 16, tableTop + 28);
  ctx.textAlign = "center";
  ctx.fillText("Quantity", colX[2] + colWidths[2] / 2, tableTop + 28);
  ctx.textAlign = "right";
  ctx.fillText("Unit Price (LKR)", colX[3] + colWidths[3] - 16, tableTop + 28);
  ctx.fillText("Amount (LKR)", colX[4] + colWidths[4] - 16, tableTop + 28);

  // Build summary rows first so we know exact space available
  const summaryRows: { label: string; value: string; highlight?: boolean; tone?: string }[] = [
    { label: "Sub Total", value: formatMoneyNumber(data.subtotal) },
  ];
  if (data.discountAmount > 0) {
    summaryRows.push({
      label: "Discounts",
      value: `-${formatMoneyNumber(data.discountAmount)}`,
      tone: "#dc2626",
    });
  }
  if ((data.taxAmount ?? 0) > 0) {
    summaryRows.push({
      label: data.taxLabel ?? "Tax",
      value: formatMoneyNumber(data.taxAmount ?? 0),
    });
  }
  if ((data.deliveryCharge ?? 0) > 0) {
    summaryRows.push({
      label: "Delivery",
      value: formatMoneyNumber(data.deliveryCharge ?? 0),
    });
  }
  if ((data.creditNoteAmount ?? 0) > 0) {
    summaryRows.push({
      label: "Credit Notes",
      value: `-${formatMoneyNumber(data.creditNoteAmount ?? 0)}`,
      tone: "#047857",
    });
  }
  const showDueHighlight = data.amountDue > 0 || !data.paymentMethod;
  const showPaidRow =
    (data.paidAmount ?? 0) > 0 &&
    !data.finalRowLabel &&
    (data.amountDue > 0 || !data.paymentMethod);
  if (showPaidRow) {
    summaryRows.push({
      label: "Paid",
      value: formatMoneyNumber(data.paidAmount ?? 0),
      tone: "#047857",
    });
  }
  summaryRows.push({
    label:
      data.finalRowLabel ?? (showDueHighlight ? "Amount Due" : "Net Total"),
    value: formatCurrency(
      data.finalRowValue ??
        (showDueHighlight ? data.amountDue : data.totalAmount)
    ),
    highlight: true,
  });
  if (data.amountTendered !== undefined) {
    summaryRows.push({
      label: "Cash / Change",
      value: `${formatMoneyNumber(data.amountTendered)} / ${formatMoneyNumber(data.changeDue ?? 0)}`,
    });
  }

  const maxTableEnd = 1310;
  const sumRowH = 40;
  const maxItemsSpace = maxTableEnd - (tableTop + thH) - summaryRows.length * sumRowH;
  const rowH = Math.min(48, Math.max(28, Math.floor(maxItemsSpace / Math.max(1, data.items.length))));

  let y = tableTop + thH;
  for (let i = 0; i < data.items.length; i++) {
    const item = data.items[i];
    if (y + rowH > maxTableEnd - summaryRows.length * sumRowH) break;

    ctx.fillStyle = i % 2 === 1 ? "#f4f6f9" : "#ffffff";
    ctx.fillRect(padX, y, tableW, rowH);

    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, y, tableW, rowH);

    const textY = y + Math.round(rowH * 0.62);
    ctx.fillStyle = "#334155";
    ctx.font = "500 16px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(i + 1), colX[0] + colWidths[0] / 2, textY);

    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    const descLabel = item.isFreeIssue
      ? `${item.description} [FREE]`
      : item.description;
    ctx.fillText(
      fitText(ctx, descLabel, colWidths[1] - 24),
      colX[1] + 16,
      textY
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#334155";
    ctx.fillText(
      fitText(ctx, item.quantityLabel, colWidths[2] - 16),
      colX[2] + colWidths[2] / 2,
      textY
    );

    ctx.textAlign = "right";
    ctx.fillText(
      formatMoneyNumber(item.unitPrice),
      colX[3] + colWidths[3] - 16,
      textY
    );

    ctx.fillStyle = "#0f172a";
    ctx.font = "600 16px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(
      formatMoneyNumber(item.amount),
      colX[4] + colWidths[4] - 16,
      textY
    );

    // Vertical column separators inside row
    ctx.strokeStyle = "#e2e8f0";
    for (let c = 1; c < colX.length; c++) {
      ctx.beginPath();
      ctx.moveTo(colX[c], y);
      ctx.lineTo(colX[c], y + rowH);
      ctx.stroke();
    }

    y += rowH;
  }

  // Vertical dividers inside header too
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  for (let c = 1; c < colX.length; c++) {
    ctx.beginPath();
    ctx.moveTo(colX[c], tableTop);
    ctx.lineTo(colX[c], tableTop + thH);
    ctx.stroke();
  }

  // Totals rows under columns 4 & 5
  const sumX = colX[3];
  for (const row of summaryRows) {
    if (row.highlight) {
      ctx.fillStyle = "#132f55";
      ctx.fillRect(sumX, y, colWidths[3], sumRowH);
      ctx.fillStyle = "#eef2f7";
      ctx.fillRect(colX[4], y, colWidths[4], sumRowH);

      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 17px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(row.label, sumX + colWidths[3] / 2, y + 26);

      ctx.textAlign = "right";
      ctx.fillStyle = "#132f55";
      ctx.font = "800 18px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(row.value, colX[4] + colWidths[4] - 16, y + 26);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(sumX, y, colWidths[3] + colWidths[4], sumRowH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.strokeRect(sumX, y, colWidths[3] + colWidths[4], sumRowH);
      ctx.beginPath();
      ctx.moveTo(colX[4], y);
      ctx.lineTo(colX[4], y + sumRowH);
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#475569";
      ctx.font = "500 16px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(row.label, sumX + colWidths[3] / 2, y + 26);

      ctx.textAlign = "right";
      ctx.fillStyle = row.tone ?? "#0f172a";
      ctx.font = "600 16px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(row.value, colX[4] + colWidths[4] - 16, y + 26);
    }
    y += sumRowH;
  }

  // Payment Info, Notes & Authorized Signature
  const bottomSectionY = 1350;
  ctx.textAlign = "left";
  ctx.fillStyle = "#132f55";
  ctx.font = "700 20px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Payment Info", padX, bottomSectionY);

  let py = bottomSectionY + 30;
  ctx.font = "400 15px system-ui, -apple-system, Segoe UI, sans-serif";
  const infoLines: [string, string][] = [];
  if (data.paymentMethod) {
    infoLines.push([
      "Settlement",
      data.reference
        ? `${data.paymentMethod} (${data.reference})`
        : data.paymentMethod,
    ]);
  }
  infoLines.push(
    ["Account Name", SAMSONS_AGENCY_INFO.bank.accountName],
    ["Account No.", SAMSONS_AGENCY_INFO.bank.accountNo],
    ["Bank", SAMSONS_AGENCY_INFO.bank.bankName],
    ["Branch", SAMSONS_AGENCY_INFO.bank.branch]
  );

  for (const [label, val] of infoLines) {
    ctx.fillStyle = "#475569";
    ctx.fillText(label, padX, py);
    ctx.fillStyle = "#0f172a";
    ctx.fillText(`:  ${val}`, padX + 125, py);
    py += 23;
  }

  // Notes
  const notesY = py + 18;
  ctx.fillStyle = "#132f55";
  ctx.font = "700 19px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Notes", padX, notesY);
  ctx.fillStyle = "#475569";
  ctx.font = "400 15px system-ui, -apple-system, Segoe UI, sans-serif";
  let ny = notesY + 26;
  const noteText = data.notes?.trim() || SAMSONS_AGENCY_INFO.defaultNotes;
  for (const line of wrapText(ctx, noteText, 640, 3)) {
    ctx.fillText(line, padX, ny);
    ny += 21;
  }

  // Authorized Signature (Right)
  const sigCenterX = W - padX - 150;
  const sigLineY = 1525;
  ctx.textAlign = "center";
  ctx.fillStyle = "#334155";
  ctx.font = "italic 28px Georgia, serif";
  ctx.fillText(data.salesRepName || "S. Fernando", sigCenterX, sigLineY - 14);
  ctx.fillStyle = "#334155";
  ctx.fillRect(sigCenterX - 125, sigLineY, 250, 2);
  ctx.font = "600 16px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Authorized Signature", sigCenterX, sigLineY + 26);

  // Footer Contact Line
  const footerLineY = 1626;
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(padX, footerLineY, W - padX * 2, 1.5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#132f55";
  ctx.font = "600 15px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(
    `Thank you for choosing Samsons Distributing Agency!   |   ${SAMSONS_AGENCY_INFO.email}   |   ${SAMSONS_AGENCY_INFO.phone}`,
    W / 2,
    footerLineY + 34
  );

  // Gold + Navy Bottom Brand Stripe with Chronodec IT attribution
  ctx.fillStyle = "#e6c785";
  ctx.fillRect(0, 1686, W, 10);
  ctx.fillStyle = "#132f55";
  ctx.fillRect(0, 1696, W, H - 1696);
  ctx.textAlign = "center";
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "500 14px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(
    `Software by ${SAMSONS_AGENCY_INFO.softwareCredit.name}   ·   ${SAMSONS_AGENCY_INFO.softwareCredit.phone}   ·   ${SAMSONS_AGENCY_INFO.softwareCredit.email}   ·   ${SAMSONS_AGENCY_INFO.softwareCredit.website}`,
    W / 2,
    1731
  );

  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.94);
  const base64 = jpegDataUrl.split(",")[1] ?? "";
  const jpegBytes = base64ToBytes(base64);
  const pdfBlob = buildSinglePagePdfFromJpeg(jpegBytes, W, H);

  const safeRef = (data.refNumber || "Invoice").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `SAMSONS-${safeRef}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
