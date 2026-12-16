import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  allocateFefoBatches,
  applyCustomerPaymentInTx,
  createInvoiceForOrderInTx,
  fromCents,
  getBottlesPerUnit,
  nextDocNumber,
  nowTimestamp,
  percentOfCents,
  recordActivity,
  resolveProductUnitPriceCents,
  toBottles,
  toCents,
  todayIso,
  toNumber,
  type ActorInfo,
  type CustomerPaymentMethod,
  type PackagingUnit,
  type PrismaTx,
} from '../../common/erp-helpers.js';

export interface OrderItemInput {
  productId: string;
  unit: PackagingUnit;
  quantity: number;
  deliveredQty?: number;
  unitPrice?: number;
  discountPct: number;
}

export interface UpsertOrderDto {
  orderType: 'Quotation' | 'Sales Order';
  initialStatus?: 'Draft' | 'Quotation' | 'Pending Confirmation' | 'Confirmed';
  customerId: string;
  orderDate?: string;
  deliveryDate: string;
  paymentType: 'Cash' | 'Credit';
  warehouseName?: string;
  salesRepId?: string;
  salesRepName?: string;
  orderDiscountType?: 'percent' | 'amount' | null;
  orderDiscountValue?: number;
  deliveryCharge?: number;
  advancePaymentAmount?: number;
  notes?: string;
  internalNotes?: string;
  billingAddressSnapshot?: string;
  deliveryAddressSnapshot?: string;
  idempotencyKey?: string;
  items: OrderItemInput[];
}

const VALID_TRANSITIONS: Record<string, readonly string[]> = {
  Draft: ['Pending Confirmation', 'Confirmed', 'Cancelled'],
  Quotation: ['Pending Confirmation', 'Confirmed', 'Cancelled', 'Rejected'],
  'Pending Approval': [
    'Confirmed',
    'On Hold',
    'Cancelled',
    'Rejected',
  ],
  'Pending Confirmation': [
    'Confirmed',
    'On Hold',
    'Cancelled',
    'Rejected',
  ],
  Confirmed: ['On Hold', 'Completed', 'Cancelled'],
  'On Hold': ['Confirmed', 'Cancelled'],
  'Partially Delivered': [
    'Dispatched',
    'Delivered',
    'Completed',
  ],
  Dispatched: ['Delivered', 'Partially Delivered', 'Completed'],
  Delivered: ['Completed'],
  Completed: [],
  Cancelled: [],
  Rejected: [],
};

/** Absolute per-line / per-order discount ceiling, even for approvers. */
const HARD_DISCOUNT_CEILING_PCT = 50;
/** Default discount authority for users without orders:high_discount. */
const DEFAULT_REP_DISCOUNT_LIMIT_PCT = 15;

/** Statuses from which moving to Confirmed reserves stock. */
const CONFIRMABLE_FROM = new Set([
  'Draft',
  'Quotation',
  'Pending Approval',
  'Pending Confirmation',
  'On Hold',
]);

/** Statuses a non-approver's over-limit order is diverted from into Pending Approval. */
const APPROVAL_ROUTABLE_FROM = new Set([
  'Draft',
  'Quotation',
  'Pending Confirmation',
]);

function canApproveDiscounts(actor: ActorInfo) {
  const perms = actor.permissions ?? [];
  return (
    actor.role === 'Admin' ||
    perms.includes('*') ||
    perms.includes('orders:high_discount')
  );
}

function discountLimitFor(
  actor: ActorInfo,
  customer: { customDiscountPct: unknown },
) {
  return canApproveDiscounts(actor)
    ? HARD_DISCOUNT_CEILING_PCT
    : Math.max(toNumber(customer.customDiscountPct), DEFAULT_REP_DISCOUNT_LIMIT_PCT);
}

