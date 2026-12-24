import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';

export type PrismaTx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

export function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Exact integer minor-unit (cents) arithmetic to avoid floating-point drift in financial totals.
 */
export function toCents(value: unknown): number {
  return Math.round((toNumber(value) + Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function percentOfCents(cents: number, pct: number): number {
  return Math.round((cents * pct) / 100);
}

export function roundMoney(value: number): number {
  return fromCents(toCents(value));
}

export type PackagingUnit = 'Case' | 'Carton' | 'Pack' | 'Bottle';

export interface ProductPackagingConfig {
  bottlesPerCase: number;
  bottlesPerCarton?: number;
  bottlesPerPack?: number;
  sellingPricePerBottle?: unknown;
  wholesalePricePerCase?: unknown;
  packPrice?: unknown;
  cartonPrice?: unknown;
}

export function getBottlesPerUnit(
  packaging: number | ProductPackagingConfig,
  unit: string,
): number {
  if (typeof packaging === 'number') {
    return unit === 'Case' ? Math.max(1, packaging) : 1;
  }
  if (unit === 'Case') return Math.max(1, packaging.bottlesPerCase);
  if (unit === 'Carton') return Math.max(1, packaging.bottlesPerCarton ?? 12);
  if (unit === 'Pack') return Math.max(1, packaging.bottlesPerPack ?? 6);
  return 1;
}

export function resolveProductUnitPriceCents(
  product: ProductPackagingConfig,
  unit: string,
  contractCasePrice?: number,
): number {
  const caseCents = toCents(contractCasePrice ?? product.wholesalePricePerCase);
  const bottleCents = toCents(product.sellingPricePerBottle);
  if (unit === 'Case') return caseCents;
  if (unit === 'Carton') {
    if (product.cartonPrice !== null && product.cartonPrice !== undefined) {
      return toCents(product.cartonPrice);
    }
    const perCase = Math.max(1, product.bottlesPerCase);
    const perCarton = Math.max(1, product.bottlesPerCarton ?? 12);
    return Math.round((caseCents * perCarton) / perCase);
  }
  if (unit === 'Pack') {
    if (product.packPrice !== null && product.packPrice !== undefined) {
      return toCents(product.packPrice);
    }
    return bottleCents * Math.max(1, product.bottlesPerPack ?? 6);
  }
  return bottleCents;
}

function toLocalIsoParts(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString();
}

export function todayIso(): string {
  return toLocalIsoParts().slice(0, 10);
}

export function nowTimestamp(): string {
  return toLocalIsoParts().slice(0, 19);
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return toLocalIsoParts(dt).slice(0, 10);
}

export function toBottles(
  packaging: number | ProductPackagingConfig,
  unit: string,
  qty: number,
): number {
  return qty * getBottlesPerUnit(packaging, unit);
}

export interface ActorInfo {
  id: string;
  name: string;
  role: string;
  permissions?: readonly string[];
}

export async function nextDocNumber(
  tx: PrismaTx,
  sequenceKey: string,
  displayPrefix: string,
  pad = 3,
): Promise<string> {
  const seq = await tx.documentSequence.upsert({
    where: { prefix: sequenceKey },
    create: { prefix: sequenceKey, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
  });
  return `${displayPrefix}-${String(seq.lastValue).padStart(pad, '0')}`;
}

export async function ensureBaseDefaults(prisma: PrismaService): Promise<void> {
  const settings = await prisma.systemSetting.findUnique({
    where: { id: 'default' },
  });
  if (!settings) {
    await prisma.systemSetting.create({
      data: {
        id: 'default',
        companyName: 'DrinkFlow Distributors',
        currency: 'LKR',
        warehouseName: 'Central Distribution Warehouse',
        warehouseAddress: 'Colombo, Sri Lanka',
        taxId: '',
        taxRatePct: 0,
        defaultCreditTermDays: 15,
        fefoEnabled: true,
        blockOverCreditLimit: true,
        lowStockAlertsEnabled: true,
        openingCashBalance: 0,
        openingBankBalance: 0,
      },
    });
  }
}

export async function syncOverdueInvoices(prisma: PrismaService): Promise<void> {
  const today = todayIso();
  await prisma.salesInvoice.updateMany({
    where: {
      status: { in: ['Unpaid', 'Partially Paid'] },
      dueDate: { lt: today },
    },
    data: { status: 'Overdue' },
  });
}

export async function recordActivity(
  tx: PrismaTx,
  actor: ActorInfo,
  module: string,
  action: string,
  details: string,
): Promise<void> {
  await tx.activityLog.create({
    data: {
      timestamp: nowTimestamp().replace('T', ' ').slice(0, 16),
      userName: actor.name,
      role: actor.role,
      module,
      action,
      details,
    },
  });
}

/**
 * A lorry can go out several times in one day (Trip 1, Trip 2, ...); all of them are
 * settled together at End Day. Returns the next trip number, refusing to add
 * today's load to an earlier day that was never ended.
 */
export async function nextTripLoadNumber(
  tx: PrismaTx,
  trip: { id: string; tripDate: string; tripNumber: string },
  vehicleLabel: string,
): Promise<number> {
  // Locking read, so two simultaneous loads cannot take the same number.
  const active = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM \`RouteTripLoad\` WHERE tripId = ${trip.id} AND cancelledAt IS NULL FOR UPDATE
  `;
  if (active.length > 0 && trip.tripDate !== todayIso()) {
    throw new BadRequestException(
      `${vehicleLabel} still has ${trip.tripDate} open (${trip.tripNumber}). End that day before loading it again.`,
    );
  }
  return active.length + 1;
}

export interface BatchAllocation {
  batchId: string;
  bottles: number;
}

interface LockedBatchRow {
  id: string;
  onHandBottles: number;
  reservedBottles: number;
  quarantined: number | boolean;
  expiryDate: string;
  receivedDate: string;
}

/**
 * Net bottles each batch still holds in reserve for one document (order /
 * held bill), read from its ORDER_RESERVATION and RESERVATION_RELEASE stock
 * movements. Sign is ignored because orders log reservations as positive and
 * POS holds log them as negative.
 */
async function reservedBatchesForReference(
  tx: PrismaTx,
  productId: string,
  reference: string,
): Promise<Map<string, number>> {
  const movements = await tx.stockMovement.findMany({
    where: {
      productId,
      reference,
      batchId: { not: null },
      type: { in: ['ORDER_RESERVATION', 'RESERVATION_RELEASE'] },
    },
    select: { batchId: true, type: true, quantityBottles: true },
  });
  const net = new Map<string, number>();
  for (const m of movements) {
    const qty = Math.abs(m.quantityBottles);
    const delta = m.type === 'ORDER_RESERVATION' ? qty : -qty;
    net.set(m.batchId!, (net.get(m.batchId!) ?? 0) + delta);
  }
  return net;
}

/**
 * FEFO / FIFO batch stock allocator using FOR UPDATE row locking inside a transaction.
 *
 * For 'release' and 'deduct_with_release', pass `reference` (the order number
 * that made the reservation). The batches that reference actually reserved are
 * used first, so other orders' reservations are left alone. Any remainder not
 * covered by the ledger (legacy data) falls back to plain FEFO.
 */
export async function allocateFefoBatches(
  tx: PrismaTx,
  productId: string,
  bottles: number,
  mode: 'reserve' | 'release' | 'deduct_with_release' | 'deduct_direct',
  options?: {
    strict?: boolean;
    useFefo?: boolean;
    excludeQuarantine?: boolean;
    reference?: string;
  },
): Promise<BatchAllocation[]> {
  if (bottles <= 0) return [];

  const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
    SELECT id, onHandBottles, reservedBottles, quarantined, expiryDate, receivedDate
    FROM \`InventoryBatch\`
    WHERE productId = ${productId}
    ORDER BY expiryDate ASC, receivedDate ASC
    FOR UPDATE
  `;

  const useFefo = options?.useFefo ?? true;
  const excludeQuarantine = options?.excludeQuarantine ?? mode !== 'release';
  const strict = options?.strict ?? true;

  const sorted = [...lockedBatches].sort((a, b) =>
    useFefo
      ? a.expiryDate.localeCompare(b.expiryDate)
      : a.receivedDate.localeCompare(b.receivedDate),
  );
  // Mutable working copy so several passes see each other's changes.
  const state = new Map(
    sorted.map((b) => [
      b.id,
      { onHand: b.onHandBottles, reserved: b.reservedBottles, changed: false },
    ]),
  );
  const taken = new Map<string, number>();
  let remaining = bottles;

  const take = (batchId: string, qty: number, onHandDelta: number, reservedDelta: number) => {
    const s = state.get(batchId)!;
    s.onHand += onHandDelta * qty;
    s.reserved = Math.max(0, s.reserved + reservedDelta * qty);
    s.changed = true;
    taken.set(batchId, (taken.get(batchId) ?? 0) + qty);
    remaining -= qty;
  };
  const isQuarantined = (b: LockedBatchRow) => Boolean(Number(b.quarantined));

  // Pass 1: consume this document's own reservations, exactly where they sit.
  if (
    options?.reference &&
    (mode === 'release' || mode === 'deduct_with_release')
  ) {
    const own = await reservedBatchesForReference(tx, productId, options.reference);
    for (const b of sorted) {
      if (remaining <= 0) break;
      const mine = own.get(b.id) ?? 0;
      if (mine <= 0) continue;
      const s = state.get(b.id)!;
      if (mode === 'release') {
        const qty = Math.min(mine, s.reserved, remaining);
        if (qty > 0) take(b.id, qty, 0, -1);
      } else {
        // Quarantine after reserving doesn't block the order that already holds it.
        const qty = Math.min(mine, s.reserved, s.onHand, remaining);
        if (qty > 0) take(b.id, qty, -1, -1);
      }
    }
  }

  // Pass 2: generic FEFO for whatever is left.
  const eligible = sorted.filter((b) => !(excludeQuarantine && isQuarantined(b)));
  if (mode === 'deduct_with_release' && options?.reference) {
    // Ledger didn't cover it: prefer free stock before touching others' reservations.
    for (const b of eligible) {
      if (remaining <= 0) break;
      const s = state.get(b.id)!;
      const qty = Math.min(Math.max(0, s.onHand - s.reserved), remaining);
      if (qty > 0) take(b.id, qty, -1, 0);
    }
  }
  for (const b of eligible) {
    if (remaining <= 0) break;
    const s = state.get(b.id)!;
    let qty = 0;
    if (mode === 'reserve') {
      qty = Math.min(Math.max(0, s.onHand - s.reserved), remaining);
      if (qty > 0) take(b.id, qty, 0, 1);
    } else if (mode === 'release') {
      qty = Math.min(s.reserved, remaining);
      if (qty > 0) take(b.id, qty, 0, -1);
    } else if (mode === 'deduct_with_release') {
      qty = Math.min(s.onHand, remaining);
      if (qty > 0) take(b.id, qty, -1, -1);
    } else {
      // Direct deduction must never consume stock already reserved for other orders
      qty = Math.min(Math.max(0, s.onHand - s.reserved), remaining);
      if (qty > 0) take(b.id, qty, -1, 0);
    }
  }

  if (strict && remaining > 0 && mode !== 'release') {
    throw new BadRequestException(
      `Insufficient unreserved inventory to fulfill ${bottles} bottles (${remaining} bottles short).`,
    );
  }

  const allocations: BatchAllocation[] = [];
  for (const b of sorted) {
    const s = state.get(b.id)!;
    if (!s.changed) continue;
    await tx.inventoryBatch.update({
      where: { id: b.id },
      data: { onHandBottles: s.onHand, reservedBottles: s.reserved },
    });
    allocations.push({ batchId: b.id, bottles: taken.get(b.id)! });
  }
  return allocations;
}

export const CUSTOMER_PAYMENT_METHODS = [
  'Cash',
  'Bank Transfer',
  'Cheque',
  'Card',
  'Online Payment',
  'Customer Credit',
] as const;

export type CustomerPaymentMethod = (typeof CUSTOMER_PAYMENT_METHODS)[number];

export interface ApplyCustomerPaymentParams {
  customerId: string;
  method: CustomerPaymentMethod;
  type?: 'Payment' | 'Refund';
  amount: number;
  allocations?: { invoiceId: string; amount: number }[];
  autoAllocate?: boolean;
  reference?: string;
  idempotencyKey?: string;
  activityModule?: string;
}

/**
 * Shared atomic helper to record a customer payment/refund, allocate to invoices
 * (explicitly or oldest-first FIFO), and update customer AR & credit balances.
 */
export async function applyCustomerPaymentInTx(
  tx: PrismaTx,
  params: ApplyCustomerPaymentParams,
  actor: ActorInfo,
) {
  const paymentCents = toCents(params.amount);
  if (paymentCents <= 0) {
    throw new BadRequestException('Payment amount must be greater than zero');
  }
  const paymentAmount = fromCents(paymentCents);
  const paymentType = params.type ?? 'Payment';
  const isRefund = paymentType === 'Refund';

  if (params.idempotencyKey) {
    const existingIdem = await tx.customerPayment.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
      include: { allocations: true },
    });
    if (existingIdem) {
      return {
        ok: true,
        message: `${existingIdem.receiptNumber} already recorded.`,
        payment: {
          ...existingIdem,
          amount: toNumber(existingIdem.amount),
          allocations: existingIdem.allocations.map((a) => ({
            ...a,
            amount: toNumber(a.amount),
          })),
        },
      };
    }
  }

  const customer = await tx.customer.findUnique({
    where: { id: params.customerId },
  });
  if (!customer) throw new NotFoundException('Customer not found');

  if (isRefund) {
    const creditAvailCents = toCents(customer.creditBalance);
    if (paymentCents > creditAvailCents) {
      throw new BadRequestException(
        `Refund (LKR ${paymentAmount.toLocaleString()}) exceeds customer's available credit balance (LKR ${fromCents(creditAvailCents).toLocaleString()}).`,
      );
    }
  } else if (params.method === 'Customer Credit') {
    const creditAvailCents = toCents(customer.creditBalance);
    if (paymentCents > creditAvailCents) {
      throw new BadRequestException(
        `Customer Credit payment (LKR ${paymentAmount.toLocaleString()}) exceeds available credit balance (LKR ${fromCents(creditAvailCents).toLocaleString()}).`,
      );
    }
  }

  let validAllocs: { invoiceId: string; amountCents: number; amount: number }[] =
    [];

  if (!isRefund) {
    // Merge any duplicate invoice entries cleanly
    const mergedByInv = new Map<string, number>();
    for (const a of params.allocations ?? []) {
      const c = toCents(a.amount);
      if (c > 0) {
        mergedByInv.set(a.invoiceId, (mergedByInv.get(a.invoiceId) ?? 0) + c);
      }
    }

    if (mergedByInv.size > 0) {
      validAllocs = Array.from(mergedByInv.entries()).map(
        ([invoiceId, amountCents]) => ({
          invoiceId,
          amountCents,
          amount: fromCents(amountCents),
        }),
      );
    } else if (params.autoAllocate) {
      const openInvoices = await tx.salesInvoice.findMany({
        where: {
          customerId: params.customerId,
          status: { notIn: ['Voided', 'Paid'] },
        },
        orderBy: [{ issueDate: 'asc' }, { invoiceNumber: 'asc' }],
      });
      let remainingCents = paymentCents;
      for (const inv of openInvoices) {
        if (remainingCents <= 0) break;
        const dueCents = Math.max(
          0,
          toCents(inv.totalAmount) - toCents(inv.paidAmount),
        );
        if (dueCents <= 0) continue;
        const takeCents = Math.min(dueCents, remainingCents);
        validAllocs.push({
          invoiceId: inv.id,
          amountCents: takeCents,
          amount: fromCents(takeCents),
        });
        remainingCents -= takeCents;
      }
    }

    const totalAllocatedCents = validAllocs.reduce(
      (sum, a) => sum + a.amountCents,
      0,
    );
    if (totalAllocatedCents > paymentCents) {
      throw new BadRequestException(
        `Total allocated amount (LKR ${fromCents(totalAllocatedCents).toLocaleString()}) cannot exceed payment received (LKR ${paymentAmount.toLocaleString()}).`,
      );
    }

    for (const alloc of validAllocs) {
      const inv = await tx.salesInvoice.findUnique({
        where: { id: alloc.invoiceId },
      });
      if (!inv || inv.customerId !== params.customerId) {
        throw new BadRequestException(
          'Allocated invoice does not exist for this customer.',
        );
      }
      if (inv.status === 'Voided' || inv.status === 'Paid') {
        throw new BadRequestException(
          `Cannot allocate payment to ${inv.invoiceNumber} (${inv.status}).`,
        );
      }
      const invDueCents = Math.max(
        0,
        toCents(inv.totalAmount) - toCents(inv.paidAmount),
      );
      if (alloc.amountCents > invDueCents) {
        throw new BadRequestException(
          `Allocation (LKR ${alloc.amount.toLocaleString()}) exceeds balance due (LKR ${fromCents(invDueCents).toLocaleString()}) on ${inv.invoiceNumber}.`,
        );
      }
    }

    for (const alloc of validAllocs) {
      const inv = await tx.salesInvoice.findUnique({
        where: { id: alloc.invoiceId },
      });
      if (!inv) continue;
      const invTotalCents = toCents(inv.totalAmount);
      const nextPaidCents = Math.min(
        invTotalCents,
        toCents(inv.paidAmount) + alloc.amountCents,
      );
      const nextStatus =
        nextPaidCents >= invTotalCents ? 'Paid' : 'Partially Paid';
      await tx.salesInvoice.update({
        where: { id: inv.id },
        data: { paidAmount: fromCents(nextPaidCents), status: nextStatus },
      });
    }
  }

  const year = new Date().getFullYear();
  const receiptNumber = await nextDocNumber(
    tx,
    isRefund ? `REF-${year}` : `PAY-${year}`,
    isRefund ? `REF-${year}` : `PAY-${year}`,
    3,
  );

  const payment = await tx.customerPayment.create({
    data: {
      receiptNumber,
      customerId: params.customerId,
      date: todayIso(),
      method: params.method,
      type: paymentType,
      amount: paymentAmount,
      status: 'Posted',
      collectedBy: actor.name,
      reference: params.reference || null,
      idempotencyKey: params.idempotencyKey || null,
      allocations: {
        create: validAllocs.map((a) => ({
          invoiceId: a.invoiceId,
          amount: a.amount,
        })),
      },
    },
    include: { allocations: true },
  });

  if (isRefund) {
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        creditBalance: fromCents(
          Math.max(0, toCents(customer.creditBalance) - paymentCents),
        ),
      },
    });
  } else {
    const currentArCents = toCents(customer.outstandingBalance);
    const nextArCents = Math.max(0, currentArCents - paymentCents);
    const excessCreditCents = Math.max(0, paymentCents - currentArCents);
    const currentCreditCents = toCents(customer.creditBalance);
    const creditUsedCents =
      params.method === 'Customer Credit' ? paymentCents : 0;
    const nextCreditCents = Math.max(
      0,
      currentCreditCents - creditUsedCents + excessCreditCents,
    );

    await tx.customer.update({
      where: { id: customer.id },
      data: {
        outstandingBalance: fromCents(nextArCents),
        creditBalance: fromCents(nextCreditCents),
      },
    });
  }

  await recordActivity(
    tx,
    actor,
    params.activityModule ?? 'Payments',
    isRefund ? 'Issued Refund' : 'Recorded Collection',
    `${receiptNumber} — LKR ${paymentAmount.toLocaleString()} ${isRefund ? 'refunded to' : 'from'} ${customer.name} (${params.method})`,
  );

  return {
    ok: true,
    message: isRefund
      ? 'Customer refund processed cleanly.'
      : 'Payment recorded and allocated.',
    payment: {
      ...payment,
      amount: toNumber(payment.amount),
      allocations: payment.allocations.map((a) => ({
        ...a,
        amount: toNumber(a.amount),
      })),
    },
  };
}

