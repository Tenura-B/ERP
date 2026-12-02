# DrinkFlow Beverage Distribution ERP — Comprehensive QA Audit Report

**Audit Date:** 2026-12-01  
**Auditor Role:** Senior QA Engineer, Software Test Architect, Business Logic Auditor, Security Tester & UI/UX Auditor  
**Scope:** End-to-end static inspection, architectural & database schema audit, business-logic/concurrency/security API probes (executed against isolated `drinkflow_erp_test` database), and Next.js runtime/SSR route checks.  
**Repository Integrity:** Application source code was **not modified** during this audit (`read-only` QA inspection + isolated test DB execution).

---

## 1. Executive Summary

### Overall Application Quality & Readiness Assessment
DrinkFlow ERP establishes a cohesive visual shell and covers the core domain vocabulary of a beverage distribution business (bottle/case units, FEFO expiry batches, credit limits, PO -> GRN, sales orders, invoicing, receipts, fleet/delivery stops, returns, expenses, accounting, and RBAC auth). **Auth & security foundations** (Argon2id hashing, rotating SHA-256 refresh tokens, lockout, permission guards, and recent Add Product / Stock Adjustment modal refactors) are solid in structure.

However, **core transactional, accounting, and inventory integrity across the mid-tier ERP workflows is currently broken** under realistic commercial operations.

### Most Critical Problems Identified
1. **Inventory & Order Overselling / Ledger Corruption:**
   - Partial deliveries deduct **100%** of ordered cases instead of `deliveredCases`, leaving `deliveredQty = 0` (`BUG-001`).
   - Mixed Case + Bottle orders miscompute `DeliveryStop.plannedCases` by summing raw case and bottle counts (`2 cases + 5 bottles = 7 cases`) (`BUG-002`).
   - Quotations converted directly to `Confirmed` or `Dispatched` skip stock/credit verification and leave `reservedBottles > onHandBottles` (`96 reserved` on `60 physical bottles` confirmed in live test) (`BUG-004`).
   - Concurrent Sales Orders fail with `500 Internal Server Error` (`P2002 UniqueConstraintViolation` on `count()`-generated `orderNumber`) and lack row locking (`BUG-005`).
   - Orders marked `Delivered` can be cancelled (`200 OK`) without restoring stock, and `Cancelled` orders can still be Invoiced (`BUG-008`).
2. **Financial, Pricing & Ledger Corruption:**
   - `POST /api/orders` accepts client-submitted `unitPrice` (confirmed creating a `3,600 LKR` case order for `1 LKR`) (`BUG-006`).
   - `POST /api/payments/customer` lets `allocations` exceed `amount` received (confirmed paying `50 LKR` and marking a `7,200 LKR` invoice `Paid`) (`BUG-003`).
   - Credit Notes can exceed unpaid balance, leaving `totalAmount = 0 < paidAmount` while reducing customer AR by the full credit (`BUG-010`).
   - Returns (`Customer Return` & `Supplier Return`) never issue credit notes or update AR/AP, `"Written Off"` / `"Returned to Supplier"` create ghost ledger movements without deducting `InventoryBatch`, and `"Expired"` goods can be `"Restocked"` (`BUG-007`).
   - Driver cash collection (`DeliveryStop.cashCollected`) is omitted from Invoices, AR, and Accounting `Cash on Hand` (`BUG-001`, `BUG-014`).
3. **Broken Core UX & Operational Features:**
   - **Printing invoices and payment receipts is broken** (`<Modal>` wraps content inside `.no-print`, hiding the document during `window.print()`) (`BUG-011`).
   - **Reports CSV export** ignores the active tab and always exports inventory stock; Expiry alerts default to hardcoded `"2026-11-30"` (`BUG-012`, `BUG-018`).
   - **Data Exposure & Auth Enforcement Gaps:** `GET /api/bootstrap` leaks employee payroll descriptions, supplier invoices, and customer financials to restricted roles like `Driver` (`BUG-013`); `mustChangePassword` is never enforced (`BUG-021`); the sole active Admin can self-demote to `Driver`, locking out administration (`BUG-022`).

### Final Verdict
**Status: Not Ready for Production** (see Section 13 for full assessment).

---

## 2. Application Overview

