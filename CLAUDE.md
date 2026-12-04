# DrinkFlow ERP

Beverage distribution ERP. Monorepo: `client/` (Next.js, React, Tailwind) + `server/` (NestJS ESM, Prisma, MySQL).
Read `client/AGENTS.md` / `server/AGENTS.md` only when touching framework-specific APIs.

## Layout
- Server modules: `server/src/modules/<name>/{controller,service,module}.ts`. Shared money/stock logic: `server/src/common/erp-helpers.ts` (cents math, FEFO allocation, doc numbers, invoices, payments).
- Client features: `client/src/features/<name>/*-view.tsx`. All API calls + global state: `client/src/store/erp-store.tsx`. Types: `client/src/types/erp.ts`.
- Client loads everything via `GET /api/bootstrap`; there are no per-module list endpoints.
- Schema: `server/prisma/schema.prisma`.

## Conventions
- Money: compute in integer cents (`toCents`/`fromCents`/`percentOfCents`); server recomputes all prices/totals, never trusts client.
- Validation: Zod schemas in controllers via `@Body({ schema })`. Auth: `@RequirePermissions('x:y')`; Admin role / `*` = all.
- Stock in bottles ("ea"); units Pack/Carton/Case convert via `toBottles`. Reserve on confirm, deduct on dispatch.
- Order status machine: `VALID_TRANSITIONS` in `orders.service.ts`; client mirror `NEXT_STAGE_MAP` in `order-detail-drawer.tsx`.
- Order flow (simplified, no fulfilment tracking): Draft/Quotation → [Pending Approval] → Confirmed (reserves stock) → Completed (deducts stock + auto-creates invoice). On Hold/Cancel/Reject side states. Full payment auto-completes. Cash orders check out via POS (`/pos?order=<id>`).
- Orders UI: table has no action buttons (row click opens drawer); drawer has one primary next-step button + "More" menu.
- Discounts: rep limit = max(customer discount, 15%); above that → `Pending Approval`, approvable only with `orders:high_discount`. Hard cap 50%.
- Every mutation runs in `prisma.$transaction` and calls `recordActivity`.

## Commands (run from the package dir)
- Typecheck: `npx tsc --noEmit` (client and server)
- Server e2e: `npx vitest run --config vitest.config.e2e.ts [file]` — uses `drinkflow_erp_test` DB and wipes it
- Server unit: `npx vitest run`; lint: `npm run lint`

## Token hygiene
- Don't read node_modules, .next, dist, src/generated, or migrations unless asked.
- Large files (>800 lines: `pos-view.tsx`, `orders.service.ts`, `order-form-modal.tsx`, `erp-store.tsx`): grep first, then read by offset/limit.
