import { givenInExchange, returnType, splitCases, splitLabel } from "@/lib/van-sales-helpers";
import type { ErpState, Product, RouteTrip } from "@/types/erp";
import { formatCurrency, formatNumber } from "@/lib/utils";

/**
 * Printable End of Day sales report for one settled lorry trip:
 * product-wise stock & sales (with variant), returns, profit, credit/cheques,
 * expenses and the cash balance sheet. Opens in a new window and prints.
 */

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const money = (n: number) => esc(formatCurrency(n || 0));

function name(p?: Product) {
  if (!p) return "Product";
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

/** "3 cs + 4 ea" */
function qty(bottles: number, p?: Product) {
  const bpc = Math.max(1, p?.bottlesPerCase ?? 1);
  if (!bottles) return "—";
  const cs = Math.floor(bottles / bpc);
  const ea = bottles % bpc;
  if (bpc === 1) return `${formatNumber(bottles)} ea`;
  return ea ? (cs ? `${cs} cs + ${ea} ea` : `${ea} ea`) : `${cs} cs`;
}


function dateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? esc(iso) : esc(d.toLocaleString());
}

function list(title: string, rows: [string, string, number][], empty: string) {
  const total = rows.reduce((s, r) => s + r[2], 0);
  return `
    <table class="t">
      <thead><tr><th colspan="2">${esc(title)}</th><th class="r">${rows.length ? money(total) : ""}</th></tr></thead>
      <tbody>
        ${rows.length ? rows.map(([a, b, n]) => `<tr><td>${esc(a)}</td><td class="muted">${esc(b)}</td><td class="r">${money(n)}</td></tr>`).join("") : `<tr><td colspan="3" class="muted">${esc(empty)}</td></tr>`}
      </tbody>
    </table>`;
}