### Discovered Technology Stack & Architecture
- **Frontend (`client/`):** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`), React `19.3.0`, TypeScript `^5`, Tailwind CSS `4.3.3`, Lucide icons, `@fontsource-variable/inter`. Single React Context Store ([erp-store.tsx](file:///c:/Projects%20Personal/drinkflow-erp/client/src/store/erp-store.tsx)) hydrating the entire application state from `GET /api/bootstrap` and re-fetching the full snapshot after every mutation via [api-client.ts](file:///c:/Projects%20Personal/drinkflow-erp/client/src/lib/api-client.ts). Optimistic cookie route protection via [proxy.ts](file:///c:/Projects%20Personal/drinkflow-erp/client/src/proxy.ts).
- **Backend (`server/`):** NestJS `12.0.1` (ESM `"module": "nodenext"`), Zod `4.6.7` (`StandardSchemaValidationPipe`), `@nestjs/jwt`, `@nestjs/throttler`, `argon2`, `cookie-parser`, `Vitest` + `Supertest`, `oxlint`.
- **Database (`server/prisma/schema.prisma`):** MySQL / MariaDB (`10.4.32-MariaDB` locally) accessed through Prisma `7.10.1` + `@prisma/adapter-mariadb`. 25+ relational models.

### Complete Module Inventory (17 Modules Discovered)

| # | Module | Frontend Route / View | Backend Module / Controller |
|---|---|---|---|
| 1 | Auth & Sessions | `/login`, `/signup` (`features/auth/*`) | `AuthModule` (`/api/auth/*`) |
| 2 | Users, Roles & Audit Logs | `/users` (`features/admin/users-view.tsx`) | `AdminModule` (`/api/admin/users/*`, `invites`) |
| 3 | System Settings | `/settings` (`features/admin/settings-view.tsx`) | `AdminModule` (`/api/admin/settings`), `HealthModule` |
| 4 | Dashboard & Bootstrap | `/` (`features/dashboard/dashboard-view.tsx`) | `BootstrapModule` (`GET /api/bootstrap`) |
| 5 | Product Management | `/products` (`products-view.tsx`, `product-form-modal.tsx`) | `ProductsModule` (`POST/PUT /api/products`) |
| 6 | Inventory & FEFO Batches | `/inventory` (`inventory-view.tsx`, `stock-adjustment-modal.tsx`) | `InventoryModule` (`POST /api/inventory/adjust`) |
| 7 | Purchasing & GRN | `/purchases` (`features/purchases/purchases-view.tsx`) | `PurchasesModule` (`/api/purchases/*`) |
| 8 | Sales Orders & Quotations | `/orders` (`features/orders/orders-view.tsx`) | `OrdersModule` (`/api/orders/*`) |
| 9 | Customer Management | `/customers` (`features/customers/customers-view.tsx`) | `CustomersModule` (`POST /api/customers`) |
| 10 | Invoices & Credit Notes | `/invoices` (`features/invoices/invoices-view.tsx`) | `InvoicesModule` (`/api/invoices/:id/credit-notes`) |
| 11 | Payments & Allocations | `/payments` (`features/payments/payments-view.tsx`) | `PaymentsModule` (`/api/payments/customer`, `supplier`) |
| 12 | Delivery Dispatch & POD | `/deliveries` (`features/deliveries/deliveries-view.tsx`) | `DeliveriesModule` (`/api/deliveries/*`) |
| 13 | Vehicles & Drivers | `/vehicles` (`features/vehicles/vehicles-view.tsx`) | `VehiclesModule` (`/api/vehicles/*`) |
| 14 | Returns & Dispositions | `/returns` (`features/returns/returns-view.tsx`) | `ReturnsModule` (`/api/returns/*`) |
| 15 | Expenses | `/expenses` (`features/expenses/expenses-view.tsx`) | `ExpensesModule` (`POST /api/expenses`) |
| 16 | Accounting Ledger & P&L | `/accounting` (`features/accounting/accounting-view.tsx`) | Client-computed from `/api/bootstrap` |
| 17 | Reports & Analytics | `/reports` (`features/reports/reports-view.tsx`) | Client-computed from `/api/bootstrap` |

---

## 3. Module-by-Module QA Results

> **Environment Note:** Interactive Chrome DevTools DOM inspection (`browser` subagent) was **blocked** because Chrome remote debugging (`DevToolsActivePort`) was unavailable on the host. Code, static UX/responsive review, Next.js HTTP checks (`localhost:3000`), and real NestJS + MySQL integration probes (`drinkflow_erp_test`) were executed across all 17 modules.

| Module | Tested Functionality | Status | Bugs Found | Key Business Logic Issues | UI/UX Issues | Recommendations |
|---|---|---|---|---|---|---|
| **Auth & Sessions** | Signup, login, refresh rotation/replay, lockout, invites, throttling, CSRF, self-demote | **Partial** | 4 (`BUG-021`, `022`, `032`) | `mustChangePassword` unenforced; sole Admin self-demotion allowed; bodyless POST endpoints accept cross-origin `text/plain` | Live Dev Quick-Login gated properly; clean split UI; login `401`/`403` responses reveal Pending/Locked user status | Enforce `mustChangePassword` middleware; block demoting last Admin; add Helmet + Origin/CSRF guard |
| **Users & Roles** | User creation, invite creation, approval, role update, session revocation | **Partial** | 2 (`BUG-022`, `033`) | Last active Admin can be deactivated only partially (status guarded, role demotion unguarded) | Unpaginated activity audit log capped at 80 rows in bootstrap; no search/filter on users | Prevent demoting sole Admin; add search & pagination |
| **Settings** | Company/warehouse config, opening balances, operational toggles, health check | **Fail** | 3 (`BUG-025`, `028`) | `fefoEnabled`, `lowStockAlertsEnabled`, `currency`, `defaultCreditTermDays` ignored across app | Silent save failures (`handleSave` has no `else`); `StatusBadge` hardcoded `Active` when server offline; no `warehouseAddress` required attribute | Handle failed saves inline; enforce toggles in backend/shell; wire `currency` & `defaultCreditTermDays` |
| **Dashboard & Bootstrap** | Role data scoping, KPIs, revenue chart, delivery donut, brand strip, scale timing | **Fail** | 7 (`BUG-012`, `013`, `014`, `024`, `029`, `030`) | `bootstrap` leaks payroll/AP/AR to `Driver`; Dashboard ignores Credit Notes/Returns; includes `Pending Approval` orders & inactive SKUs | Delivery donut missing `Failed` arc; `Recent Transactions` hides Returns; `+ New Order` shown to non-sales roles; emerald `"Operational"` badge when 0 vehicles | Replace monolithic `/bootstrap` with scoped paginated APIs; fix donut SVG, timezone math, and revenue netting |
| **Products** | Add/edit product, duplicate SKU/barcode handling, custom categories, empty defaults, deletion | **Partial** | 2 (`BUG-033`, `038`) | No Delete/Archive confirmation or safe archival validation; inactive SKUs still orderable in `OrdersService` | Modal UX recently improved (empty defaults, inline custom categories, live margin math); table lacks pagination | Add Archive/Delete endpoint, guard inactive SKUs in ordering, enforce `active` pricing authority server-side |
| **Inventory** | Batch tracking, FEFO, stock adjustments, over-deduct check, movement filtering | **Partial** | 3 (`BUG-012`, `036`, `038`) | Concurrent orders reserve past physical stock under `Quotation -> Dispatched`; `allocateFefoBatches` ignores remaining deficit | Movement History tab ignores selected `category` filter; header Alerts bell uses stale `"2026-11-30"` `daysUntil` | Fix `daysUntil`, make `allocateFefoBatches` atomic with `FOR UPDATE` + deficit throw, wire category filter to movements |
| **Purchasing & GRN** | Supplier creation, PO creation, GRN receiving, over-receiving, payable sync | **Fail** | 6 (`BUG-005`, `009`, `025`, `026`, `027`, `028`, `037`) | Over-receiving (`100` on `10`) & duplicate GRN allowed; PO cannot be cancelled/edited; `SupplierInvoice.dueDate` ignores supplier terms | Pre-filled `poCases: "50"` & `"BATCH-001"`; single product per PO; fixed cost; missing PO notes & Supplier address inputs; silent errors | Enforce `casesReceived <= remaining`, block re-receiving completed POs, support multi-SKU + PO cancel, remove pre-filled defaults |
| **Sales & Orders** | Mixed case+bottle order, credit limits, price tampering, status lifecycle, concurrency | **Fail** | 9 (`BUG-002`, `004`, `005`, `006`, `008`, `015`, `016`, `019`, `025`) | Client `unitPrice` tampering (`1 LKR` accepted); cross-line stock bypass; `Quotation -> Confirmed/Dispatched` skips checks & causes `reserved > onHand`; `500` race condition; Cancelled orders invoiceable | Errors hidden behind modal overlay; pre-filled `qty: 5`; `unitPrice` hidden on lines; `Dispatched` orders stranded; no Edit/Delete | Calculate authoritative pricing on server; enforce state machine & transactional sequence/locks; fix error visibility |
| **Customers** | Registration, credit limit check, discount config, utilization %, edit/delete | **Fail** | 4 (`BUG-025`, `027`, `035`, `038`) | No Edit/Delete; `CUS-` code collides on gaps; utilization clamped to 100% hiding over-limit accounts; discount max diverges across layers (20%/30%/50%) | Pre-filled `500000` credit limit even on Cash terms; form doesn't reset after submit; drawer hides contact & invoices | Add `PUT /customers/:id`, clear defaults, unify discount limit, show full AR ledger in drawer |
| **Invoices & Credit Notes** | Invoice conversion math, Credit Notes, Overdue tracking, Print/PDF export | **Fail** | 5 (`BUG-010`, `011`, `023`, `025`, `027`) | Credit Note exceeds remaining balance (`totalAmount` clamped to `0 < paidAmount`); invoices never transition to `Overdue` | **`Print / Save PDF` prints blank/wrong page** due to `.no-print` backdrop wrapper; CN pre-fills `1000`; Credit Notes tab ignores Search | Separate printable invoice DOM from `.no-print` modal; validate CN `<= balance due`; auto-compute Overdue status |
| **Payments** | Customer multi-invoice allocation, FIFO, supplier payments, overpayment, print receipt | **Fail** | 5 (`BUG-003`, `011`, `017`, `025`, `027`, `038`) | Allocation sum > `amount` marks `7,200` invoice `Paid` on `50 LKR` payment; `"Auto-Allocate FIFO"` runs LIFO; overpayment credit discarded | Print receipt broken by `.no-print`; pre-filled `50000`/`100000`; customer switch wipes allocations without notice | Validate `sum(allocations) <= amount` on backend; sort open invoices `asc` for FIFO; support Void/Reversal & unallocated credit |
| **Deliveries** | Route scheduling, POD recording, partial delivery, failed stop, COD cash | **Fail** | 5 (`BUG-001`, `002`, `019`, `025`, `027`) | `plannedCases` sums Cases + Bottles together; `Partial` deducts 100% stock & ignores `deliveredCases`/`deliveredQty`; `cashCollected` never updates AR/Invoices/Cash | Orders can be double-scheduled; all-maintenance fallback breaks dropdown; failed stop reason renders in emerald green | Compute case/bottle load accurately; reconcile partial qty + COD cash cleanly on backend |
| **Vehicles & Drivers** | Vehicle/driver registration, availability tracking, fleet spend KPIs | **Fail** | 3 (`BUG-020`, `025`, `038`) | Lifetime fuel/maintenance totals displayed as `"Monthly"`; no status toggle or edit/unassign endpoints | Selecting `"Unassigned"` driver is broken whenever drivers exist; double-assignment allowed; zero search/sort | Fix `"Unassigned"` select state; label lifetime vs period spend; add Edit & status endpoints |
| **Returns** | Customer/Supplier returns, Restock, Quarantine, Write-off, Credit linking | **Fail** | 3 (`BUG-007`, `025`, `038`) | Ghost write-offs (zero batch deduction); expired stock restockable; zero Credit Note / AR / AP sync; non-existent `partyId` accepted | `"Restock"` button shown on `"Supplier Return"`; `"Write Off"` mislabeled; supplier returns priced at selling price | Validate party/reference; integrate atomic stock & AR/AP credit notes per return kind; block restocking Expired/Damaged stock |
| **Expenses** | Recording expenses, vehicle linkage, category summary KPIs | **Fail** | 3 (`BUG-025`, `027`, `031`) | Cumulative vehicle counters diverge from Expense totals; `"Card"` supported on backend but omitted from UI | `"Payroll & Warehouse"` KPI omits Warehouse; missing Expense Date picker; pre-filled `25000` | Add Date picker & `"Card"` method; fix KPI filter; remove `25000` default |
| **Accounting** | Cash/Bank balances, P&L, Working Capital, Ledger history | **Fail** | 4 (`BUG-014`, `033`, `037`) | P&L omits Credit Notes, Returns, batch COGS & stock write-offs; Cash omits Delivery COD; AR/AP diverges on CNs/unallocated cash | Inverted Debit/Credit cash ledger labels; omits Invoices/CNs/Returns from ledger; gray uncolored status badges | Move GL & P&L summaries to backend SQL queries using double-entry journal/ledger rules |
| **Reports** | Sales, Brand, Customer, Inventory, Expiry & Delivery tabs + CSV export/print | **Fail** | 5 (`BUG-012`, `018`, `033`) | Export CSV ignores active tab (always dumps inventory stock); hardcoded `"2026-11-30"` expiry date | Non-damaged future batches badged `"Damaged"`; `"Inventory & Movements"` omits movements; no date filters; `<Tabs>` print on paper | Implement tab-specific CSV generators, fix `daysUntil`, add date-range filters & server aggregation |

---

## 4. Detailed Bug Register

### BUG-001 — Partial Delivery Deducts 100% Stock, Ignores `deliveredCases`, and Drops COD Cash
- **Module:** Deliveries / Inventory / Invoices / Payments  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** Marking a stop `Partial` with `deliveredCases: 6` out of `10` cases and `cashCollected: 21600` deducts all `10 cases` (`240 bottles`) from inventory, leaves `SalesOrderItem.deliveredQty = 0`, and never posts collected COD cash to `CustomerPayment`, `SalesInvoice.paidAmount`, or `Customer.outstandingBalance`.  
- **Preconditions:** Customer order (`10 cases = 240 bottles`) scheduled on a Delivery route (`DEL-...`) with linked Sales Invoice (`36,000 LKR`).  
- **Reproduction Steps:**  
  1. Call `PATCH /api/deliveries/:deliveryId/stops/:stopId` with `{ status: "Partial", deliveredCases: 6, cashCollected: 21600, cashReconciled: true }`.  
  2. Query `InventoryBatch.onHandBottles`, `SalesOrderItem.deliveredQty`, and `SalesInvoice.paidAmount`.  
- **Expected Result:** Only `6 cases` (`144 bottles`) deducted (releasing reservation on remaining 4 cases or backordering), `deliveredQty = 6`, and `21,600 LKR` recorded as a payment against the invoice & customer AR (or posted to Driver Cash Clearing).  
- **Actual Result (Probe 1 Observed):**  
  - `partialStopDeductedBottles: 240` (full 10 cases deducted)  
  - `partialOrderDeliveredQtyOnItem: 0`  
  - `invoicePaidAfterCashCollected21600: 0`  
- **Root Cause:** [deliveries.module.ts:152-203](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/deliveries/deliveries.module.ts#L152-L203) loops over `order.items` using `line.quantity` regardless of `body.deliveredCases`, omits `deliveredQty` updates, and has no payment/ledger logic for `body.cashCollected`.  
- **Recommended Fix:** Support per-line delivered quantities on stops, deduct strictly `deliveredBottles`, release unused reservations (or track backorder), and post a `CustomerPayment` / Cash Receipt on reconciled cash collection.

---

### BUG-002 — Mixed Case + Bottle Orders Miscalculated as `plannedCases` in Deliveries
- **Module:** Deliveries / Orders  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** Creating a Delivery for an order containing both `Case` and `Bottle` line items sums raw line quantities without converting units (`2 Cases + 5 Bottles = 7`).  
- **Reproduction Steps:**  
  1. Create a Sales Order for `Coca-Cola 400ml` (`24 btl/case`): Line 1 `2 Case`, Line 2 `5 Bottle` (`53 bottles` = `2.21 cases`).  
  2. Create a Delivery including that order (`POST /api/deliveries`).  
- **Expected Result:** Delivery stop tracks case & loose-bottle load accurately (`2 cs + 5 btl`, `53 bottles`).  
- **Actual Result (Probe 1 Observed):** `mixedStopPlannedCasesBug: 7` (treated as 7 full cases). Same raw sum appears in UI at [orders-view.tsx:188](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/orders/orders-view.tsx#L188).  
- **Root Cause:** [deliveries.module.ts:75](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/deliveries/deliveries.module.ts#L75): `plannedCases: o.items.reduce((s, it) => s + it.quantity, 0)`.  
- **Recommended Fix:** Store `plannedBottles` / line-level stop items using `toBottles(prod.bottlesPerCase, it.unit, it.quantity)`.

---

### BUG-003 — Payment Allocation Can Exceed `Amount Received`, Marking Invoices `Paid` Without Cash
- **Module:** Payments / Invoices / AR  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** `POST /api/payments/customer` validates neither `sum(allocations) <= body.amount` nor `alloc.amount <= (inv.totalAmount - inv.paidAmount)` nor invoice customer ownership. Sending `50 LKR` with `allocations: [{ invoiceId, amount: 7200 }]` marks the `7,200 LKR` invoice **`Paid`** while leaving the customer owing `7,150 LKR`.  
- **Reproduction Steps:**  
  1. Generate a `7,200 LKR` Unpaid invoice (`customer.outstandingBalance = 7200`).  
  2. Submit `POST /api/payments/customer` with `{ customerId, method: "Cash", amount: 50, allocations: [{ invoiceId, amount: 7200 }] }`.  
- **Expected Result:** `400 Bad Request` (`Allocated amount exceeds payment amount`).  
- **Actual Result (Probe 2 Observed):**  
  `HTTP 201` -> `{ invoiceTotal: 7200, invoicePaidAmount: 7200, invoiceStatus: "Paid", customerOutstandingAfter50LkrPay: 7150 }`.  
- **Root Cause:** [payments.module.ts:63-101](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/payments/payments.module.ts#L63-L101) & [payments-view.tsx:72-90](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/payments/payments-view.tsx#L72-L90) skip total allocation vs payment amount checks.  
- **Recommended Fix:** Enforce `allocSum <= body.amount`, verify `inv.customerId === body.customerId`, reject allocations exceeding remaining invoice due, and track unallocated credit cleanly.

---

### BUG-004 — Quotations Skip Stock/Credit Validation & Allow `reservedBottles > onHandBottles`
- **Module:** Sales Orders / Inventory (FEFO Allocator)  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** Converting `Quotation -> Confirmed` skips stock availability & credit limit checks, and `Quotation -> Dispatched` calls `deduct_direct` without validating unreserved stock—corrupting `InventoryBatch` so `reservedBottles` exceeds `onHandBottles`.  
- **Reproduction Steps:**  
  1. Seed `120` physical bottles (`24` already reserved by an open order).  
  2. Create two `6-case` (`72-bottle`) Quotations and convert both concurrently to `Confirmed` (`PATCH /api/orders/:id/status`).  
  3. Create a third `5-case` (`60-bottle`) Quotation and transition it directly to `Dispatched`.  
- **Expected Result:** 2nd Quotation confirmation fails (`400 Insufficient available stock`); `Quotation -> Dispatched` blocked unless Confirmed/available; `reservedBottles <= onHandBottles` invariant always holds.  
- **Actual Result (Probe 2 Observed):**  
  - Both Quotation confirmations returned `200 OK` (`reservedBottles: 96`).  
  - Direct dispatch returned `200 OK`, leaving **`onHandBottles: 60` and `reservedBottles: 96`** (`-36` net unreserved inventory!).  
- **Root Cause:** [orders.service.ts:177-248](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/orders/orders.service.ts#L177-L248) & [erp-helpers.ts:83-148](file:///c:/Projects%20Personal/drinkflow-erp/server/src/common/erp-helpers.ts#L83-L148) (`allocateFefoBatches` neither checks `remaining === 0` after loop nor protects reserved stock during `deduct_direct`).  
- **Recommended Fix:** Validate available stock & credit limit on `Quotation -> Confirmed`, enforce valid status transitions, check `remaining === 0` inside transactions, and restrict `deduct_direct` to unreserved bottles (`onHand - reserved`).

---

### BUG-005 — Concurrent Orders Crash (`500 P2002`) & Non-Atomic Stock Race Condition
- **Module:** Orders / Purchases / Invoices / Payments / Returns  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** Document numbers (`ORD-YYYY-NNN`, `PO-`, `GRN-`, `INV-`, `PAY-`, `RET-`) are generated via `count() + 1`. Concurrent requests read identical counts and collide on `@unique` constraints (`HTTP 500`), while `OrdersService.createOrder` performs stock availability checks *outside* the transaction without `SELECT ... FOR UPDATE`.  
- **Reproduction Steps:** Send 4 simultaneous `POST /api/orders` requests (`Promise.all`) for a SKU with 10 cases.  
- **Expected Result:** Clean unique order numbers via DB sequence/UUID/atomic counter; only 1 succeeds (`201`) and 3 fail cleanly with `400 Insufficient available stock`.  
- **Actual Result (Probe 1 Observed):** `httpStatuses: [201, 500, 500, 500]`; Nest logs `PrismaClientKnownRequestError P2002: Duplicate entry 'ORD-2026-004' for key 'SalesOrder_orderNumber_key'`.  
- **Root Cause:** [orders.service.ts:61-97](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/orders/orders.service.ts#L61-L97), [purchases.service.ts:55,115,195](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/purchases/purchases.service.ts#L55).  
- **Recommended Fix:** Replace `count() + 1` with a transactional DB sequence table (or `AUTO_INCREMENT` counter table) and execute stock checks inside the transaction using `FOR UPDATE` row locking on `InventoryBatch`.

---

### BUG-006 — Client-Controlled `unitPrice` Allows Arbitrary Price Tampering on Orders
- **Module:** Sales Orders / Security  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** `POST /api/orders` blindly trusts `unitPrice` and `discountPct` submitted in the JSON request body instead of calculating authoritative prices from `Product`, `CustomerProductPrice`, and `Customer.customDiscountPct` on the server.  
- **Reproduction Steps:** Submit `POST /api/orders` for 1 case of a `3,600 LKR` beverage with `unitPrice: 1, discountPct: 0`.  
- **Expected Result:** Server derives case/bottle price (`3,600 LKR`) or custom customer price contract from DB (or requires `manager/admin` override permission).  
- **Actual Result (Probe 1 Observed):** `tamperedOrderStatus: 201`, `tamperedOrderTotal: 1`.  
- **Root Cause:** [orders.controller.ts:13-20](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/orders/orders.controller.ts#L13-L20) & [orders.service.ts:56-59](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/orders/orders.service.ts#L56-L59).  
- **Recommended Fix:** Compute unit prices and allowed discounts exclusively on the server using catalog/customer contract records, rejecting unauthorized overrides.

---

### BUG-007 — Returns Cause Ghost Stock Write-Offs, Allow Restocking Expired Goods, and Skip AR/AP Credits
- **Module:** Returns / Inventory / Accounting  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:**  
  1. `POST /api/returns` accepts non-existent `partyId` (`"non-existent-party-id"` -> `201`).  
  2. Resolving a Return with `condition: "Expired"` as `"Restocked"` succeeds (`200`), adding expired units into sellable inventory.  
  3. Resolving as `"Written Off"` or `"Returned to Supplier"` inserts a negative `StockMovement` with **0 change** to `InventoryBatch.onHandBottles` (ghost deduction).  
  4. Customer & Supplier Returns never issue a `CreditNote` or update `Customer.outstandingBalance` / `Supplier.outstandingPayable`.  
  5. UI (`returns-view.tsx`) shows `"Restock"` on `"Good"` Supplier Returns (adding stock back into warehouse when returning to supplier) and values Supplier Returns at retail selling price instead of purchase cost.  
- **Actual Result (Probe 1 Observed):** `{ fakePartyReturnStatus: 201, restockExpiredStatus: 200, writeOffDeltaOnHandBottles: 0, creditNotesAutoCreated: 0 }`.  
- **Root Cause:** [returns.module.ts:49-189](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/returns/returns.module.ts#L49-L189), [returns-view.tsx:117,159-162](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/returns/returns-view.tsx#L117).  
- **Recommended Fix:** Validate party & invoice/PO references, forbid restocking `Damaged`/`Expired` returns, deduct `InventoryBatch` on write-off/supplier-return, enforce Quarantine zone transfer for `Quarantined`, and atomically post Customer `CreditNote` / Supplier payable adjustment.

---

### BUG-008 — Delivered Orders Can Be Cancelled Without Stock Reversal & Cancelled Orders Can Be Invoiced
- **Module:** Sales Orders / Invoices  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** An order in `Delivered` / `Dispatched` state (`stockDeducted: true`) can be set to `Cancelled` (`200 OK`) without restoring inventory or voiding its invoice; additionally, clicking `"Generate Sales Invoice"` in the Order Detail Drawer still invoices a `Cancelled` order.  
- **Actual Result (Probe 1 Observed):** `cancelAlreadyDeductedDeliveredOrderStatus: 200`; [orders-view.tsx:703](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/orders/orders-view.tsx#L703) omits `status !== "Cancelled"` and [orders.service.ts:314](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/orders/orders.service.ts#L314) never checks `order.status` or `order.orderType`.  
- **Recommended Fix:** Enforce a strict state-transition matrix on `advanceStatus` and reject `convertToInvoice` on `Cancelled` orders or `Quotation`s.

---

### BUG-009 — Unchecked PO Over-Receiving & Duplicate GRN Submission
- **Module:** Purchasing / Inventory  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** `POST /api/purchases/orders/:id/receive` neither prevents receiving an already-`Received` PO nor caps `casesReceived <= (casesOrdered - alreadyReceived)`. Sending `100 cases` on a `10-case` PO creates 100 cases in inventory and inflates AP 10x. UI also lacks per-line `casesReceived` inputs (preventing partial receipts).  
- **Actual Result (Probe 1 Observed):** `{ overReceiveHttpStatus: 201, orderedCases: 10, receivedCasesRecorded: 100, poStatus: "Received" }`.  
- **Root Cause:** [purchases.service.ts:119-179](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/purchases/purchases.service.ts#L119-L179), [purchases-view.tsx:309-325](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/purchases/purchases-view.tsx#L309-L325).  
- **Recommended Fix:** Validate PO status (`Ordered` / `Partially Received`), reject `casesReceived > remaining`, add partial receiving inputs per line item in UI, and add PO cancellation.

---

### BUG-010 — Credit Notes Can Exceed Invoice Balance, Leaving `totalAmount < paidAmount`
- **Module:** Invoices / AR  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** Issuing a `999,999 LKR` Credit Note against a `36,000 LKR` invoice returns `201`, clamps `totalAmount` at `0`, marks it `Paid`, and subtracts the full `999,999` from `Customer.outstandingBalance` (zeroing AR on other unrelated unpaid invoices).  
- **Actual Result (Probe 1 Observed):** `{ overCreditStatus: 201, overCreditInvoiceTotal: 0 }`.  
- **Root Cause:** [invoices.module.ts:47-85](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/invoices/invoices.module.ts#L47-L85).  
- **Recommended Fix:** Validate `body.amount <= (invoice.totalAmount - invoice.paidAmount)` (or route excess into an explicit customer refund/credit memo).

---

### BUG-011 — Invoice & Payment Receipt Printing Prints Blank / Wrong Page (`no-print` Wrapper)
- **Module:** Invoices / Payments / Shared UI  
- **Severity:** **Critical** | **Priority:** **P1**  
- **Description:** Both Invoice `View / Print` ([invoices-view.tsx:263](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/invoices/invoices-view.tsx#L263)) and Payment Receipt ([payments-view.tsx:491](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/payments/payments-view.tsx#L491)) render inside `<Modal>`, whose outer backdrop div carries class `no-print` ([modal.tsx:42](file:///c:/Projects%20Personal/drinkflow-erp/client/src/components/ui/modal.tsx#L42)). `@media print { .no-print { display: none !important; } }` hides the entire modal contents on `window.print()`.  
- **Recommended Fix:** Add a `printable` prop on `<Modal>` (or Portal printable area outside `.no-print` while hiding background siblings cleanly on print) and test Chrome Save-to-PDF output.

---

### BUG-012 — Hardcoded Date `"2026-11-30"` in `daysUntil()` Corrupts Expiry Alerts
- **Module:** Shared Utils / Inventory / Shell / Reports  
- **Severity:** **Critical** | **Priority:** **P0**  
- **Description:** [utils.ts:44](file:///c:/Projects%20Personal/drinkflow-erp/client/src/lib/utils.ts#L44) defines `daysUntil(isoDate: string, referenceIso = "2026-11-30")`. `InventoryView`, `ErpShell` alerts bell, and `ReportsView` call `daysUntil(b.expiryDate)` without a 2nd argument, evaluating all shelf-life warnings relative to a frozen static date (`2026-11-30`) while `DashboardView` passes `todayStr`—causing conflicting counts across screens.  
- **Recommended Fix:** Default `referenceIso` to today's local ISO date (`toLocalIsoDate()`).

---

### BUG-013 — Excessive Data Exposure (`BootstrapController`) to Low-Privilege Roles
- **Module:** Security / Bootstrap / RBAC  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** Any user with `dashboard:view` (including `Driver`, `Warehouse Staff`, `Sales Staff`) calling `GET /api/bootstrap` receives every supplier, PO, supplier invoice, customer invoice, customer payment, supplier payment, and **all expense records including Employee Salaries**.  
- **Actual Result (Probe 1 Observed):** Logged-in `Driver` received `{ suppliersExposedCount: 1, expensesExposedCount: 1, salaryNoteExposed: "Executive Payroll December" }`.  
- **Root Cause:** [bootstrap.module.ts:47-173](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/bootstrap/bootstrap.module.ts#L47-L173) only gates `users`, `invites`, and `activityLogs` on `users:manage`.  
- **Recommended Fix:** Enforce `hasPermission(...)` scoping per dataset inside `BootstrapController` or replace `/bootstrap` with per-module REST endpoints gated by `*:read`.

---

### BUG-014 — Accounting P&L & Dashboard Revenue Discrepancies (Double/Over-Counting & Missing COD)
- **Module:** Accounting / Dashboard  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:**  
  1. `AccountingView` and `DashboardView` calculate revenue from `SalesOrder` (`status !== "Cancelled"`), counting `Pending Approval` orders and **ignoring `CreditNote`s and `ReturnRecord`s** (`accounting-view.tsx:65`, `dashboard-view.tsx:73`).  
  2. COGS in `AccountingView` uses static `prod.purchasePricePerBottle` instead of batch `unitCostPerBottle` and excludes damaged/expired inventory write-offs (`accounting-view.tsx:80`).  
  3. `Cash on Hand` omits driver COD cash (`DeliveryStop.cashCollected`) (`accounting-view.tsx:39`).  
  4. Working Capital summary omits `supplierPayments` (`accounting-view.tsx:315`).  
- **Recommended Fix:** Derive realized revenue from posted `SalesInvoice`s net of `creditNoteAmount` and Customer Returns, compute FIFO/FEFO batch COGS + write-offs on dispatch/return, and sync Delivery COD receipts into `CustomerPayment`.

---

### BUG-015 — Cross-Line Stock Check Bypass & Ordering of Inactive (`active: false`) SKUs
- **Module:** Sales Orders  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:**  
  1. `OrdersService.createOrder` validates stock per line (`orders.service.ts:61-76`) instead of summing bottles per `productId` across lines (`10 Cases + 5 Bottles` on 10 cases available passes both checks).  
  2. `OrdersService.createOrder` never checks `if (!prod.active)`, allowing sales orders on deactivated/archived products (`Probe 2 Observed: status 201`).  
- **Recommended Fix:** Aggregate total bottles needed per `productId` and reject `prod.active === false` (filtering inactive SKUs from UI order dropdown too).

---

### BUG-016 — Credit Limit Bypass via Multiple Un-Invoiced Credit Orders
- **Module:** Sales Orders / Customers  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** `OrdersService.createOrder` compares `customer.outstandingBalance + totalAmount > customer.creditLimit` (`orders.service.ts:83`). Because `outstandingBalance` only increases on invoice conversion (`convertToInvoice`), creating two or more open un-invoiced Credit Orders exceeds the customer's credit limit completely.  
- **Recommended Fix:** Sum `outstandingBalance` + open non-cancelled un-invoiced `Credit` orders when evaluating `availableCredit` on backend and UI.

---

### BUG-017 — `"Auto-Allocate FIFO"` in Payments Allocates Newest Invoice First (LIFO)
- **Module:** Payments  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** `bootstrap.controller.ts:92` returns `invoices` sorted `createdAt: 'desc'`. `payments-view.tsx:59-70` runs `"Auto-Allocate FIFO"` over `openCustomerInvoices` without re-sorting ascending by `issueDate`/`dueDate`, paying newest invoices before overdue ones.  
- **Recommended Fix:** Sort candidate invoices by `dueDate` / `issueDate` ascending before allocating.

---

### BUG-018 — Reports CSV Export Always Exports Inventory Stock & Expiry Table Mislabels `"Damaged"`
- **Module:** Reports & Analytics  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:**  
  1. `exportCsv` (`reports-view.tsx:66-89`) ignores `report` (`sales`, `brand`, `customer`, `expiry`, `delivery`) and always exports `SKU,Product,Brand,OnHandBottles,AvailableBottles,StockValueLKR`, fails to quote/escape `"` or `,`, and revokes the Blob URL synchronously.  
  2. Expiry tab (`reports-view.tsx:260,289`) shows depleted (`0` stock) batches and tags any batch expiring in `31–60` days with zero damage as **`"Damaged"`**.  
  3. `"Inventory & Movements"` tab displays zero movements and omits date-range filters across all 6 tabs.

---

### BUG-019 — `Dispatched` Orders Stranded in OrdersView & Double-Dispatch Risk in Deliveries
- **Module:** Orders / Deliveries  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** Marking an order `Dispatched` in `OrdersView` removes action buttons (`orders-view.tsx:239`), and `DeliveriesView` only lists `["Confirmed", "Picking & Packing"]` orders (`deliveries-view.tsx:48`), stranding the order. Meanwhile, scheduling an order onto a delivery does not update its status, permitting double-scheduling on multiple trucks.

---

### BUG-020 — Broken `"Unassigned"` Driver Selection & Misleading Fleet Cost KPIs in Vehicles
- **Module:** Vehicles & Drivers  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** [vehicles-view.tsx:297-300](file:///c:/Projects%20Personal/drinkflow-erp/client/src/features/vehicles/vehicles-view.tsx#L297-L300) binds `<Select value={driverId || state.drivers[0]?.id || ""}>`, making `<option value="">Unassigned</option>` impossible to keep selected once any driver exists. Additionally, `VehiclesView` labels `monthlyFuelCost` / `monthlyMaintenanceCost` as `"Monthly"` despite backend storing never-reset lifetime counters, and unlinked fuel expenses appear only in `ExpensesView`.

---

### BUG-021 — `mustChangePassword` Flag Ignored After Admin Provisioning
- **Module:** Security / Auth  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** [admin.module.ts:132](file:///c:/Projects%20Personal/drinkflow-erp/server/src/modules/admin/admin.module.ts#L132) sets `mustChangePassword: true` for admin-created accounts, yet `GET /api/auth/me` omits it and `JwtAuthGuard` allows full ERP write operations (`Probe 1: customerCreateStatusWithoutPwChange: 201`) without changing the temporary password.

---

### BUG-022 — Sole Active Admin Can Self-Demote to `Driver`, Locking Out System Administration
- **Module:** Security / Users & Roles  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** `AdminController.updateUser` prevents deactivating oneself (`status !== 'Active'`), yet allows changing one's own `role` to `'Driver'` (`Probe 3: onlyAdminSelfDemoteToDriverStatus: 200`), leaving zero users with `users:manage` or `settings:manage`.

---

### BUG-023 — Past-Due Invoices Never Transition to `"Overdue"`
- **Module:** Invoices / Dashboard / Shell Alerts  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** Nothing in frontend or backend evaluates `dueDate < today` on `Unpaid`/`Partially Paid` invoices, causing `Overdue Exposure`, Invoices `Overdue` tab, and Shell overdue alerts to show `0` for newly overdue invoices.

---

### BUG-024 — UTC vs Local Timezone Shifts `90D` / `7D` Chart Buckets in UTC+ Regions
- **Module:** Dashboard / Sales Chart / Reports  
- **Severity:** **High** | **Priority:** **P1**  
- **Description:** `sales-performance-chart.tsx:22,75` mixes local `new Date(year, month, 1)` with UTC `.toISOString().slice(0, 10)`, shifting month boundaries back 1 day in UTC+5:30 (`Sri Lanka`)—dropping the last day of each month and counting the previous month's final day. `30D` plots 28 days (`4 × 7d`).

---

### BUG-025..038 — Medium, Low & Architectural Issues Register

| ID | Module | Severity | Description & File Reference |
|---|---|---|---|
| **BUG-025** | Orders, Purchases, Customers, Invoices, Payments, Deliveries, Vehicles, Returns, Expenses, Settings | **Medium** | **Silent mutation failures / hidden error banners:** Handlers ignore `ActionResult.ok` and unconditionally close modals, or render errors behind the `z-50` modal backdrop (`orders-view.tsx:142`, `purchases-view.tsx:290-341`, `customers-view.tsx:145`, `invoices-view.tsx:168`, `payments-view.tsx:80-104`, `deliveries-view.tsx:64-93`, `vehicles-view.tsx:134-170`, `returns-view.tsx:164`, `expenses-view.tsx:101`, `settings-view.tsx:23`). |
| **BUG-026** | Orders, Purchases, Customers, Invoices, Payments, Vehicles, Expenses | **Medium** | **Missing double-submit protection:** No `submitting` state / disabled guards on Create/Receive/Payment/Credit/Expense submit buttons, enabling duplicate GRNs, duplicate orders, and duplicate payments on double-click. |
| **BUG-027** | Orders, Purchases, Customers, Invoices, Payments, Vehicles, Expenses | **Medium** | **Pre-filled dummy values & stale modal state:** `orders` (`qty: 5`), `purchases` (`50 cases`, `BATCH-001`, hardcoded `-12` GRN lot suffix), `customers` (`500000` credit limit on Cash customers), `invoices` (`CN 1000`), `payments` (`50000`/`100000`), `vehicles` (`200`), `expenses` (`25000`). Only `ProductFormModal` and `StockAdjustmentModal` clear defaults properly. |
| **BUG-028** | Purchases, Expenses, Settings | **Medium** | **Unwired UI controls & dead toggles:** `poNotes` missing input (`purchases-view.tsx`); Supplier `address` hardcoded (`purchases-view.tsx:336`); Expenses omits `"Card"` method (`expenses-view.tsx:257`) & Expense Date; Settings omits `defaultCreditTermDays`, ignores `fefoEnabled`/`lowStockAlertsEnabled`, and `formatCurrency` ignores `settings.currency` (`lib/utils.ts:9`). |
| **BUG-029** | Charts (`DeliveryDonutChart`) | **Medium** | Missing rose `<circle>` arc for `Failed` stops (blends into empty track) and renders green dot at 12 o'clock when `onTime === 0` (`delivery-donut-chart.tsx:25-55`). Also `SalesPerformanceChart` causes vertical layout jump on hover and 3.6px unreadable SVG font on mobile. |
| **BUG-030** | Dashboard | **Medium** | `Recent Transactions` takes `.slice(0,2)` per category without date sorting (Returns pushed off list, Supplier Returns show `"Party"`), Fleet card hardcodes emerald `"Operational"` with 0 vehicles (`dashboard-view.tsx:175,647`), `brandTotals` hides loose bottles in `"cases"` mode. |
| **BUG-031** | Expenses / StatusBadge | **Low** | `"Payroll & Warehouse"` KPI omits `"Warehouse"` expenses (`expenses-view.tsx:50`); `StatusBadge` lacks styles for Expense categories, `"Pending Review"`, `"Returned to Supplier"`, `"Income"`, `"Supplier Payment"`. |
| **BUG-032** | Security (`main.ts`, `auth.controller.ts`) | **Medium** | No HTTP security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, exposes `X-Powered-By: Express`), and bodyless `POST` routes (`/auth/logout`, `/auth/logout-all`, `/orders/:id/invoice`, `/admin/users/:id/approve`) accept cross-origin `text/plain` requests (`Probe 3: status 200`). Stored `<script>` tags in `name` (React escapes safely on render, though sanitization recommended). |
| **BUG-033** | Architecture & Scalability (`bootstrap.module.ts`, `data-table.tsx`, `schema.prisma`) | **Medium** | Unpaginated `/api/bootstrap` transfers `121.4 KB` at just 103 SKUs / 202 batches (`46.96ms`) and renders all rows into DOM (`DataTable` lacks pagination); `schema.prisma` lacks indexes on `SalesOrder`, `SalesInvoice`, `PurchaseOrder`, `CustomerPayment`, `DeliveryStop`, `ReturnRecord`. |
| **BUG-034** | Database (`schema.prisma`) | **Medium** | Monetary columns (`totalAmount`, `paidAmount`, `creditLimit`, `unitPrice`, `amount`, etc.) use IEEE-754 `Float` (MySQL `DOUBLE`) instead of fixed-precision `Decimal(12, 2)`. |
| **BUG-035** | Frontend RBAC UI (`erp-shell` vs views) | **Low** | Non-write roles (`Driver`, `Warehouse`, `Accountant`) still see Create/Action buttons in Orders, Purchases, Customers, Invoices, Payments, Deliveries, Vehicles, Returns, Expenses, Dashboard `+ New Order` (only `Products`, `Inventory`, and `ErpShell` sidebar gate properly). |
| **BUG-036** | Inventory & Invoices Search/Filters | **Low** | `InventoryView` Movement History ignores `category` filter (`inventory-view.tsx:149`); `InvoicesView` Credit Notes tab ignores Search input (`invoices-view.tsx:236`) and omits `Invoice #` column. |
| **BUG-037** | Accounting & Purchasing | **Medium** | `AccountingView` reverses Cashbook Debit/Credit labels (`Inflow (Credit)` / `Outflow (Debit)`), omits Invoices/CNs/Returns from Transaction History; `purchases.service.ts:199` hardcodes Supplier Invoice `dueDate = +30 days` ignoring supplier payment terms (`Cash` / `Net 15`). |
| **BUG-038** | Full Stack CRUD Completeness | **Medium** | Zero Edit/Delete/Void/Archive workflows for Orders, Customers, Suppliers, Invoices, Payments, Vehicles, Drivers, Expenses, and Products Delete/Archive. |

---

## 5. Business Logic Findings Summary

- **Bottle/Case Conversions:** `toBottles()` and `splitCasesAndBottles()` work accurately in `Products`, `Inventory`, `StockAdjustmentModal`, and `OrdersService` line allocation (`2 Cases + 5 Bottles = 53 Bottles` reserved accurately on `24 btl/cs` product). However, conversion breaks completely in **`Deliveries`** (`plannedCases` mixes Cases + Bottles; `Partial` ignores delivered counts), **`OrdersView` table count**, and **`DashboardView` brand case-mode totals** (loose bottles omitted).
- **FEFO & Batch Integrity:** `allocateFefoBatches` allocates earliest-expiry batches during order creation, but does not verify `remaining === 0` after the batch loop, allows `deduct_direct` to deduct stock reserved by other orders (`reservedBottles > onHandBottles`), and does not validate `systemSettings.fefoEnabled`.
- **Financial Balancing:** AR (`Customer.outstandingBalance`), Invoices (`SalesInvoice.paidAmount`), Customer Payments (`amount` vs `allocations`), Credit Notes, Returns (`creditAmount`), and Delivery COD cash (`cashCollected`) operate on disconnected update paths rather than a balanced ledger.

---

## 6. UI/UX Improvement Register

| Page / Module | Current Problem | Why It Affects Users | Recommended Improvement | Priority |
|---|---|---|---|---|
| **Global Tables (`DataTable`)** | Renders all rows with no pagination, no keyboard row activation, `aria-sort` missing | Slow DOM at >500 invoices/movements; poor keyboard/mobile usability | Add client/server pagination (25/50 rows), sticky first column or mobile card layout, 3-state sort + `aria-sort` | **High** |
| **Invoices & Payments** | Printable dialogs wrapped inside `.no-print` modal backdrop | Staff cannot print invoices or receipts to PDF/paper | Isolate printable view outside `.no-print` backdrop; include customer TIN, phone, line discount %, and payment allocations | **Critical** |
| **Sales Orders** | `unitPrice` hidden on order lines & detail drawer; errors render behind modal; `qty: 5` pre-filled | Sales reps can't verify unit pricing during calls; errors look like silent freezes | Display live unit price & customer contract badge per line, move error banner inside modal, clear defaults on close | **High** |
| **Purchasing & GRN** | Single SKU per PO; no `casesReceived` input; no PO Notes / Supplier Address inputs | Receiving partial truckloads requires manual math; cannot record multi-SKU vendor bills | Add multi-line PO builder, editable `casesReceived` per line in GRN modal, PO Notes, Supplier Address, and Pay shortcut | **High** |
| **Payments** | Overwrites `allocations` on customer switch without warning; old invoices paid last | Accountants accidentally log unallocated payments and pay newest invoices ahead of overdue ones | Default sort oldest-due-first (FIFO), show `Allocated vs Unallocated` summary pill, and enforce `<= Amount Received` | **High** |
| **Deliveries & Vehicles** | Double-booking routes/drivers possible; `"Unassigned"` driver unselectable; `Failed` stops permanent | Dispatchers double-book trucks and cannot reschedule failed drops | Show load vs truck capacity bar, hide/flag `In Maintenance` & busy vehicles, allow re-dispatching Failed stops, fix Unassigned select | **High** |
| **Dashboard & Charts** | `DeliveryDonutChart` invisible `Failed` arc; `SalesPerformanceChart` shifts layout on hover & shrinks SVG fonts on mobile | Managers miss failed deliveries and mobile charts are unreadable | Render rose `Failed` arc cleanly, float chart tooltip via absolute overlay, simplify mobile X-axis ticks | **Medium** |
| **All Legacy Forms** | Orders, Purchases, Customers, Payments, Credit Notes, Vehicles, Expenses still pre-fill numbers & skip `submitting` states | Staff risk saving wrong default quantities (`50`, `500000`) or double-posting records | Apply the same empty-by-default + inline error + `submitting` spinner pattern used in `ProductFormModal` & `StockAdjustmentModal` | **High** |

---

## 7. Backend & API Findings

- **Endpoint & Validation Gaps:** Missing `PUT`/`PATCH`/`DELETE` lifecycle endpoints across Customers, Suppliers, Orders, Vehicles, Drivers, Invoices, and Payments. Missing server-side authority for order pricing and payment allocations.
- **Transaction & Concurrency Weaknesses:** Non-atomic pre-transaction reads in `OrdersService.createOrder`, race-prone `count() + 1` document numbering across 6 modules causing HTTP `500 P2002`, and unindexed `PrismaClient` queries on foreign keys and status fields.
- **Performance Architecture:** `BootstrapController` executes 22+ `Promise.all` queries dumping unbounded tables (`products`, `batches`, `orders`, `invoices`, `payments`, `expenses`, `deliveries`, `returns`, `customers`, `suppliers`) on every login and every mutation `refreshState()`.

---

## 8. Security Findings

1. **Excessive Data Exposure (`High`):** `GET /api/bootstrap` leaks payroll expenses, AP invoices, and customer payments to `Driver` and non-accounting users (`BUG-013`).
2. **Client-Side Price & Payment Allocation Tampering (`Critical`):** Backend accepts spoofed `unitPrice` (`1 LKR`) on orders (`BUG-006`) and mismatched `allocations` (`50 LKR` clearing `7,200 LKR` debt) (`BUG-003`).
3. **Unenforced Password Rotation & Sole-Admin Lockout (`High`):** `mustChangePassword` flag ignored (`BUG-021`); sole Admin can self-demote to `Driver` (`BUG-022`).
4. **Missing Security Headers & Cross-Origin Simple POST Exposure (`Medium`):** No `helmet` headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `X-Powered-By: Express` exposed), and bodyless `POST` routes (`/auth/logout`, `/orders/:id/invoice`, `/admin/users/:id/approve`) succeed (`200 OK`) on cross-origin `text/plain` POST requests (`BUG-032`).
5. **User Enumeration Signals (`Low`):** `/api/auth/login` distinguishes non-existent/wrong password (`401`) vs Pending (`403`) vs Locked (`403`).
6. **Verified Positive Controls:** Unauthenticated ERP endpoints enforce `401`; RBAC role matrix (`Sales -> CreateProduct`, `Warehouse -> CreateOrder`, `Accountant -> AdjustStock`, `Manager -> Settings`, `Driver -> Return`) enforces `403`; login rate limiting enforces `429`; passwords use Argon2id (`$argon2id$`) and never leak `passwordHash`; refresh rotation + replay detection revokes sessions cleanly.

---

## 9. Performance Findings (Measured)

| Measurement | Condition | Observed Value | Risk / Bottleneck |
|---|---|---|---|
| `GET /api/bootstrap` Latency & Size (`qa-probe.mjs`) | `103` products, `202` inventory batches, clean orders | **`46.96 ms`**, **`121,385 bytes` (~121 KB)** JSON | Re-fetched after **every single mutation** in `ErpProvider.runMutation`. At 2,000 invoices/orders + 5,000 movements, payload will balloon to multi-MB causing slow UI renders and DB full scans. |
| Next.js Login Page Cold/Warm SSR (`GET /login`) | Local Next.js 16.4.6 dev server | **`286 ms`** (`HTTP 200`) | Clean performance. |
| Next.js Signup Page (`GET /signup`) | Local Next.js 16.4.6 dev server | **`331 ms`** (`HTTP 200`) | Clean performance. |
| Next.js `proxy.ts` Unauth Redirect (`GET /`..`/settings`, 16 routes) | Local Next.js 16.4.6 without auth cookies | **`14–36 ms`** (`HTTP 307` -> `/login`) | Fast optimistic cookie gating. |
| `Oxlint --type-aware` + Vitest Suite | `server/` (`43` files, unit + E2E) | Lint `702 ms`; E2E `11.13 s` | Fast build/test pipeline. |

---

## 10. Missing Features & Business Requirements

### Confirmed Missing Functionality (Critical for Beverage Distribution)
- **Tax / VAT / NBT /SSCL Handling:** No VAT percentage, tax breakdown, or tax-inclusive/exclusive calculation on POs, Orders, or Invoices (despite `taxId` existing in Settings).
- **Per-Line Partial Delivery & Truck Reconciliation Settlement:** No per-SKU case+bottle delivery entry, returnable empty crate/glass bottle tracking (huge in Sri Lankan soft-drink/beer distribution), or Driver End-of-Day Cash Handover -> `CustomerPayment` posting.
- **Edit / Void / Archive Lifecycle:** No ability to edit quotations/customers/suppliers/vehicles/drivers, void posted invoices properly, reverse erroneous payments, or soft-archive products safely.
- **Overdue Automation & Aging Buckets:** Automatic `Overdue` status transitions and 30/60/90-day AR/AP aging calculation.
- **True Server Pagination, Search & Audit Reporting:** Backend query pagination and PDF invoice generation (`pdfkit` / headless PDF or fixed print stylesheet).

### Recommended Future Functionality
- Barcode scanner input mode for fast GRN receiving & POS/order picking.
- Route optimization & vehicle load-sheet printing (cases + loose bottles picker manifest per truck).
- Automated credit-hold release workflow (Manager approval override for over-credit orders).
- Scheduled database backup & expired `RefreshSession` cleanup cron.

### Requires Business-Owner Confirmation
- Should `Customer.customDiscountPct` stack on top of `CustomerProductPrice` special case rates, or should special case price replace standard discounting?
- For `Cash` customers on `Partial Delivery`, should the invoice be generated strictly for `deliveredQty` (deliver-then-invoice) or issued upfront with an auto-credit note for short-shipped cases?
- Do you track returnable empty crates/glass shells separately with refundable bottle deposits?

---

## 11. Test Coverage Summary

*(Only directly executed tests and inspected code are counted; blocked Chrome interactive tests are counted honestly as Blocked.)*

- **Total Modules Discovered:** `17`
- **Modules Tested (API / Static Code / SSR HTTP):** `17` (`Auth`, `Users`, `Settings`, `Dashboard`, `Products`, `Inventory`, `Purchases`, `Orders`, `Customers`, `Invoices`, `Payments`, `Deliveries`, `Vehicles`, `Returns`, `Expenses`, `Accounting`, `Reports`)
- **Modules Fully Passing End-to-End Without Defects:** `0` (all modules had at least Medium/High UX or transactional findings, though `Auth` core token flow and `Products`/`Inventory` modals are close)
- **Modules Partially Passed / Blocked on Live Interactive Chrome Browser DOM Check:** All `17` (automated `chrome_devtools` browser audit blocked by missing Chrome remote debugging session)

| Category | Executed | Passed | Failed (Confirmed Bugs Found) | Blocked |
|---|---|---|---|---|
| Existing Vitest Unit & E2E Suites (`app.e2e-spec.ts`, `workflow.e2e-spec.ts`, `app.controller.spec.ts`) | 5 | 5 | 0 | 0 |
| QA Business Logic, Security & Concurrency Probes (`qa-probe.mjs`, `qa-probe-2.mjs`, `qa-probe-3.mjs`) | 24 | 8 *(Auth 401, RBAC 403 matrix, Login 429 throttle, Pre-GRN zero stock, Mixed 53-btl reserve, Inactive 0-stock block, Zod 400 validation, Scale latency)* | 16 *(Driver `/bootstrap` leak, `mustChangePassword` bypass, Over-receive PO, Client price tamper `1 LKR`, Inactive stocked SKU ordered, Mixed stop `plannedCases=7`, Partial delivery 100% deduct + 0 cash sync, Expired restock + Ghost write-off + 0 Return CN, Over-credit note, `50 LKR` payment clearing `7,200` invoice, Concurrent `500 P2002` + Qtn oversell `96>60`, Cancelled delivered order & re-invoicing, Sole Admin self-demotion, Cross-origin bodyless POST, Missing security headers)* | 0 |
| Live HTTP Route & API Health Checks (`localhost:3000` & `:5000`) | 19 | 19 | 0 | 0 |
| Live Chrome DevTools Responsive & Visual Interaction Suite (Desktop/Laptop/Tablet/Mobile) | 0 *(Attempted, connection failed)* | 0 | 0 | 1 suite (`DevToolsActivePort` missing) |
| **Total Counted Automated Checks** | **48 executed** (+1 suite blocked) | **32** | **16** | **1 suite** |
| **Executed Pass Rate (`Passed / Executed`)** | **66.7%** | — | — | *(UI DOM audit unverified until Chrome remote debug connected)* |

---

## 12. Recommended Fix Roadmap

### Phase 1 — Critical Fixes (Data Integrity, Security & Financial Accuracy)
1. Compute authoritative order pricing, customer discounts, and special contract rates exclusively server-side (`OrdersService`).
2. Add atomic DB sequences replacing `count() + 1` document numbering + `SELECT ... FOR UPDATE` row locking inside stock reservation/deduction transactions, enforcing `reservedBottles <= onHandBottles` and `remaining === 0` after FEFO allocation (`erp-helpers.ts`, `OrdersService`, `PurchasesService`).
3. Enforce state-transition machine on Sales Orders (`Quotation -> Confirmed -> ... -> Dispatched/Delivered`), aggregate stock across lines, block inactive SKUs, count open un-invoiced credit orders in credit limit, and forbid cancelling already-deducted/invoiced orders (`OrdersService`).
4. Validate `sum(allocations) <= payment.amount` and `alloc.amount <= due`, fix FIFO invoice sort ascending, and block Credit Notes exceeding unpaid balance (`PaymentsModule`, `InvoicesModule`).
5. Fix PO over-receiving limits + partial line receiving (`PurchasesService`), Partial Delivery bottle deduction + COD Cash posting (`DeliveriesModule`), Return stock & AR/AP sync + Expired restock block (`ReturnsModule`).
6. Fix `daysUntil()` hardcoded `"2026-11-30"` (`client/src/lib/utils.ts`) and `.no-print` modal print blocker (`modal.tsx` / `invoices-view.tsx` / `payments-view.tsx`).

### Phase 2 — High-Priority Security, Business Logic & Ledger Consistency
1. Split `/api/bootstrap` into permission-scoped paginated REST endpoints (`GET /api/products`, `/orders`, `/invoices`, etc.) so `Driver` / `Sales` / `Warehouse` never receive Payroll or Supplier AP data.
2. Enforce `mustChangePassword` redirect/API guard, prevent self-demotion of the last active Admin, add `helmet()` + CSRF/Origin verification on state-changing requests.
3. Reconcile Accounting P&L & Dashboard calculations (net Credit Notes & Returns, use batch FIFO/FEFO `unitCostPerBottle`, include Delivery COD cash, respect `lowStockAlertsEnabled`, exclude inactive SKUs and unconfirmed orders, fix UTC+ chart date math, compute `Overdue` status).
4. Build Customer, Supplier, Order, Vehicle, Driver, and Product Edit/Archive/Void flows.

### Phase 3 — UI/UX & Workflow Improvements
1. Clear pre-filled dummy defaults (`5`, `50`, `500000`, `50000`, `1000`, `25000`), add `submitting` double-click guards, and surface inline errors inside **all** modals/drawers.
2. Fix Reports tab-specific CSV export & Expiry/Damage badges; fix `DeliveryDonutChart` `Failed` segment; fix Vehicles `"Unassigned"` driver selection & load vs capacity bar in Deliveries.
3. Gate all module Write/Create buttons via `hasPermission(...)` cleanly.
4. Enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) and run full Desktop/Tablet/Mobile DOM & overflow visual verification across all 17 routes.

### Phase 4 — Performance & Database Architecture
1. Migrate money columns from IEEE-754 `Float` to `Decimal(12, 2)` and convert ISO string dates to `DATE`/`DATETIME` with composite indexes (`customerId, status`, `dueDate`, `supplierId, status`, `productId, createdAt`).
2. Add server-side pagination, search, sorting, and filtering to `DataTable` and backend list endpoints to replace full-DB bootstrap reloads.

### Phase 5 — Future Enhancements
- VAT / tax breakdown engine, returnable crate/shell deposit ledger, driver route manifest PDF + signature capture, automated overdue reminders, and manager credit-override approvals.

---

## 13. Final Production Readiness Assessment

**Verdict: `Not Ready for Production`**

### Supporting Evidence
While authentication primitives (`Argon2id`, `HttpOnly` JWT/refresh rotation, rate limiting, role permissions) and recently refactored `ProductFormModal` / `StockAdjustmentModal` screens operate reliably, live execution against the real NestJS + MariaDB backend confirmed **12 Critical and 12 High severity failures** that directly compromise real commercial operations:
- Staff can tamper order prices (`1 LKR`) and payment allocations (`50 LKR` marking a `7,200 LKR` invoice `Paid`) over the API.
- Partial deliveries deduct 100% of inventory while dropping driver COD cash, mixed case/bottle deliveries miscalculate stop loads, and Quotation conversions leave `reservedBottles > onHandBottles` (`96 > 60`).
- Concurrent orders throw `HTTP 500` duplicate-key crashes.
- Return write-offs fail to reduce batch stock, expired goods can be restocked, and neither returns nor credit limits stay financially consistent across invoices/customers/suppliers.
- Invoice & payment receipt printing outputs blank modals under `.no-print`, and `GET /api/bootstrap` exposes Payroll expenses to Driver accounts.

Complete **Phase 1 and Phase 2** before opening UAT with warehouse, sales, and accounting teams.

---

## 14. Remediation & Counter POS Release Summary (Updated 2026-12-01)

Following the audit above, all **Critical** and **High** backend transactional, security, database precision, and frontend UX defects (`BUG-001` through `BUG-038`) have been remediated across both `server/` and `client/`, and the new **Counter POS & Order Dispatch (`/pos`)** module has been implemented.

### Summary of Fixes & Enhancements Applied
- **Database Schema & Precision (`server/prisma/schema.prisma`, migration `20261201091440_prod_hardening_pos`):**
  - Migrated all monetary columns (`Product`, `InventoryBatch`, `PurchaseOrder`, `SalesOrder`, `SalesInvoice`, `CreditNote`, `CustomerPayment`, `SupplierInvoice`, `DeliveryStop`, `ReturnRecord`, `ExpenseRecord`, `SystemSetting`, etc.) to `Decimal(14, 2)` and added composite query indexes.
  - Added `DocumentSequence` atomic counters, `DeliveryStopItem`, `Customer.creditBalance` & `active`, `Supplier.active`, `CustomerPayment.status`, `SalesOrder.channel` & `taxAmount`, `SalesInvoice.taxAmount`, `SystemSetting.taxRatePct`, and `DeliveryStop.plannedBottles` / `deliveredBottles`.
- **Backend API & Transactional Integrity (`server/src/`):**
  - Row-locked FEFO/FIFO stock allocation (`SELECT ... FOR UPDATE`), skipping `Quarantine Zone` and enforcing available stock bounds across concurrent orders.
  - Server-authoritative order pricing, credit-limit exposure check across un-invoiced orders, strict order state transitions, PO partial/over-receiving guards & cancellation, Invoice Credit Note bounds & Void workflow, Payment allocation validation, advance credit balance tracking & Payment Reversal, Delivery capacity checks & partial stop `deliveredItems` / COD auto-payment sync, and Return inspection rules (blocking Expired/Damaged restock, adjusting actual batches on Quarantine/Write-off/Supplier Return, posting Credit Notes/AR/AP).
  - Security & RBAC hardening: permission-scoped `/api/bootstrap` dataset filtering, `helmet()` security headers, `Origin` CSRF check, `mustChangePassword` API guard, sole-Admin self-demotion lock, and `pos:access` permission.
  - Added `PosModule` (`POST /api/pos/checkout` for Walk-in / Registered Counter Sales with instant FEFO deduction & invoice/receipt generation, and `POST /api/pos/dispatch-order/:orderId` for counter pickup dispatch).
- **Frontend UI/UX & New Counter POS (`client/src/`):**
  - Built `/pos` (`client/src/features/pos/pos-view.tsx`) with barcode/SKU search, live stock availability, Case/Bottle cart adjustments, Tax preview, Cash tendered/Change due calculator, pickup dispatch queue, and printable counter receipts.
  - Fixed modal printing via React Portal (`Modal printable` in `modal.tsx` + `globals.css`), fixed `daysUntil()` local-date math in `utils.ts`, added pagination & 3-state sorting to `DataTable`, fixed `DeliveryDonutChart` (`Failed` arc) & `SalesPerformanceChart` (local TZ, net revenue, `useId`), reconciled `Dashboard`, `Accounting` (P&L/COGS/Reversed exclusion), and `Reports` (tab-specific CSV, Expiry badges, date range), added Edit/Cancel/Void/Reverse/Archive/Delete lifecycles, cleared dummy form defaults, added double-submit guards, and gated all write UI actions by permissions.
- **Verification Results (Post-Fix):**
  - `server/`: `tsc --noEmit`, `oxlint --type-aware` (0 warnings, 0 errors), `nest build`, `vitest run`, and full E2E suite (`app.e2e-spec.ts` + `workflow.e2e-spec.ts` against `drinkflow_erp_test`, covering POS checkout/pickup & regression assertions for concurrency, over-receive, price tampering, over-credit, payment allocation, damaged restock, and partial delivery COD sync) all **passed**.
  - `client/`: `tsc --noEmit` and `eslint` **passed (0 errors, 0 warnings)**; all 18 Next.js App Router pages (`/`, `/pos`, `/orders`, etc.) and live NestJS health/POS auth guards verified **HTTP 200 / 401**.