/**
 * Shared atomic helper to generate a SalesInvoice for a SalesOrder inside a
 * transaction, automatically applying any linked advance payment and updating AR.
 */
export interface PaymentTerm {
  label: string;
  days: number;
}

export const DEFAULT_PAYMENT_TERMS: PaymentTerm[] = [
  { label: 'Cash', days: 0 },
  { label: 'Net 7', days: 7 },
  { label: 'Net 15', days: 15 },
  { label: 'Net 30', days: 30 },
];

/** Admin-defined payment terms (falls back to the built-in list). */
export function parsePaymentTerms(
  settings?: { paymentTermsJson?: string | null } | null,
): PaymentTerm[] {
  try {
    const raw = settings?.paymentTermsJson
      ? (JSON.parse(settings.paymentTermsJson) as PaymentTerm[])
      : null;
    if (Array.isArray(raw) && raw.length) {
      return raw.filter((t) => t && typeof t.label === 'string');
    }
  } catch {
    /* fall through to defaults */
  }
  return DEFAULT_PAYMENT_TERMS;
}

/** Due-date days for a customer's payment term label. */
export function resolveTermDays(
  label: string,
  settings: { paymentTermsJson?: string | null } | null | undefined,
  fallbackDays: number,
): number {
  const hit = parsePaymentTerms(settings).find((t) => t.label === label);
  return hit ? hit.days : fallbackDays;
}

