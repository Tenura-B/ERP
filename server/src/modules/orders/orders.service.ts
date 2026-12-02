import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  allocateFefoBatches,
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  roundMoney,
  toBottles,
  todayIso,
  toNumber,
  type ActorInfo,
  type PrismaTx,
} from '../../common/erp-helpers.js';

export interface OrderItemInput {
  productId: string;
  unit: 'Case' | 'Bottle';
  quantity: number;
  deliveredQty?: number;
  unitPrice?: number;
  discountPct: number;
}

export interface UpsertOrderDto {
  orderType: 'Quotation' | 'Sales Order';
  customerId: string;
  deliveryDate: string;
  paymentType: 'Cash' | 'Credit';
  notes?: string;
  items: OrderItemInput[];
}

const VALID_TRANSITIONS: Record<string, readonly string[]> = {
  Quotation: ['Confirmed', 'Cancelled'],
  'Pending Approval': ['Confirmed', 'Cancelled'],
  Confirmed: ['Picking & Packing', 'Dispatched', 'Delivered', 'Cancelled'],
  'Picking & Packing': ['Dispatched', 'Delivered', 'Cancelled'],
  'Partially Delivered': ['Delivered'],
  Dispatched: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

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
    discountAmount: unknown;
    taxAmount: unknown;
    totalAmount: unknown;
    invoiceId: string | null;
    stockReserved: boolean;
    stockDeducted: boolean;
    notes: string | null;
    items: {
      id: string;
      productId: string;
      unit: string;
      quantity: number;
      deliveredQty: number;
      unitPrice: unknown;
      discountPct: unknown;
    }[];
  }) {
    return {
      ...order,
      discountAmount: toNumber(order.discountAmount),
      taxAmount: toNumber(order.taxAmount),
      totalAmount: toNumber(order.totalAmount),
      items: order.items.map((it) => ({
        ...it,
        unitPrice: toNumber(it.unitPrice),
        discountPct: toNumber(it.discountPct),
      })),
    };
  }

  private async resolveAuthoritativeLines(
    tx: PrismaTx,
    customerId: string,
    rawItems: OrderItemInput[],
    actor: ActorInfo,
  ) {
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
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
      where: { customerId },
    });
    const contractMap = new Map(
      contractPrices.map((cp) => [cp.productId, toNumber(cp.casePrice)]),
    );

    const custDefaultDiscount = toNumber(customer.customDiscountPct);
    const perms = actor.permissions ?? [];
    const allowHighDiscount =
      actor.role === 'Admin' ||
      perms.includes('*') ||
      perms.includes('orders:high_discount');
    const maxAllowedDiscount = allowHighDiscount
      ? 50
      : Math.max(custDefaultDiscount, 15);

    let subtotal = 0;
    let discountAmount = 0;
    const bottlesByProduct = new Map<string, { name: string; needed: number }>();
    const resolvedItems: {
      productId: string;
      unit: 'Case' | 'Bottle';
      quantity: number;
      deliveredQty: number;
      unitPrice: number;
      discountPct: number;
    }[] = [];

    for (const line of rawItems) {
      const prod = await tx.product.findUnique({
        where: { id: line.productId },
      });
      if (!prod) throw new NotFoundException('Product not found');
      if (!prod.active) {
        throw new BadRequestException(
          `Product "${prod.name}" is inactive/archived and cannot be ordered.`,
        );
      }

      const authoritativeUnitPrice =
        line.unit === 'Case'
          ? (contractMap.get(prod.id) ?? toNumber(prod.wholesalePricePerCase))
          : toNumber(prod.sellingPricePerBottle);

      const safeDiscountPct = Math.min(
        Math.max(0, line.discountPct ?? 0),
        maxAllowedDiscount,
      );

      const lineGross = line.quantity * authoritativeUnitPrice;
      const lineDisc = lineGross * (safeDiscountPct / 100);
      subtotal += lineGross;
      discountAmount += lineDisc;

      const needed = toBottles(prod.bottlesPerCase, line.unit, line.quantity);
      const existingNeeded = bottlesByProduct.get(prod.id)?.needed ?? 0;
      bottlesByProduct.set(prod.id, {
        name: prod.name,
        needed: existingNeeded + needed,
      });

      resolvedItems.push({
        productId: prod.id,
        unit: line.unit,
        quantity: line.quantity,
        deliveredQty: 0,
        unitPrice: roundMoney(authoritativeUnitPrice),
        discountPct: roundMoney(safeDiscountPct),
      });
    }

    const netSubtotal = subtotal - discountAmount;
    const taxRatePct = toNumber(settings?.taxRatePct ?? 0);
    const taxAmount = roundMoney(netSubtotal * (taxRatePct / 100));
    const totalAmount = Math.round(netSubtotal + taxAmount);

    return {
      customer,
      settings,
      discountAmount: Math.round(discountAmount),
      taxAmount,
      totalAmount,
      bottlesByProduct,
      resolvedItems,
    };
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
        status: { notIn: ['Cancelled', 'Quotation'] },
        ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
      },
      select: { totalAmount: true },
    });

    const pendingCreditTotal = openUninvoicedCreditOrders.reduce(
      (sum, o) => sum + toNumber(o.totalAmount),
      0,
    );
    const creditLimit = toNumber(customer.creditLimit);
    const currentExposure =
      toNumber(customer.outstandingBalance) + pendingCreditTotal;

    if (currentExposure + additionalCreditAmount > creditLimit) {
      throw new BadRequestException(
        `Order exceeds ${customer.name}'s credit limit (Available credit: LKR ${Math.max(0, creditLimit - currentExposure).toLocaleString()}).`,
      );
    }
  }

  async createOrder(dto: UpsertOrderDto, actor: ActorInfo) {
    const isOrder = dto.orderType === 'Sales Order';

    return this.prisma.$transaction(async (tx) => {
      const {
        customer,
        settings,
        discountAmount,
        taxAmount,
        totalAmount,
        bottlesByProduct,
        resolvedItems,
      } = await this.resolveAuthoritativeLines(
        tx,
        dto.customerId,
        dto.items,
        actor,
      );

      if (isOrder && dto.paymentType === 'Credit') {
        await this.checkCreditExposure(
          tx,
          customer,
          totalAmount,
          settings?.blockOverCreditLimit ?? true,
        );
      }

      const year = new Date().getFullYear();
      const orderNumber = isOrder
        ? await nextDocNumber(tx, `ORD-${year}`, `ORD-${year}`, 3)
        : await nextDocNumber(tx, `QTN-${year}`, `QTN-${year}`, 3);

      const useFefo = settings?.fefoEnabled ?? true;

      if (isOrder) {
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
                note: `Reserved ${alloc.bottles} bottle(s) for ${customer.name}`,
                performedBy: actor.name,
              },
            });
          }
        }
      }

      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          orderType: dto.orderType,
          channel: 'ERP',
          customerId: dto.customerId,
          orderDate: todayIso(),
          deliveryDate: dto.deliveryDate,
          paymentType: dto.paymentType,
          status: isOrder ? 'Confirmed' : 'Quotation',
          discountAmount,
          taxAmount,
          totalAmount,
          stockReserved: isOrder,
          stockDeducted: false,
          notes: dto.notes,
          items: { create: resolvedItems },
        },
        include: { items: true },
      });

      await recordActivity(
        tx,
        actor,
        'Sales & Orders',
        isOrder ? 'Created Order' : 'Created Quotation',
        `${orderNumber} for ${customer.name} (LKR ${totalAmount.toLocaleString()})`,
      );

      return {
        ok: true,
        message: `${orderNumber} created${isOrder ? ' and stock reserved' : ''}.`,
        order: this.serializeOrder(order),
      };
    });
  }

  async updateOrder(orderId: string, dto: UpsertOrderDto, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      if (!existing) throw new NotFoundException('Order not found');
      if (existing.stockDeducted || existing.invoiceId) {
        throw new BadRequestException(
          'Cannot edit an order that is already dispatched, delivered, or invoiced.',
        );
      }
      if (
        existing.status === 'Cancelled' ||
        existing.status === 'Delivered' ||
        existing.status === 'Dispatched'
      ) {
        throw new BadRequestException(
          `Cannot edit an order in ${existing.status} status.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      // Release previous reservation before re-evaluating updated quantities
      if (existing.stockReserved) {
        for (const line of existing.items) {
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const bottles = toBottles(
            prod.bottlesPerCase,
            line.unit,
            line.quantity,
          );
          await allocateFefoBatches(tx, line.productId, bottles, 'release', {
            strict: false,
            useFefo,
          });
        }
      }

      const {
        customer,
        discountAmount,
        taxAmount,
        totalAmount,
        bottlesByProduct,
        resolvedItems,
      } = await this.resolveAuthoritativeLines(
        tx,
        dto.customerId,
        dto.items,
        actor,
      );

      const isOrder = dto.orderType === 'Sales Order';

      if (isOrder && dto.paymentType === 'Credit') {
        await this.checkCreditExposure(
          tx,
          customer,
          totalAmount,
          settings?.blockOverCreditLimit ?? true,
          existing.id,
        );
      }

      if (isOrder) {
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
                note: `Updated order reservation (${alloc.bottles} btl)`,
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
          status: isOrder
            ? existing.status === 'Quotation'
              ? 'Confirmed'
              : existing.status
            : 'Quotation',
          discountAmount,
          taxAmount,
          totalAmount,
          stockReserved: isOrder,
          notes: dto.notes,
          items: { create: resolvedItems },
        },
        include: { items: true },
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

  async advanceStatus(orderId: string, nextStatus: string, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: { items: true, customer: true },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === nextStatus) {
        return { ok: true, message: `Order is already ${nextStatus}.` };
      }

      const allowed = VALID_TRANSITIONS[order.status] ?? [];
      if (!allowed.includes(nextStatus)) {
        throw new BadRequestException(
          `Invalid order status transition: ${order.status} → ${nextStatus}.`,
        );
      }

      if (
        nextStatus === 'Cancelled' &&
        (order.stockDeducted || order.invoiceId)
      ) {
        throw new BadRequestException(
          'Cannot cancel an order after stock dispatch or invoicing. Use Returns / Void Invoice instead.',
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      let stockReserved = order.stockReserved;
      let stockDeducted = order.stockDeducted;
      let orderType = order.orderType;

      if (
        (order.status === 'Quotation' || order.status === 'Pending Approval') &&
        nextStatus === 'Confirmed'
      ) {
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
            const bottles = toBottles(
              prod.bottlesPerCase,
              line.unit,
              line.quantity,
            );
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
        (nextStatus === 'Dispatched' || nextStatus === 'Delivered') &&
        !stockDeducted
      ) {
        for (const line of order.items) {
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const bottles = toBottles(
            prod.bottlesPerCase,
            line.unit,
            line.quantity,
          );
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            stockReserved ? 'deduct_with_release' : 'deduct_direct',
            { strict: true, useFefo },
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
                note: `Issued ${alloc.bottles} bottle(s) (${line.quantity} ${line.unit})`,
                performedBy: actor.name,
              },
            });
          }
        }
        stockReserved = false;
        stockDeducted = true;
      }

      if (nextStatus === 'Cancelled' && stockReserved && !stockDeducted) {
        for (const line of order.items) {
          const prod = await tx.product.findUnique({
            where: { id: line.productId },
          });
          if (!prod) continue;
          const bottles = toBottles(
            prod.bottlesPerCase,
            line.unit,
            line.quantity,
          );
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            'release',
            { strict: false, useFefo },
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
                note: 'Released reservation on order cancellation',
                performedBy: actor.name,
              },
            });
          }
        }
        stockReserved = false;
      }

      if (nextStatus === 'Delivered') {
        for (const line of order.items) {
          await tx.salesOrderItem.update({
            where: { id: line.id },
            data: { deliveredQty: line.quantity },
          });
        }
      }

      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          orderType,
          status: nextStatus,
          stockReserved,
          stockDeducted,
        },
      });

      await recordActivity(
        tx,
        actor,
        'Sales & Orders',
        'Updated Status',
        `${order.orderNumber} → ${nextStatus}`,
      );

      return { ok: true, message: `Order updated to ${nextStatus}.` };
    });
  }

  async convertToInvoice(orderId: string, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: { items: true, customer: true },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.invoiceId) {
        throw new BadRequestException(
          'Invoice already generated for this order.',
        );
      }
      if (order.orderType === 'Quotation' || order.status === 'Quotation') {
        throw new BadRequestException(
          'Confirm this Quotation into a Sales Order before invoicing.',
        );
      }
      if (order.status === 'Cancelled' || order.status === 'Pending Approval') {
        throw new BadRequestException(
          `Cannot generate invoice for an order with status "${order.status}".`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const defaultDays = settings?.defaultCreditTermDays ?? 15;

      const termDays =
        order.customer.paymentTerms === 'Net 30'
          ? 30
          : order.customer.paymentTerms === 'Net 15'
            ? 15
            : order.customer.paymentTerms === 'Net 7'
              ? 7
              : order.customer.paymentTerms === 'Cash'
                ? 0
                : defaultDays;

      const year = new Date().getFullYear();
      const invoiceNumber = await nextDocNumber(
        tx,
        `INV-${year}`,
        `INV-${year}`,
        4,
      );

      const totalNum = toNumber(order.totalAmount);
      const discNum = toNumber(order.discountAmount);
      const taxNum = toNumber(order.taxAmount);
      const subtotalNum = roundMoney(totalNum + discNum - taxNum);

      const invoice = await tx.salesInvoice.create({
        data: {
          invoiceNumber,
          orderId: order.id,
          customerId: order.customerId,
          issueDate: todayIso(),
          dueDate: addDaysIso(todayIso(), termDays),
          subtotal: subtotalNum,
          discountAmount: discNum,
          taxAmount: taxNum,
          creditNoteAmount: 0,
          totalAmount: totalNum,
          paidAmount: 0,
          status: 'Unpaid',
          items: {
            create: order.items.map((it) => ({
              productId: it.productId,
              unit: it.unit,
              quantity: it.quantity,
              deliveredQty: it.deliveredQty,
              unitPrice: it.unitPrice,
              discountPct: it.discountPct,
            })),
          },
        },
        include: { items: true },
      });

      await tx.salesOrder.update({
        where: { id: order.id },
        data: { invoiceId: invoice.id },
      });

      await tx.customer.update({
        where: { id: order.customerId },
        data: { outstandingBalance: { increment: totalNum } },
      });

      await recordActivity(
        tx,
        actor,
        'Invoices',
        'Generated Invoice',
        `${invoiceNumber} created from ${order.orderNumber} (LKR ${totalNum.toLocaleString()})`,
      );

      return {
        ok: true,
        message: `${invoiceNumber} generated and posted to AR.`,
        invoice: {
          ...invoice,
          subtotal: toNumber(invoice.subtotal),
          discountAmount: toNumber(invoice.discountAmount),
          taxAmount: toNumber(invoice.taxAmount),
          creditNoteAmount: toNumber(invoice.creditNoteAmount),
          totalAmount: toNumber(invoice.totalAmount),
          paidAmount: toNumber(invoice.paidAmount),
          items: invoice.items.map((it) => ({
            ...it,
            unitPrice: toNumber(it.unitPrice),
            discountPct: toNumber(it.discountPct),
          })),
        },
      };
    });
  }
}