export function buildEndDayReportHtml(trip: RouteTrip, state: ErpState, printedBy?: string): string {
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const sm = trip.summary;
  const sheet = trip.daySheet ?? null;

  // What was actually sold, per product, from the trip's sale lines (bottles + value).
  const soldLines = new Map<string, { bottles: number; value: number }>();
  for (const o of state.orders) {
    if (o.tripId !== trip.id || o.orderType !== "Sales Order" || o.status === "Cancelled") continue;
    for (const it of o.items) {
      const g = soldLines.get(it.productId) ?? { bottles: 0, value: 0 };
      g.bottles += it.quantity * (it.bottlesPerUnit ?? 1);
      g.value += it.lineTotal ?? it.quantity * it.unitPrice;
      soldLines.set(it.productId, g);
    }
  }

  // Stock movement per product on the lorry.
  type Row = { pid: string; opening: number; loaded: number; returnsIn: number; left: number; damaged: number };
  const stock = new Map<string, Row>();
  for (const r of trip.stock) {
    const g = stock.get(r.productId) ?? { pid: r.productId, opening: 0, loaded: 0, returnsIn: 0, left: 0, damaged: 0 };
    const opening = r.openingBottles ?? 0;
    g.opening += opening;
    g.loaded += Math.max(0, r.loadedBottles - opening);
    g.returnsIn += r.returnGoodBottles + r.returnDamagedBottles;
    g.left += r.countedGoodBottles;
    g.damaged += r.damagedOnVanBottles ?? 0;
    stock.set(r.productId, g);
  }
  for (const pid of soldLines.keys()) if (!stock.has(pid)) stock.set(pid, { pid, opening: 0, loaded: 0, returnsIn: 0, left: 0, damaged: 0 });

  const rows = Array.from(stock.values())
    .map((g) => {
      const p = productById.get(g.pid);
      const sale = soldLines.get(g.pid);
      const sold = sale ? sale.bottles : Math.max(0, g.opening + g.loaded - g.left - g.damaged);
      return { ...g, p, sold, value: sale?.value ?? 0 };
    })
    .sort((a, b) => name(a.p).localeCompare(name(b.p)));

  const totalOf = (f: (r: (typeof rows)[number]) => number) => splitCases(rows.map((r) => ({ bottles: f(r), bottlesPerCase: r.p?.bottlesPerCase })));
  const totalText = (f: (r: (typeof rows)[number]) => number) => esc(splitLabel(totalOf(f)));
  const soldTotal = totalOf((r) => r.sold);
  const salesTotal = rows.reduce((s, r) => s + r.value, 0);

  const tripsTable = (trip.loads ?? []).length
    ? `<h2>Trips</h2>
    <table class="t">
      <thead><tr><th>Trip</th><th>Loaded at</th><th>Stock loaded</th><th class="r">Total</th></tr></thead>
      <tbody>${(trip.loads ?? [])
        .map((l) => {
          const byProduct = new Map<string, number>();
          for (const it of l.items) byProduct.set(it.productId, (byProduct.get(it.productId) ?? 0) + it.bottles);
          const lines = Array.from(byProduct.entries());
          const total = splitLabel(splitCases(lines.map(([pid, bottles]) => ({ bottles, bottlesPerCase: productById.get(pid)?.bottlesPerCase }))));
          return `<tr><td>Trip ${l.loadNumber}</td><td>${dateTime(l.loadedAt)}</td><td>${lines
            .map(([pid, b]) => `${esc(name(productById.get(pid)))} ${qty(b, productById.get(pid))}`)
            .join(", ")}</td><td class="r">${esc(total)}</td></tr>`;
        })
        .join("")}</tbody>
    </table>`
    : "";

  const productTable = `
    <table class="t grid">
      <thead>
        <tr>
          <th>#</th><th>Product / Variant</th><th>SKU</th>
          <th class="r">Opening</th><th class="r">Loaded</th><th class="r">Returns in</th>
          <th class="r">Left on lorry</th><th class="r">Damaged</th>
          <th class="r">Sold (cs)</th><th class="r">Sold (ea)</th><th class="r">Sales value</th>
        </tr>
      </thead>
      <tbody>
        ${rows.length === 0 ? `<tr><td colspan="11" class="muted">No stock on this trip.</td></tr>` : rows
          .map(
            (r, i) => `<tr>
              <td>${i + 1}</td>
              <td><b>${esc(name(r.p))}</b><div class="muted small">${esc(r.p?.bottlesPerCase ?? 1)} ea / case</div></td>
              <td class="muted">${esc(r.p?.sku ?? "")}</td>
              <td class="r">${esc(qty(r.opening, r.p))}</td>
              <td class="r">${esc(qty(r.loaded, r.p))}</td>
              <td class="r">${esc(qty(r.returnsIn, r.p))}</td>
              <td class="r">${esc(qty(r.left, r.p))}</td>
              <td class="r">${esc(qty(r.damaged, r.p))}</td>
              <td class="r"><b>${formatNumber(splitCases([{ bottles: r.sold, bottlesPerCase: r.p?.bottlesPerCase }]).cs)}</b></td>
              <td class="r"><b>${formatNumber(splitCases([{ bottles: r.sold, bottlesPerCase: r.p?.bottlesPerCase }]).ea)}</b></td>
              <td class="r">${money(r.value)}</td>
            </tr>`
          )
          .join("")}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3">TOTAL</td>
          <td class="r">${totalText((r) => r.opening)}</td><td class="r">${totalText((r) => r.loaded)}</td><td class="r">${totalText((r) => r.returnsIn)}</td>
          <td class="r">${totalText((r) => r.left)}</td><td class="r">${totalText((r) => r.damaged)}</td>
          <td class="r">${formatNumber(soldTotal.cs)}</td><td class="r">${formatNumber(soldTotal.ea)}</td><td class="r">${money(salesTotal)}</td>
        </tr>
      </tfoot>
    </table>`;

  // Market returns taken back on the route.
  const returns = state.returns.filter((r) => r.tripId === trip.id);
  const priceCash = returns.reduce((s, r) => s + (r.priceDiffPaid === "Cash" ? r.priceDifference ?? 0 : 0), 0);
  const returnsTable = `
    <table class="t grid">
      <thead><tr><th>Return #</th><th>Outlet</th><th>Product / Variant</th><th class="r">Qty</th><th>Condition</th><th>Settled as</th><th class="r">Amount</th></tr></thead>
      <tbody>
        ${returns.length === 0 ? `<tr><td colspan="7" class="muted">No returns.</td></tr>` : returns
          .map((r) => {
            const p = r.productId ? productById.get(r.productId) : undefined;
            const b = r.unit === "Case" ? r.quantity * Math.max(1, p?.bottlesPerCase ?? 1) : r.quantity;
            const outlet = state.customers.find((c) => c.id === r.partyId);
            const gave = givenInExchange(r).map((x) => `${qty(x.bottles, productById.get(x.productId))} ${name(productById.get(x.productId))}`).join(", ");
            const how = gave ? `Exchanged for ${gave}${(r.refundAmount ?? 0) > 0 ? " + cash back" : (r.priceDifference ?? 0) > 0 ? " + shop paid extra" : ""}` : (r.refundAmount ?? 0) > 0 ? (r.productId ? "Cash refund" : "Off the cash") : r.creditAmount > 0 ? "Credit" : (r.priceDifference ?? 0) > 0 ? "Exchange + price increase" : "Exchange";
            const amt = (r.refundAmount ?? 0) || r.creditAmount || r.priceDifference || 0;
            return `<tr><td>${esc(r.returnNumber)}</td><td>${esc(outlet && outlet.code !== "CUS-WALKIN" ? outlet.name : r.productId ? "Route" : "—")}</td><td>${r.productId ? `${esc(name(p))}</td><td class="r">${esc(qty(b, p))}</td><td>${esc(r.condition)}` : `${esc(r.reason || "Return")}</td><td class="r">—</td><td>${esc(returnType(r))}`}</td><td>${esc(how)}</td><td class="r">${amt ? money(amt) : "—"}</td></tr>`;
          })
          .join("")}
      </tbody>
      ${priceCash > 0 ? `<tfoot><tr><td colspan="6">Price increase collected in cash</td><td class="r">${money(priceCash)}</td></tr></tfoot>` : ""}
    </table>`;

  const kv = (label: string, value: string, strong = false) =>
    `<tr${strong ? ' class="strong"' : ""}><td>${esc(label)}</td><td class="r">${value}</td></tr>`;

  const salesSummary = `
    <table class="t kv">
      <thead><tr><th colspan="2">Sales &amp; profit</th></tr></thead>
      <tbody>
        ${sheet ? kv("Gross sale value", money(sheet.saleGross)) : kv("Sales", money(sm.sales))}
        ${sheet ? kv("Discounts", `− ${money(sheet.discountTotal)}`) : ""}
        ${kv("Returns / refunds", `− ${money(sm.returns)}`)}
        ${kv("Net sales", money(sm.netSales), true)}
        ${kv("Cost of goods", `− ${money(sm.cogs)}`)}
        ${kv("Gross profit", money(sm.grossProfit), true)}
        ${kv("Expenses", `− ${money(sm.expenses)}`)}
        ${sm.stockLoss ? kv("Stock loss (damaged / short)", `− ${money(sm.stockLoss)}`) : ""}
        ${kv("Net profit", money(sm.netProfit), true)}
      </tbody>
    </table>`;

  const balance = sheet
    ? `
    <table class="t kv">
      <thead><tr><th colspan="2">Cash balance sheet${sheet.saleInvoiceNumber ? ` · ${esc(sheet.saleInvoiceNumber)}` : ""}</th></tr></thead>
      <tbody>
        ${kv("Sale value", money(sheet.saleGross))}
        ${kv("Credit collection (cash)", `+ ${money(sheet.collectedCash)}`)}
        ${kv("Credit given", `− ${money(sheet.creditGiven)}`)}
        ${kv("Discounts", `− ${money(sheet.discountTotal)}`)}
        ${kv("Cheques (sales)", `− ${money(sheet.saleCheques)}`)}
        ${kv("Expenses (cash)", `− ${money(sheet.cashExpenses)}`)}
        ${sheet.cashRefunds ? kv("Refunds (cash)", `− ${money(sheet.cashRefunds)}`) : ""}
        ${(sheet.exchangeCash ?? 0) > 0 ? kv("Price increase (returns)", `+ ${money(sheet.exchangeCash ?? 0)}`) : ""}
        ${sheet.openingCash ? kv("Opening float", `+ ${money(sheet.openingCash)}`) : ""}
        ${kv("Cash expected", money(sheet.expectedCash), true)}
        ${kv("Cash counted", money(sheet.countedCash))}
        ${kv(sheet.variance < 0 ? "Shortage" : sheet.variance > 0 ? "Over" : "Balance", money(sheet.variance), true)}
      </tbody>
    </table>
    ${sheet.varianceReason ? `<p class="small">Reason: ${esc(sheet.varianceReason)}${sheet.varianceNote ? ` — ${esc(sheet.varianceNote)}` : ""}${sheet.shortageChargedTo ? ` · charged to ${esc(sheet.shortageChargedTo.toLowerCase())}` : ""}${sheet.approvedBy ? ` · approved by ${esc(sheet.approvedBy)}` : ""}</p>` : ""}`
    : `<p class="muted">No balance sheet saved for this trip.</p>`;

  const notes = sheet?.denominations
    ? Object.entries(sheet.denominations).filter(([k, q]) => k !== "coins" && q)
    : [];
  const denomTable = sheet?.denominations
    ? list(
        "Cash details",
        [
          ...notes.map(([n, q]) => [`${n} × ${q}`, "", Number(n) * q] as [string, string, number]),
          ...(sheet.denominations.coins ? [["Coins", "", sheet.denominations.coins] as [string, string, number]] : []),
        ],
        "—"
      )
    : "";

  const credit = sheet ? sheet.outletSales.filter((l) => l.method === "Credit") : [];
  const cheques = sheet
    ? [
        ...sheet.outletSales.filter((l) => l.method === "Cheque").map((l) => [l.customerName, `sale · ${l.chequeNumber ?? ""}`, l.amount] as [string, string, number]),
        ...sheet.collections.filter((l) => l.method === "Cheque").map((l) => [l.customerName, `due · ${l.chequeNumber ?? ""}`, l.amount] as [string, string, number]),
      ]
    : [];

  const company = state.settings?.companyName || "DrinkFlow";
  const crew = [trip.driverName, ...trip.reps.map((r) => r.userName)].filter(Boolean).join(", ");
  const km = trip.startMileage != null && trip.endMileage != null ? `${formatNumber(trip.endMileage - trip.startMileage)} km` : "—";

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<title>End of Day Report ${esc(trip.tripNumber)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 10.5px; margin: 0; padding: 16px; }
  h1 { font-size: 18px; margin: 0; }
  h2 { font-size: 12px; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .04em; border-bottom: 1.5px solid #111; padding-bottom: 3px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; }
  .muted { color: #666; } .small { font-size: 9.5px; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px 16px; margin-top: 10px; }
  .meta div span { display: block; color: #666; font-size: 9px; text-transform: uppercase; }
  .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-top: 10px; }
  .stats div { border: 1px solid #bbb; padding: 6px 8px; }
  .stats span { display: block; color: #666; font-size: 9px; text-transform: uppercase; }
  .stats b { font-size: 14px; }
  table.t { width: 100%; border-collapse: collapse; margin-top: 4px; page-break-inside: auto; }
  table.t th, table.t td { padding: 4px 6px; text-align: left; vertical-align: top; }
  table.t thead th { background: #eee; font-size: 9.5px; text-transform: uppercase; border-bottom: 1px solid #999; }
  table.grid td { border-bottom: 1px solid #ddd; }
  table.t tfoot td { border-top: 1.5px solid #111; font-weight: bold; }
  table.kv td { border-bottom: 1px solid #eee; }
  tr.strong td { font-weight: bold; border-top: 1px solid #999; }
  tr { page-break-inside: avoid; }
  .r { text-align: right !important; white-space: nowrap; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .sign { display: grid; grid-template-columns: repeat(4, 1fr); gap: 24px; margin-top: 40px; }
  .sign div { border-top: 1px solid #111; padding-top: 4px; text-align: center; font-size: 9.5px; }
  .foot { margin-top: 16px; color: #666; font-size: 9px; display: flex; justify-content: space-between; }
  @media print { body { padding: 0; } }
</style></head>
<body>
  <div class="head">
    <div>
      <h1>${esc(company)}</h1>
      <div class="muted">${esc(state.settings?.warehouseName ?? "")}${state.settings?.warehouseAddress ? ` · ${esc(state.settings.warehouseAddress)}` : ""}</div>
    </div>
    <div style="text-align:right">
      <h1>End of Day Sales Report</h1>
      <div><b>${esc(trip.tripNumber)}</b> · ${esc(trip.tripDate)}</div>
    </div>
  </div>

  <div class="meta">
    <div><span>Lorry</span>${esc(trip.vehicleRegistration)}</div>
    <div><span>Route</span>${esc(trip.routeName || "—")}</div>
    <div><span>Driver / Reps</span>${esc(crew || "—")}</div>
    <div><span>Distance</span>${km}</div>
    <div><span>Loaded</span>${dateTime(trip.loadedAt)}</div>
    <div><span>Returned</span>${dateTime(trip.returnedAt)}</div>
    <div><span>Settled</span>${dateTime(trip.settledAt)}</div>
    <div><span>Settled by</span>${esc(trip.settledBy ?? "—")}</div>
  </div>

  <div class="stats">
    <div><span>Loaded</span><b>${totalText((r) => r.opening + r.loaded)}</b></div>
    <div><span>Sold</span><b>${totalText((r) => r.sold)}</b></div>
    <div><span>Left on lorry</span><b>${totalText((r) => r.left)}</b></div>
    <div><span>Net sales</span><b>${money(sm.netSales)}</b></div>
    <div><span>Net profit</span><b>${money(sm.netProfit)}</b></div>
  </div>

  <h2>Product-wise stock &amp; sales</h2>
  ${productTable}

  ${tripsTable}

  <h2>Market returns</h2>
  ${returnsTable}

  <div class="cols">
    <div>
      <h2>Summary</h2>
      ${salesSummary}
      ${sheet ? list("Credit given", credit.map((c) => [c.customerName, c.invoiceNumber, c.amount]), "No credit given.") : ""}
      ${sheet ? list("Cheques", cheques, "No cheques.") : ""}
      ${sheet ? list("Credit collection", sheet.collections.map((c) => [c.customerName, c.method, c.amount]), "Nothing collected.") : ""}
      ${sheet ? list("Discounts", sheet.discounts.map((d) => [d.outletName ?? "Outlet", d.note ?? "", d.amount]), "No discounts.") : ""}
      ${sheet?.expenses ? list("Expenses", sheet.expenses.map((e) => [`${e.category} · ${e.description}`, e.method, e.amount]), "No expenses.") : ""}
    </div>
    <div>
      <h2>Balance sheet</h2>
      ${balance}
      ${denomTable}
    </div>
  </div>

  <div class="sign">
    <div>Driver</div><div>Sales rep</div><div>Checked by (stores)</div><div>Approved by</div>
  </div>

  <div class="foot">
    <span>${esc(company)} · ${esc(trip.tripNumber)}</span>
    <span>Printed ${esc(new Date().toLocaleString())}${printedBy ? ` by ${esc(printedBy)}` : ""}</span>
  </div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`;
}

/** Opens the report in a new window and starts printing. Returns false if the popup was blocked. */
export function printEndDayReport(trip: RouteTrip, state: ErpState, printedBy?: string): boolean {
  const w = window.open("", "_blank", "width=1000,height=800");
  if (!w) return false;
  w.document.open();
  w.document.write(buildEndDayReportHtml(trip, state, printedBy));
  w.document.close();
  return true;
}