export async function createInvoiceForOrderInTx(
  tx: PrismaTx,
  orderId: string,
  actor: ActorInfo,
  options?: { idempotencyKey?: string; forceFullDeliveredQty?: boolean },
) {
  if (options?.idempotencyKey) {
    const existingByKey = await tx.salesInvoice.findUnique({
      where: { idempotencyKey: options.idempotencyKey },
      include: { items: true },
    });
    if (existingByKey) {
      return {
        invoice: existingByKey,
        alreadyExisted: true,
      };
    }
  }

  const order = await tx.salesOrder.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { product: true } },
      customer: true,
    },
  });
  if (!order) throw new NotFoundException('Order not found');
  if (order.invoiceId) {
    throw new BadRequestException('Invoice already generated for this order.');
  }
  if (order.orderType === 'Quotation' || order.status === 'Quotation') {
    throw new BadRequestException(
      'Confirm this Quotation into a Sales Order before invoicing.',
    );
  }
  if (
    [
      'Draft',
      'Pending Approval',
      'Pending Confirmation',
      'Cancelled',
      'Rejected',
    ].includes(order.status)
  ) {
    throw new BadRequestException(
      `Cannot generate invoice for an order with status "${order.status}".`,
    );
  }

  const settings = await tx.systemSetting.findUnique({
    where: { id: 'default' },
  });
  const defaultDays = settings?.defaultCreditTermDays ?? 15;

  const termDays = resolveTermDays(
    order.customer.paymentTerms,
    settings,
    defaultDays,
  );

  const year = new Date().getFullYear();
  const invoiceNumber = await nextDocNumber(
    tx,
    `INV-${year}`,
    `INV-${year}`,
    4,
  );

  const totalCents = toCents(order.totalAmount);
  const discCents = toCents(order.discountAmount);
  const taxCents = toCents(order.taxAmount);
  const deliveryCents = toCents(order.deliveryCharge);
  const subtotalCents = Math.max(
    0,
    totalCents + discCents - taxCents - deliveryCents,
  );

  // Apply advance payment recorded against this order if available in customer's creditBalance
  const advanceCents = toCents(order.advancePaymentAmount);
  const custCreditCents = toCents(order.customer.creditBalance);
  let appliedAdvanceCents = 0;
  let advancePaymentRecordId: string | null = null;

  if (advanceCents > 0 && custCreditCents > 0) {
    const advPay = await tx.customerPayment.findFirst({
      where: {
        customerId: order.customerId,
        status: 'Posted',
        reference: `Advance for ${order.orderNumber}`,
      },
    });
    if (advPay) {
      appliedAdvanceCents = Math.min(
        totalCents,
        advanceCents,
        custCreditCents,
        toCents(advPay.amount),
      );
      advancePaymentRecordId = advPay.id;
    }
  }

  const paidAmount = fromCents(appliedAdvanceCents);
  const totalAmount = fromCents(totalCents);
  const invStatus =
    appliedAdvanceCents >= totalCents
      ? 'Paid'
      : appliedAdvanceCents > 0
        ? 'Partially Paid'
        : 'Unpaid';

  const invoice = await tx.salesInvoice.create({
    data: {
      invoiceNumber,
      orderId: order.id,
      customerId: order.customerId,
      issueDate: todayIso(),
      dueDate: addDaysIso(todayIso(), termDays),
      subtotal: fromCents(subtotalCents),
      discountAmount: fromCents(discCents),
      taxAmount: fromCents(taxCents),
      deliveryCharge: fromCents(deliveryCents),
      creditNoteAmount: 0,
      totalAmount,
      paidAmount,
      status: invStatus,
      customerNameSnapshot: order.customer.name,
      customerBillingAddressSnapshot:
        order.billingAddressSnapshot || order.customer.billingAddress,
      customerPhoneSnapshot: order.customer.phone,
      warehouseName: order.warehouseName,
      salesRepName: order.salesRepName,
      notes: order.notes,
      idempotencyKey: options?.idempotencyKey || null,
      items: {
        create: order.items.map((it) => ({
          productId: it.productId,
          productNameSnapshot: it.product.name,
          productSkuSnapshot: it.product.sku,
          unit: it.unit,
          bottlesPerUnit: it.bottlesPerUnit,
          quantity: it.quantity,
          deliveredQty: options?.forceFullDeliveredQty
            ? it.quantity
            : it.deliveredQty,
          unitPrice: it.unitPrice,
          discountPct: it.discountPct,
        })),
      },
    },
    include: { items: true },
  });

  if (advancePaymentRecordId && appliedAdvanceCents > 0) {
    await tx.paymentAllocation.create({
      data: {
        paymentId: advancePaymentRecordId,
        invoiceId: invoice.id,
        amount: paidAmount,
      },
    });
  }

  await tx.salesOrder.update({
    where: { id: order.id },
    data: { invoiceId: invoice.id },
  });

  const arIncrement = fromCents(Math.max(0, totalCents - appliedAdvanceCents));
  await tx.customer.update({
    where: { id: order.customerId },
    data: {
      ...(arIncrement > 0
        ? { outstandingBalance: { increment: arIncrement } }
        : {}),
      ...(appliedAdvanceCents > 0
        ? { creditBalance: { decrement: paidAmount } }
        : {}),
    },
  });

  await recordActivity(
    tx,
    actor,
    'Invoices',
    'Generated Invoice',
    `${invoiceNumber} created from ${order.orderNumber} (LKR ${totalAmount.toLocaleString()})`,
  );

  return {
    invoice,
    alreadyExisted: false,
  };
}