const NON_EDITABLE_STATUSES = new Set([
  'Cancelled',
  'Rejected',
  'Completed',
  'Delivered',
  'Dispatched',
  'Partially Delivered',
  'Partially Fulfilled',
]);

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeOrder(order: {
    id: string;
    orderNumber: string;
    orderType: string;
    channel: string;
    customerId: string;
    orderDate: string;
    deliveryDate: string;
    paymentType: string;
    status: string;
    warehouseName: string;
    salesRepId: string | null;
    salesRepName: string | null;
    orderDiscountType: string | null;
    orderDiscountValue: unknown;
    deliveryCharge: unknown;
    advancePaymentAmount: unknown;
    discountAmount: unknown;
    taxAmount: unknown;
    totalAmount: unknown;
    invoiceId: string | null;
    stockReserved: boolean;
    stockDeducted: boolean;
    notes: string | null;
    internalNotes: string | null;
    billingAddressSnapshot: string | null;
    deliveryAddressSnapshot: string | null;
    items: {
      id: string;
      productId: string;
      unit: string;
      bottlesPerUnit: number;
      quantity: number;
      deliveredQty: number;
      unitPrice: unknown;
      discountPct: unknown;
      lineTaxAmount: unknown;
      lineTotal: unknown;
    }[];
    statusHistory?: {
      id: string;
      fromStatus: string | null;
      toStatus: string;
      changedBy: string;
      reason: string | null;
      createdAt: Date;
    }[];
  }) {
    return {
      ...order,
      orderDiscountValue: toNumber(order.orderDiscountValue),
      deliveryCharge: toNumber(order.deliveryCharge),
      advancePaymentAmount: toNumber(order.advancePaymentAmount),
      discountAmount: toNumber(order.discountAmount),
      taxAmount: toNumber(order.taxAmount),
      totalAmount: toNumber(order.totalAmount),
      items: order.items.map((it) => ({
        ...it,
        unitPrice: toNumber(it.unitPrice),
        discountPct: toNumber(it.discountPct),
        lineTaxAmount: toNumber(it.lineTaxAmount),
        lineTotal: toNumber(it.lineTotal),
      })),
      statusHistory: order.statusHistory ?? [],
    };
  }

  async getOrderById(orderId: string) {
    const order = await this.prisma.salesOrder.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return this.serializeOrder(order);
  }

  private async resolveAuthoritativeLines(
    tx: PrismaTx,
    dto: UpsertOrderDto,
    actor: ActorInfo,
  ) {
    const customer = await tx.customer.findUnique({
      where: { id: dto.customerId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    if (!customer.active) {
      throw new BadRequestException(
        `Customer ${customer.name} is inactive and cannot place orders.`,
      );
    }

    const settings = await tx.systemSetting.findUnique({
      where: { id: 'default' },
    });

    const contractPrices = await tx.customerProductPrice.findMany({
      where: { customerId: dto.customerId },
    });
    const contractMap = new Map(
      contractPrices.map((cp) => [cp.productId, toNumber(cp.casePrice)]),
    );

    // Reps may enter discounts up to the hard ceiling; anything beyond their
    // personal authority routes the order to Pending Approval instead of failing.
    const maxAllowedDiscount = HARD_DISCOUNT_CEILING_PCT;
    const repDiscountLimit = discountLimitFor(actor, customer);
    let requiresApproval = false;

    let grossSubtotalCents = 0;
    let itemDiscountCents = 0;
    const taxRatePct = toNumber(settings?.taxRatePct ?? 0);
    const bottlesByProduct = new Map<string, { name: string; needed: number }>();

    const resolvedItems: {
      productId: string;
      unit: PackagingUnit;
      bottlesPerUnit: number;
      quantity: number;
      deliveredQty: number;
      unitPrice: number;
      discountPct: number;
      lineTaxAmount: number;
      lineTotal: number;
      _netCents: number;
    }[] = [];

    for (const line of dto.items) {
      const prod = await tx.product.findUnique({
        where: { id: line.productId },
      });
      if (!prod) throw new NotFoundException('Product not found');
      if (!prod.active) {
        throw new BadRequestException(
          `Product "${prod.name}" is inactive/archived and cannot be ordered.`,
        );
      }

      const unitPriceCents = resolveProductUnitPriceCents(
        prod,
        line.unit,
        contractMap.get(prod.id),
      );
      const requestedDisc = Math.max(0, line.discountPct ?? 0);
      if (requestedDisc > maxAllowedDiscount) {
        throw new BadRequestException(
          `Line discount ${requestedDisc}% exceeds the maximum of ${maxAllowedDiscount}%.`,
        );
      }
      if (requestedDisc > repDiscountLimit) requiresApproval = true;
      const safeDiscountPct = Math.min(requestedDisc, maxAllowedDiscount);

      const lineGrossCents = line.quantity * unitPriceCents;
      const lineDiscCents = percentOfCents(lineGrossCents, safeDiscountPct);
      const lineNetCents = Math.max(0, lineGrossCents - lineDiscCents);

      grossSubtotalCents += lineGrossCents;
      itemDiscountCents += lineDiscCents;

      const bottlesPerUnit = getBottlesPerUnit(prod, line.unit);
      const needed = toBottles(prod, line.unit, line.quantity);
      const existingNeeded = bottlesByProduct.get(prod.id)?.needed ?? 0;
      bottlesByProduct.set(prod.id, {
        name: prod.name,
        needed: existingNeeded + needed,
      });

      resolvedItems.push({
        productId: prod.id,
        unit: line.unit,
        bottlesPerUnit,
        quantity: line.quantity,
        deliveredQty: 0,
        unitPrice: fromCents(unitPriceCents),
        discountPct: fromCents(toCents(safeDiscountPct)),
        lineTaxAmount: 0,
        lineTotal: fromCents(lineNetCents),
        _netCents: lineNetCents,
      });
    }

    const netAfterItemDiscCents = Math.max(
      0,
      grossSubtotalCents - itemDiscountCents,
    );

    const rawOrderDiscVal = Math.max(0, dto.orderDiscountValue ?? 0);
    let extraOrderDiscCents = 0;
    if (dto.orderDiscountType === 'amount' && rawOrderDiscVal > 0) {
      extraOrderDiscCents = Math.min(
        netAfterItemDiscCents,
        toCents(rawOrderDiscVal),
      );
    } else if (dto.orderDiscountType === 'percent' && rawOrderDiscVal > 0) {
      extraOrderDiscCents = percentOfCents(
        netAfterItemDiscCents,
        Math.min(50, rawOrderDiscVal),
      );
    }

    const totalDiscountCents = itemDiscountCents + extraOrderDiscCents;
    const maxTotalAllowedDiscCents = percentOfCents(
      grossSubtotalCents,
      maxAllowedDiscount,
    );
    if (
      extraOrderDiscCents > 0 &&
      totalDiscountCents > maxTotalAllowedDiscCents + 100
    ) {
      throw new BadRequestException(
        `Combined discount exceeds the maximum of ${maxAllowedDiscount}% (max LKR ${fromCents(maxTotalAllowedDiscCents).toLocaleString()}).`,
      );
    }
    if (
      totalDiscountCents >
      percentOfCents(grossSubtotalCents, repDiscountLimit) + 100
    ) {
      requiresApproval = true;
    }

    const taxableSubtotalCents = Math.max(
      0,
      netAfterItemDiscCents - extraOrderDiscCents,
    );
    const totalTaxCents = percentOfCents(taxableSubtotalCents, taxRatePct);
    const deliveryChargeCents = Math.max(0, toCents(dto.deliveryCharge ?? 0));
    const totalCents = taxableSubtotalCents + totalTaxCents + deliveryChargeCents;

    // Allocate line tax proportionally for accurate item-level breakdown
    const finalItems = resolvedItems.map((it) => {
      const share =
        netAfterItemDiscCents > 0 ? it._netCents / netAfterItemDiscCents : 0;
      const lineExtraDiscCents = Math.round(extraOrderDiscCents * share);
      const lineTaxableCents = Math.max(0, it._netCents - lineExtraDiscCents);
      const lineTaxCents = percentOfCents(lineTaxableCents, taxRatePct);
      return {
        productId: it.productId,
        unit: it.unit,
        bottlesPerUnit: it.bottlesPerUnit,
        quantity: it.quantity,
        deliveredQty: it.deliveredQty,
        unitPrice: it.unitPrice,
        discountPct: it.discountPct,
        lineTaxAmount: fromCents(lineTaxCents),
        lineTotal: fromCents(lineTaxableCents + lineTaxCents),
      };
    });

    return {
      customer,
      settings,
      discountAmount: fromCents(totalDiscountCents),
      taxAmount: fromCents(totalTaxCents),
      deliveryCharge: fromCents(deliveryChargeCents),
      totalAmount: fromCents(totalCents),
      bottlesByProduct,
      resolvedItems: finalItems,
      requiresApproval,
    };
  }

  /**
   * Whether a persisted order's discounts exceed what `actor` may authorize.
   * Mirrors the checks in resolveAuthoritativeLines so approval is re-verified
   * at confirmation time against the person confirming, not the creator.
   */
  private orderExceedsDiscountAuthority(
    order: {
      discountAmount: unknown;
      items: { quantity: number; unitPrice: unknown; discountPct: unknown }[];
    },
    customer: { customDiscountPct: unknown },
    actor: ActorInfo,
  ) {
    if (canApproveDiscounts(actor)) return false;
    const limit = discountLimitFor(actor, customer);
    let grossCents = 0;
    for (const it of order.items) {
      if (toNumber(it.discountPct) > limit) return true;
      grossCents += it.quantity * toCents(it.unitPrice);
    }
    return (
      toCents(order.discountAmount) > percentOfCents(grossCents, limit) + 100
    );
  }

  private async checkCreditExposure(
    tx: PrismaTx,
    customer: {
      id: string;
      name: string;
      creditLimit: unknown;
      outstandingBalance: unknown;
    },
    additionalCreditAmount: number,
    blockOverLimit: boolean,
    excludeOrderId?: string,
  ) {
    if (!blockOverLimit) return;

    const openUninvoicedCreditOrders = await tx.salesOrder.findMany({
      where: {
        customerId: customer.id,
        paymentType: 'Credit',
        invoiceId: null,
        status: {
          notIn: ['Cancelled', 'Rejected', 'Quotation', 'Draft'],
        },
        ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
      },
      select: { totalAmount: true },
    });

    const pendingCreditCents = openUninvoicedCreditOrders.reduce(
      (sum, o) => sum + toCents(o.totalAmount),
      0,
    );
    const creditLimitCents = toCents(customer.creditLimit);
    const currentExposureCents =
      toCents(customer.outstandingBalance) + pendingCreditCents;
    const addCents = toCents(additionalCreditAmount);

    if (currentExposureCents + addCents > creditLimitCents) {
      const avail = fromCents(Math.max(0, creditLimitCents - currentExposureCents));
      throw new BadRequestException(
        `Order exceeds ${customer.name}'s credit limit (Available credit: LKR ${avail.toLocaleString()}).`,
      );
    }
  }

  async createOrder(dto: UpsertOrderDto, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.idempotencyKey) {
        const existingIdem = await tx.salesOrder.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          include: {
            items: true,
            statusHistory: { orderBy: { createdAt: 'asc' } },
          },
        });
        if (existingIdem) {
          return {
            ok: true,
            message: `${existingIdem.orderNumber} already created.`,
            order: this.serializeOrder(existingIdem),
          };
        }
      }

      const {
        customer,
        settings,
        discountAmount,
        taxAmount,
        deliveryCharge,
        totalAmount,
        bottlesByProduct,
        resolvedItems,
        requiresApproval,
      } = await this.resolveAuthoritativeLines(tx, dto, actor);

      const isQuotation = dto.orderType === 'Quotation';
      const requestedStatus = isQuotation
        ? 'Quotation'
        : dto.initialStatus && dto.initialStatus !== 'Quotation'
          ? dto.initialStatus
          : 'Confirmed';
      // Over-limit discounts can be drafted/quoted freely, but cannot be
      // committed (confirmed or submitted) without an approver.
      const routedToApproval =
        requiresApproval &&
        (requestedStatus === 'Confirmed' ||
          requestedStatus === 'Pending Confirmation');
      const initialStatus = routedToApproval
        ? 'Pending Approval'
        : requestedStatus;

      const reservesStock = initialStatus === 'Confirmed';

      if (reservesStock && dto.paymentType === 'Credit') {
        await this.checkCreditExposure(
          tx,
          customer,
          totalAmount,
          settings?.blockOverCreditLimit ?? true,
        );
      }

      const advanceAmount = fromCents(
        Math.max(0, toCents(dto.advancePaymentAmount ?? 0)),
      );
      if (advanceAmount > totalAmount) {
        throw new BadRequestException(
          `Advance payment (LKR ${advanceAmount.toLocaleString()}) cannot exceed order total (LKR ${totalAmount.toLocaleString()}).`,
        );
      }

      const year = new Date().getFullYear();
      const orderNumber = isQuotation
        ? await nextDocNumber(tx, `QTN-${year}`, `QTN-${year}`, 3)
        : await nextDocNumber(tx, `ORD-${year}`, `ORD-${year}`, 3);

      const useFefo = settings?.fefoEnabled ?? true;

      if (reservesStock) {
        for (const [productId, reqInfo] of bottlesByProduct.entries()) {
          const allocations = await allocateFefoBatches(
            tx,
            productId,
            reqInfo.needed,
            'reserve',
            { strict: true, useFefo },
          );
          for (const alloc of allocations) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId,
                batchId: alloc.batchId,
                type: 'ORDER_RESERVATION',
                quantityBottles: alloc.bottles,
                reference: orderNumber,
                note: `Reserved ${alloc.bottles} ea for ${customer.name}`,
                performedBy: actor.name,
              },
            });
          }
        }
      }

      const warehouseName =
        dto.warehouseName?.trim() ||
        settings?.warehouseName ||
        'Central Distribution Warehouse';

      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          orderType: dto.orderType,
          channel: 'ERP',
          customerId: dto.customerId,
          orderDate: dto.orderDate?.trim() || todayIso(),
          deliveryDate: dto.deliveryDate,
          paymentType: dto.paymentType,
          status: initialStatus,
          warehouseName,
          salesRepId: dto.salesRepId?.trim() || actor.id,
          salesRepName: dto.salesRepName?.trim() || actor.name,
          orderDiscountType: dto.orderDiscountType ?? null,
          orderDiscountValue: fromCents(toCents(dto.orderDiscountValue ?? 0)),
          deliveryCharge,
          advancePaymentAmount: advanceAmount,
          discountAmount,
          taxAmount,
          totalAmount,
          stockReserved: reservesStock,
          stockDeducted: false,
          notes: dto.notes,
          internalNotes: dto.internalNotes,
          billingAddressSnapshot:
            dto.billingAddressSnapshot?.trim() || customer.billingAddress,
          deliveryAddressSnapshot:
            dto.deliveryAddressSnapshot?.trim() || customer.deliveryAddress,
          idempotencyKey: dto.idempotencyKey || null,
          items: { create: resolvedItems },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: initialStatus,
              changedBy: actor.name,
              reason: isQuotation
                ? 'Quotation created'
                : routedToApproval
                  ? 'Discount exceeds sales rep authority — awaiting approval'
                  : initialStatus === 'Draft'
                  ? 'Saved as draft'
                  : initialStatus === 'Pending Confirmation'
                    ? 'Submitted for confirmation'
                    : 'Order confirmed & stock reserved',
            },
          },
        },
        include: {
          items: true,
          statusHistory: { orderBy: { createdAt: 'asc' } },
        },
      });

      if (
        !isQuotation &&
        initialStatus !== 'Draft' &&
        initialStatus !== 'Pending Approval' &&
        advanceAmount > 0
      ) {
        const payNumber = await nextDocNumber(
          tx,
          `PAY-${year}`,
          `PAY-${year}`,
          3,
        );
        await tx.customerPayment.create({
          data: {
            receiptNumber: payNumber,
            customerId: customer.id,
            date: todayIso(),
            method: dto.paymentType === 'Cash' ? 'Cash' : 'Bank Transfer',
            type: 'Payment',
            amount: advanceAmount,
            status: 'Posted',
            collectedBy: actor.name,
            reference: `Advance for ${orderNumber}`,
          },
        });
        await tx.customer.update({
          where: { id: customer.id },
          data: { creditBalance: { increment: advanceAmount } },
        });
        await recordActivity(
          tx,
          actor,
          'Payments',
          'Recorded Advance Payment',
          `${payNumber} — Advance LKR ${advanceAmount.toLocaleString()} for ${orderNumber}`,
        );
      }

      await recordActivity(
        tx,
        actor,
        'Sales & Orders',
        isQuotation ? 'Created Quotation' : `Created Order (${initialStatus})`,
        `${orderNumber} for ${customer.name} (LKR ${totalAmount.toLocaleString()})`,
      );

      return {
        ok: true,
        message: routedToApproval
          ? `${orderNumber} created and sent for discount approval.`
          : `${orderNumber} created${reservesStock ? ' and stock reserved' : ` (${initialStatus})`}.`,
        requiresApproval: routedToApproval,
        order: this.serializeOrder(order),
      };
    });
  }

  async updateOrder(orderId: string, dto: UpsertOrderDto, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: { items: true, statusHistory: true },
      });
      if (!existing) throw new NotFoundException('Order not found');
      if (existing.stockDeducted || existing.invoiceId) {
        throw new BadRequestException(
          'Cannot edit an order that is already dispatched, delivered, or invoiced.',
        );
      }
      if (NON_EDITABLE_STATUSES.has(existing.status)) {
        throw new BadRequestException(
          `Cannot edit an order in ${existing.status} status.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      if (existing.stockReserved) {
        for (const line of existing.items) {
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const bottles = toBottles(prod, line.unit, line.quantity);
          const released = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            'release',
            { strict: false, useFefo, reference: existing.orderNumber },
          );
          for (const alloc of released) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId: line.productId,
                batchId: alloc.batchId,
                type: 'RESERVATION_RELEASE',
                quantityBottles: alloc.bottles,
                reference: existing.orderNumber,
                note: `Released reservation for order edit (${alloc.bottles} ea)`,
                performedBy: actor.name,
              },
            });
          }
        }
      }

      const {
        customer,
        discountAmount,
        taxAmount,
        deliveryCharge,
        totalAmount,
        bottlesByProduct,
        resolvedItems,
        requiresApproval,
      } = await this.resolveAuthoritativeLines(tx, dto, actor);

      const isQuotation = dto.orderType === 'Quotation';
      const carriedStatus = isQuotation
        ? 'Quotation'
        : existing.status === 'Quotation'
          ? 'Confirmed'
          : existing.status;
      // An edit that pushes discounts beyond the editor's authority sends a
      // committed order back for approval (and releases its reservation below).
      const nextStatus =
        !isQuotation && requiresApproval && carriedStatus !== 'Draft'
          ? 'Pending Approval'
          : carriedStatus;
      const shouldReserve =
        !isQuotation &&
        !['Draft', 'Pending Confirmation', 'Pending Approval'].includes(
          nextStatus,
        );

      if (shouldReserve && dto.paymentType === 'Credit') {
        await this.checkCreditExposure(
          tx,
          customer,
          totalAmount,
          settings?.blockOverCreditLimit ?? true,
          existing.id,
        );
      }

      if (shouldReserve) {
        for (const [productId, reqInfo] of bottlesByProduct.entries()) {
          const allocations = await allocateFefoBatches(
            tx,
            productId,
            reqInfo.needed,
            'reserve',
            { strict: true, useFefo },
          );
          for (const alloc of allocations) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId,
                batchId: alloc.batchId,
                type: 'ORDER_RESERVATION',
                quantityBottles: alloc.bottles,
                reference: existing.orderNumber,
                note: `Updated order reservation (${alloc.bottles} ea)`,
                performedBy: actor.name,
              },
            });
          }
        }
      }

      await tx.salesOrderItem.deleteMany({
        where: { salesOrderId: existing.id },
      });

      const updated = await tx.salesOrder.update({
        where: { id: existing.id },
        data: {
          orderType: dto.orderType,
          customerId: dto.customerId,
          deliveryDate: dto.deliveryDate,
          paymentType: dto.paymentType,
          status: nextStatus,
          warehouseName: dto.warehouseName?.trim() || existing.warehouseName,
          salesRepId: dto.salesRepId?.trim() || existing.salesRepId,
          salesRepName: dto.salesRepName?.trim() || existing.salesRepName,
          orderDiscountType: dto.orderDiscountType ?? null,
          orderDiscountValue: fromCents(toCents(dto.orderDiscountValue ?? 0)),
          deliveryCharge,
          discountAmount,
          taxAmount,
          totalAmount,
          stockReserved: shouldReserve,
          notes: dto.notes,
          internalNotes: dto.internalNotes,
          billingAddressSnapshot:
            dto.billingAddressSnapshot?.trim() || customer.billingAddress,
          deliveryAddressSnapshot:
            dto.deliveryAddressSnapshot?.trim() || customer.deliveryAddress,
          items: { create: resolvedItems },
          ...(nextStatus !== existing.status
            ? {
                statusHistory: {
                  create: {
                    fromStatus: existing.status,
                    toStatus: nextStatus,
                    changedBy: actor.name,
                    reason:
                      nextStatus === 'Pending Approval'
                        ? 'Order updated — discount exceeds editor authority, awaiting approval'
                        : 'Order updated',
                  },
                },
              }
            : {}),
        },
        include: {
          items: true,
          statusHistory: { orderBy: { createdAt: 'asc' } },
        },
      });

      await recordActivity(
        tx,
        actor,
        'Sales & Orders',
        'Updated Order',
        `${existing.orderNumber} updated for ${customer.name} (LKR ${totalAmount.toLocaleString()})`,
      );

      return {
        ok: true,
        message: `${existing.orderNumber} updated.`,
        order: this.serializeOrder(updated),
      };
    });
  }

  async advanceStatus(
    orderId: string,
    nextStatus: string,
    actor: ActorInfo,
    reason?: string,
  ) {
    return this.prisma.$transaction((tx) =>
      this.transitionOrderInTx(tx, orderId, nextStatus, actor, reason),
    );
  }

  private async transitionOrderInTx(
    tx: PrismaTx,
    orderId: string,
    nextStatus: string,
    actor: ActorInfo,
    reason?: string,
  ) {
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: { items: true, customer: true },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === nextStatus) {
        return { ok: true, message: `Order is already ${nextStatus}.` };
      }

      if (
        (nextStatus === 'Cancelled' || nextStatus === 'Rejected') &&
        !reason?.trim()
      ) {
        throw new BadRequestException(
          `A reason is required to mark an order as ${nextStatus}.`,
        );
      }

      // Discount authority gate: confirming an over-limit order needs an approver.
      if (
        nextStatus === 'Confirmed' &&
        CONFIRMABLE_FROM.has(order.status) &&
        // Already-committed orders (e.g. Confirmed → On Hold → resume) were approved before.
        !order.stockReserved &&
        !order.stockDeducted &&
        this.orderExceedsDiscountAuthority(order, order.customer, actor)
      ) {
        if (APPROVAL_ROUTABLE_FROM.has(order.status)) {
          await tx.salesOrder.update({
            where: { id: orderId },
            data: {
              orderType: 'Sales Order',
              status: 'Pending Approval',
              statusHistory: {
                create: {
                  fromStatus: order.status,
                  toStatus: 'Pending Approval',
                  changedBy: actor.name,
                  reason:
                    'Discount exceeds sales rep authority — awaiting approval',
                },
              },
            },
          });
          await recordActivity(
            tx,
            actor,
            'Sales & Orders',
            'Submitted for Approval',
            `${order.orderNumber}: ${order.status} → Pending Approval (discount over limit)`,
          );
          return {
            ok: true,
            message: `${order.orderNumber} sent for discount approval.`,
            requiresApproval: true,
          };
        }
        throw new ForbiddenException(
          `${order.orderNumber} carries a discount beyond your authority. A user with discount-approval permission must confirm it.`,
        );
      }

      const allowed = VALID_TRANSITIONS[order.status] ?? [];
      if (!allowed.includes(nextStatus)) {
        throw new BadRequestException(
          `Invalid order status transition: ${order.status} → ${nextStatus}.`,
        );
      }

      if (
        (nextStatus === 'Cancelled' || nextStatus === 'Rejected') &&
        (order.stockDeducted || order.invoiceId)
      ) {
        throw new BadRequestException(
          `Cannot mark order as ${nextStatus} after stock dispatch or invoicing. Use Returns / Void Invoice instead.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      let stockReserved = order.stockReserved;
      let stockDeducted = order.stockDeducted;
      let orderType = order.orderType;

      // Includes On Hold: an order held before confirmation has no reservation,
      // so resuming must reserve (the !stockReserved guard below skips it otherwise).
      const isConfirming =
        CONFIRMABLE_FROM.has(order.status) && nextStatus === 'Confirmed';

      if (isConfirming) {
        orderType = 'Sales Order';

        if (order.paymentType === 'Credit') {
          await this.checkCreditExposure(
            tx,
            order.customer,
            toNumber(order.totalAmount),
            settings?.blockOverCreditLimit ?? true,
            order.id,
          );
        }

        if (!stockReserved && !stockDeducted) {
          const bottlesByProduct = new Map<string, number>();
          for (const line of order.items) {
            const prod = await tx.product.findUnique({
              where: { id: line.productId },
            });
            if (!prod) continue;
            if (!prod.active) {
              throw new BadRequestException(
                `Product "${prod.name}" is inactive and cannot be confirmed.`,
              );
            }
            const bottles = toBottles(prod, line.unit, line.quantity);
            bottlesByProduct.set(
              line.productId,
              (bottlesByProduct.get(line.productId) ?? 0) + bottles,
            );
          }

          for (const [productId, bottles] of bottlesByProduct.entries()) {
            const allocations = await allocateFefoBatches(
              tx,
              productId,
              bottles,
              'reserve',
              { strict: true, useFefo },
            );
            for (const alloc of allocations) {
              await tx.stockMovement.create({
                data: {
                  timestamp: nowTimestamp(),
                  productId,
                  batchId: alloc.batchId,
                  type: 'ORDER_RESERVATION',
                  quantityBottles: alloc.bottles,
                  reference: order.orderNumber,
                  note: 'Reserved stock on order confirmation',
                  performedBy: actor.name,
                },
              });
            }
          }
          stockReserved = true;
        }
      }

      if (
        (nextStatus === 'Dispatched' ||
          nextStatus === 'Delivered' ||
          nextStatus === 'Completed') &&
        !stockDeducted
      ) {
        for (const line of order.items) {
          const remainingQty = Math.max(0, line.quantity - line.deliveredQty);
          if (remainingQty <= 0) continue;
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const bottles = toBottles(prod, line.unit, remainingQty);
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            stockReserved ? 'deduct_with_release' : 'deduct_direct',
            { strict: true, useFefo, reference: order.orderNumber },
          );
          for (const alloc of allocations) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId: line.productId,
                batchId: alloc.batchId,
                type: 'DISPATCH_ISSUE',
                quantityBottles: -alloc.bottles,
                reference: order.orderNumber,
                note: `Issued ${alloc.bottles} ea (${remainingQty} ${line.unit})`,
                performedBy: actor.name,
              },
            });
          }
        }
        stockReserved = false;
        stockDeducted = true;
      }

      if (
        (nextStatus === 'Cancelled' || nextStatus === 'Rejected') &&
        stockReserved &&
        !stockDeducted
      ) {
        for (const line of order.items) {
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const remainingQty = Math.max(0, line.quantity - line.deliveredQty);
          const bottles = toBottles(prod, line.unit, remainingQty);
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            'release',
            { strict: false, useFefo, reference: order.orderNumber },
          );
          for (const alloc of allocations) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId: line.productId,
                batchId: alloc.batchId,
                type: 'RESERVATION_RELEASE',
                quantityBottles: alloc.bottles,
                reference: order.orderNumber,
                note: `Released reservation on order ${nextStatus.toLowerCase()}`,
                performedBy: actor.name,
              },
            });
          }
        }
        stockReserved = false;
      }

      if (nextStatus === 'Delivered' || nextStatus === 'Completed') {
        for (const line of order.items) {
          if (line.deliveredQty < line.quantity) {
            await tx.salesOrderItem.update({
              where: { id: line.id },
              data: { deliveredQty: line.quantity },
            });
          }
        }
      }

      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          orderType,
          status: nextStatus,
          stockReserved,
          stockDeducted,
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: nextStatus,
              changedBy: actor.name,
              reason: reason || null,
            },
          },
        },
      });

      // Invoicing is automatic: completing a sale always bills it, so users
      // never need a manual "Invoice" step.
      if (nextStatus === 'Completed' && !order.invoiceId) {
        await createInvoiceForOrderInTx(tx, orderId, actor);
      }

      await recordActivity(
        tx,
        actor,
        'Sales & Orders',
        'Updated Status',
        `${order.orderNumber}: ${order.status} → ${nextStatus}${reason ? ` (${reason})` : ''}`,
      );

      return { ok: true, message: `Order updated to ${nextStatus}.` };
  }

  async convertToInvoice(
    orderId: string,
    actor: ActorInfo,
    idempotencyKey?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { invoice, alreadyExisted } = await createInvoiceForOrderInTx(
        tx,
        orderId,
        actor,
        { idempotencyKey },
      );
      return {
        ok: true,
        message: alreadyExisted
          ? `${invoice.invoiceNumber} already generated.`
          : `${invoice.invoiceNumber} generated and posted to AR.`,
        invoice: this.serializeInvoice(invoice),
      };
    });
  }

  /**
   * Fully-paid orders need no manual "Complete" step: once every linked
   * invoice is Paid, deduct the reserved stock and close the order.
   */
  async completePaidOrdersInTx(
    tx: PrismaTx,
    invoiceIds: string[],
    actor: ActorInfo,
  ) {
    for (const invoiceId of new Set(invoiceIds)) {
      const invoice = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
        select: { status: true },
      });
      if (invoice?.status !== 'Paid') continue;
      const order = await tx.salesOrder.findFirst({
        where: {
          invoiceId,
          orderType: 'Sales Order',
          status: {
            in: ['Confirmed', 'Dispatched', 'Delivered', 'Partially Delivered'],
          },
        },
        select: { id: true },
      });
      if (!order) continue;
      await this.transitionOrderInTx(
        tx,
        order.id,
        'Completed',
        actor,
        'Fully paid',
      );
    }
  }

  async collectPayment(
    orderId: string,
    dto: {
      method: CustomerPaymentMethod;
      amount: number;
      amountTendered?: number;
      reference?: string;
      markStatus?: 'Delivered' | 'Completed';
      reason?: string;
      idempotencyKey?: string;
    },
    actor: ActorInfo,
  ) {
    return this.prisma.$transaction(async (tx) => {
      let order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        select: { id: true, orderNumber: true, status: true, invoiceId: true },
      });
      if (!order) throw new NotFoundException('Order not found');

      if (dto.markStatus && order.status !== dto.markStatus) {
        await this.transitionOrderInTx(
          tx,
          orderId,
          dto.markStatus,
          actor,
          dto.reason,
        );
        order = await tx.salesOrder.findUnique({
          where: { id: orderId },
          select: { id: true, orderNumber: true, status: true, invoiceId: true },
        });
        if (!order) throw new NotFoundException('Order not found');
      }

      let invoiceId = order.invoiceId;
      if (!invoiceId) {
        const created = await createInvoiceForOrderInTx(tx, orderId, actor);
        invoiceId = created.invoice.id;
      }

      const invoice = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
      });
      if (!invoice) throw new NotFoundException('Linked invoice not found');
      if (invoice.status === 'Voided') {
        throw new BadRequestException(
          `Cannot collect payment for voided invoice ${invoice.invoiceNumber}.`,
        );
      }

      const dueCents = Math.max(
        0,
        toCents(invoice.totalAmount) - toCents(invoice.paidAmount),
      );
      if (dueCents <= 0 || invoice.status === 'Paid') {
        throw new BadRequestException(
          `${invoice.invoiceNumber} is already paid in full.`,
        );
      }

      const payCents = toCents(dto.amount);
      if (payCents <= 0) {
        throw new BadRequestException('Payment amount must be greater than zero');
      }
      if (payCents > dueCents) {
        throw new BadRequestException(
          `Payment amount (LKR ${fromCents(payCents).toLocaleString()}) exceeds balance due (LKR ${fromCents(dueCents).toLocaleString()}) on ${invoice.invoiceNumber}.`,
        );
      }

      const payAmount = fromCents(payCents);
      let changeDue = 0;
      if (dto.method === 'Cash' && dto.amountTendered !== undefined) {
        const tenderedCents = toCents(dto.amountTendered);
        if (tenderedCents < payCents) {
          throw new BadRequestException(
            `Cash tendered (LKR ${fromCents(tenderedCents).toLocaleString()}) is less than collection amount (LKR ${payAmount.toLocaleString()}).`,
          );
        }
        changeDue = fromCents(tenderedCents - payCents);
      }

      const payResult = await applyCustomerPaymentInTx(
        tx,
        {
          customerId: invoice.customerId,
          method: dto.method,
          type: 'Payment',
          amount: payAmount,
          allocations: [{ invoiceId: invoice.id, amount: payAmount }],
          reference: dto.reference || `Order ${order.orderNumber}`,
          idempotencyKey: dto.idempotencyKey,
          activityModule: 'Orders',
        },
        actor,
      );
      await this.completePaidOrdersInTx(tx, [invoice.id], actor);

      return {
        ok: true,
        message: `Collected LKR ${payAmount.toLocaleString()} against ${invoice.invoiceNumber} (${payResult.payment.receiptNumber}).`,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        receiptNumber: payResult.payment.receiptNumber,
        changeDue,
        payment: payResult.payment,
      };
    });
  }

  private serializeInvoice(invoice: {
    id: string;
    invoiceNumber: string;
    orderId: string;
    customerId: string;
    issueDate: string;
    dueDate: string;
    subtotal: unknown;
    discountAmount: unknown;
    taxAmount: unknown;
    deliveryCharge: unknown;
    creditNoteAmount: unknown;
    totalAmount: unknown;
    paidAmount: unknown;
    status: string;
    customerNameSnapshot: string | null;
    customerBillingAddressSnapshot: string | null;
    customerPhoneSnapshot: string | null;
    warehouseName: string | null;
    salesRepName: string | null;
    notes: string | null;
    items: {
      id: string;
      productId: string;
      productNameSnapshot: string | null;
      productSkuSnapshot: string | null;
      unit: string;
      bottlesPerUnit: number;
      quantity: number;
      deliveredQty: number;
      unitPrice: unknown;
      discountPct: unknown;
    }[];
  }) {
    return {
      ...invoice,
      subtotal: toNumber(invoice.subtotal),
      discountAmount: toNumber(invoice.discountAmount),
      taxAmount: toNumber(invoice.taxAmount),
      deliveryCharge: toNumber(invoice.deliveryCharge),
      creditNoteAmount: toNumber(invoice.creditNoteAmount),
      totalAmount: toNumber(invoice.totalAmount),
      paidAmount: toNumber(invoice.paidAmount),
      items: invoice.items.map((it) => ({
        ...it,
        unitPrice: toNumber(it.unitPrice),
        discountPct: toNumber(it.discountPct),
      })),
    };
  }
}