// ─── Van sales (route trips) ────────────────────────────────────────────────

/** Statuses during which a lorry is out selling. */
export const VAN_SELLING_STATUSES = ['Loaded', 'On Route'] as const;

/** Good bottles still sellable on a van row. */
export function vanAvailableBottles(row: {
  loadedBottles: number;
  soldBottles: number;
  returnGoodBottles: number;
}): number {
  return row.loadedBottles + row.returnGoodBottles - row.soldBottles;
}

/**
 * Deduct sold bottles from a trip's van stock (FEFO by batch expiry), locking rows.
 * Throws if the lorry does not carry enough. Never touches warehouse batches —
 * those were already deducted when the lorry was loaded.
 */
export async function deductVanStockInTx(
  tx: PrismaTx,
  tripId: string,
  productId: string,
  bottles: number,
): Promise<BatchAllocation[]> {
  if (bottles <= 0) return [];
  const rows = await tx.$queryRaw<
    {
      id: string;
      batchId: string;
      loadedBottles: number;
      soldBottles: number;
      returnGoodBottles: number;
    }[]
  >`
    SELECT v.id, v.batchId, v.loadedBottles, v.soldBottles, v.returnGoodBottles
    FROM \`VanStockItem\` v
    JOIN \`InventoryBatch\` b ON b.id = v.batchId
    WHERE v.tripId = ${tripId} AND v.productId = ${productId}
    ORDER BY b.expiryDate ASC, b.receivedDate ASC
    FOR UPDATE
  `;
  const available = rows.reduce(
    (s, r) => s + Math.max(0, vanAvailableBottles(r)),
    0,
  );
  if (available < bottles) {
    const prod = await tx.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    throw new BadRequestException(
      `Not enough ${prod?.name ?? 'stock'} on the lorry (available ${available} ea, requested ${bottles} ea).`,
    );
  }
  let remaining = bottles;
  const out: BatchAllocation[] = [];
  for (const r of rows) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Math.max(0, vanAvailableBottles(r)));
    if (take <= 0) continue;
    await tx.vanStockItem.update({
      where: { id: r.id },
      data: { soldBottles: { increment: take } },
    });
    out.push({ batchId: r.batchId, bottles: take });
    remaining -= take;
  }
  return out;
}
