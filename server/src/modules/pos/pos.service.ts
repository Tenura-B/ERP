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
} from '../../common/erp-helpers.js';

export interface PosCheckoutDto {
  customerId?: string;
  paymentMethod: 'Cash' | 'Card' | 'Bank Transfer' | 'Credit';
  amountTendered?: number;
  cartDiscountType?: 'percent' | 'amount';
  cartDiscountValue?: number;
  reference?: string;
  notes?: string;
  items: {
    productId: string;
    unit: 'Case' | 'Bottle';
    quantity: number;
    discountPct?: number;
  }[];
}

export interface PosDispatchOrderDto {
  paymentMethod?: 'Cash' | 'Card' | 'Bank Transfer';
  amountTendered?: number;
  reference?: string;
}

@Injectable()
export class PosService {
  constructor(private readonly prisma: PrismaService) {}

  async checkout(dto: PosCheckoutDto, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      let customer = dto.customerId
        ? await tx.customer.findUnique({ where: { id: dto.customerId } })
        : null;

      if (dto.customerId && !customer) {
        throw new NotFoundException('Selected customer not found');
      }

      if (!customer) {
        if (dto.paymentMethod === 'Credit') {
          throw new BadRequestException(
            'Select a registered Credit Customer for Credit sales.',
          );
        }
        customer = await tx.customer.upsert({
          where: { code: 'CUS-WALKIN' },
          update: {},
          create: {
            code: 'CUS-WALKIN',
            name: 'Walk-In Counter Customer',
            category: 'Walk-In Retail',
            contactPerson: 'Counter Customer',
            phone: 'N/A',
            email: '',
            billingAddress: 'Warehouse Counter',
            deliveryAddress: 'Warehouse Counter',
            paymentTerms: 'Cash',
            creditLimit: 0,
            outstandingBalance: 0,
            creditBalance: 0,
            customDiscountPct: 0,
            active: true,
          },
        });
      }

      if (!customer.active) {
        throw new BadRequestException(
          `Customer ${customer.name} is inactive.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      const contractPrices = await tx.customerProductPrice.findMany({
        where: { customerId: customer.id },
      });
      const contractMap = new Map(
        contractPrices.map((cp) => [cp.productId, toNumber(cp.casePrice)]),
      );

      const custDefaultDisc = toNumber(customer.customDiscountPct);
      const perms = actor.permissions ?? [];
      const allowHighDiscount =
        actor.role === 'Admin' ||
        perms.includes('*') ||
        perms.includes('orders:high_discount');
      const maxDiscountPct = allowHighDiscount
        ? 50
        : Math.max(custDefaultDisc, 15);

      let subtotal = 0;
      let discountAmount = 0;
      const bottlesByProduct = new Map<string, number>();
      const orderItems: {
        productId: string;
        unit: 'Case' | 'Bottle';
        quantity: number;
        deliveredQty: number;
        unitPrice: number;
        discountPct: number;
      }[] = [];

      for (const line of dto.items) {
        const prod = await tx.product.findUnique({
          where: { id: line.productId },
        });
        if (!prod) throw new NotFoundException('Product not found');
        if (!prod.active) {
          throw new BadRequestException(
            `Product "${prod.name}" is inactive and cannot be sold.`,
          );
        }

        const unitPrice =
          line.unit === 'Case'
            ? (contractMap.get(prod.id) ?? toNumber(prod.wholesalePricePerCase))
            : toNumber(prod.sellingPricePerBottle);

        const safeDisc = Math.min(
          Math.max(0, line.discountPct ?? custDefaultDisc),
          maxDiscountPct,
        );

        const gross = line.quantity * unitPrice;
        const disc = gross * (safeDisc / 100);
        subtotal += gross;
        discountAmount += disc;

        const bottles = toBottles(prod.bottlesPerCase, line.unit, line.quantity);
        bottlesByProduct.set(
          prod.id,
          (bottlesByProduct.get(prod.id) ?? 0) + bottles,
        );

        orderItems.push({
          productId: prod.id,
          unit: line.unit,
          quantity: line.quantity,
          deliveredQty: line.quantity,
          unitPrice: roundMoney(unitPrice),
          discountPct: roundMoney(safeDisc),
        });
      }

      const afterLineNet = Math.max(0, subtotal - discountAmount);
      const rawCartDiscVal = Math.max(0, dto.cartDiscountValue ?? 0);
      if (rawCartDiscVal > 0 && afterLineNet > 0) {
        const extraDiscount =
          dto.cartDiscountType === 'amount'
            ? rawCartDiscVal
            : afterLineNet * (Math.min(100, rawCartDiscVal) / 100);
        const maxTotalAllowedDiscount = roundMoney(
          subtotal * (maxDiscountPct / 100),
        );
        if (discountAmount + extraDiscount > maxTotalAllowedDiscount + 0.01) {
          throw new BadRequestException(
            `Total POS discount cannot exceed ${maxDiscountPct}% (${actor.role} cap: LKR ${maxTotalAllowedDiscount.toLocaleString()}).`,
          );
        }
        discountAmount = Math.min(subtotal, discountAmount + extraDiscount);
      }

      const roundedDiscount = Math.round(discountAmount);
      const netSubtotal = Math.max(0, subtotal - roundedDiscount);
      const taxRatePct = toNumber(settings?.taxRatePct ?? 0);
      const taxAmount = roundMoney(netSubtotal * (taxRatePct / 100));
      const totalAmount = Math.round(netSubtotal + taxAmount);

      if (
        dto.paymentMethod === 'Credit' &&
        (settings?.blockOverCreditLimit ?? true)
      ) {
        const openCreditOrders = await tx.salesOrder.findMany({
          where: {
            customerId: customer.id,
            paymentType: 'Credit',
            invoiceId: null,
            status: { notIn: ['Cancelled', 'Quotation'] },
          },
          select: { totalAmount: true },
        });
        const pendingCredit = openCreditOrders.reduce(
          (sum, o) => sum + toNumber(o.totalAmount),
          0,
        );
        const creditLimit = toNumber(customer.creditLimit);
        const exposure = toNumber(customer.outstandingBalance) + pendingCredit;
        if (exposure + totalAmount > creditLimit) {
          throw new BadRequestException(
            `POS sale exceeds ${customer.name}'s credit limit (Available: LKR ${Math.max(0, creditLimit - exposure).toLocaleString()}).`,
          );
        }
      }

      let changeDue = 0;
      if (dto.paymentMethod === 'Cash' && dto.amountTendered !== undefined) {
        const tendered = roundMoney(dto.amountTendered);
        if (tendered < totalAmount) {
          throw new BadRequestException(
            `Cash tendered (LKR ${tendered.toLocaleString()}) is less than total (LKR ${totalAmount.toLocaleString()}).`,
          );
        }
        changeDue = roundMoney(tendered - totalAmount);
      }

      const year = new Date().getFullYear();
      const orderNumber = await nextDocNumber(
        tx,
        `POS-${year}`,
        `POS-${year}`,
        4,
      );
      const today = todayIso();

      // Lock and deduct FEFO unreserved stock
      for (const [productId, bottles] of bottlesByProduct.entries()) {
        const allocations = await allocateFefoBatches(
          tx,
          productId,
          bottles,
          'deduct_direct',
          { strict: true, useFefo },
        );
        for (const alloc of allocations) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId,
              batchId: alloc.batchId,
              type: 'DISPATCH_ISSUE',
              quantityBottles: -alloc.bottles,
              reference: orderNumber,
              note: `POS counter sale & dispatch (${alloc.bottles} btl)`,
              performedBy: actor.name,
            },
          });
        }
      }

      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          orderType: 'Sales Order',
          channel: 'POS',
          customerId: customer.id,
          orderDate: today,
          deliveryDate: today,
          paymentType: dto.paymentMethod === 'Credit' ? 'Credit' : 'Cash',
          status: 'Delivered',
          discountAmount: Math.round(discountAmount),
          taxAmount,
          totalAmount,
          stockReserved: false,
          stockDeducted: true,
          notes: dto.notes ?? 'Counter POS instant dispatch',
          items: { create: orderItems },
        },
        include: { items: true },
      });

      const termDays =
        dto.paymentMethod === 'Credit'
          ? customer.paymentTerms === 'Net 30'
            ? 30
            : customer.paymentTerms === 'Net 15'
              ? 15
              : customer.paymentTerms === 'Net 7'
                ? 7
                : settings?.defaultCreditTermDays ?? 15
          : 0;

      const invoiceNumber = await nextDocNumber(
        tx,
        `INV-${year}`,
        `INV-${year}`,
        4,
      );
      const isPaidNow = dto.paymentMethod !== 'Credit';

      const invoice = await tx.salesInvoice.create({
        data: {
          invoiceNumber,
          orderId: order.id,
          customerId: customer.id,
          issueDate: today,
          dueDate: addDaysIso(today, termDays),
          subtotal: roundMoney(subtotal),
          discountAmount: Math.round(discountAmount),
          taxAmount,
          creditNoteAmount: 0,
          totalAmount,
          paidAmount: isPaidNow ? totalAmount : 0,
          status: isPaidNow ? 'Paid' : 'Unpaid',
          items: {
            create: orderItems.map((it) => ({
              productId: it.productId,
              unit: it.unit,
              quantity: it.quantity,
              deliveredQty: it.quantity,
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

      let payment: unknown = null;
      if (isPaidNow) {
        const receiptNumber = await nextDocNumber(
          tx,
          `PAY-${year}`,
          `PAY-${year}`,
          3,
        );
        payment = await tx.customerPayment.create({
          data: {
            receiptNumber,
            customerId: customer.id,
            date: today,
            method: dto.paymentMethod,
            amount: totalAmount,
            status: 'Posted',
            collectedBy: actor.name,
            reference: dto.reference ?? orderNumber,
            allocations: {
              create: [{ invoiceId: invoice.id, amount: totalAmount }],
            },
          },
          include: { allocations: true },
        });
      } else {
        await tx.customer.update({
          where: { id: customer.id },
          data: { outstandingBalance: { increment: totalAmount } },
        });
      }

      await recordActivity(
        tx,
        actor,
        'POS Dispatch',
        'Counter Checkout',
        `${orderNumber} / ${invoiceNumber} for ${customer.name} — LKR ${totalAmount.toLocaleString()} (${dto.paymentMethod})`,
      );

      return {
        ok: true,
        message: `${orderNumber} completed and dispatched (${invoiceNumber}).`,
        orderId: order.id,
        orderNumber,
        invoiceId: invoice.id,
        invoiceNumber,
        totalAmount,
        changeDue,
        payment,
      };
    });
  }

  async dispatchExistingOrder(
    orderId: string,
    dto: PosDispatchOrderDto,
    actor: ActorInfo,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: {
          items: { include: { product: true } },
          customer: true,
          invoice: true,
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.orderType !== 'Sales Order') {
        throw new BadRequestException(
          'Only confirmed Sales Orders can be dispatched via POS.',
        );
      }
      if (!['Confirmed', 'Picking & Packing'].includes(order.status)) {
        throw new BadRequestException(
          `Order ${order.orderNumber} (${order.status}) cannot be dispatched.`,
        );
      }

      const activeStops = await tx.deliveryStop.findMany({
        where: { orderId: order.id, status: 'Pending' },
      });
      if (activeStops.length > 0) {
        throw new BadRequestException(
          `Order ${order.orderNumber} is already assigned to a pending truck delivery route.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      if (!order.stockDeducted) {
        for (const line of order.items) {
          const bottles = toBottles(
            line.product.bottlesPerCase,
            line.unit,
            line.quantity,
          );
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            bottles,
            order.stockReserved ? 'deduct_with_release' : 'deduct_direct',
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
                note: `Counter dispatch pickup (${alloc.bottles} btl)`,
                performedBy: actor.name,
              },
            });
          }
          await tx.salesOrderItem.update({
            where: { id: line.id },
            data: { deliveredQty: line.quantity },
          });
        }
      }

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: 'Delivered',
          stockReserved: false,
          stockDeducted: true,
        },
      });

      const year = new Date().getFullYear();
      const today = todayIso();
      let invoice = order.invoice;

      if (!invoice) {
        const termDays =
          order.customer.paymentTerms === 'Net 30'
            ? 30
            : order.customer.paymentTerms === 'Net 15'
              ? 15
              : order.customer.paymentTerms === 'Net 7'
                ? 7
                : order.customer.paymentTerms === 'Cash'
                  ? 0
                  : settings?.defaultCreditTermDays ?? 15;

        const invoiceNumber = await nextDocNumber(
          tx,
          `INV-${year}`,
          `INV-${year}`,
          4,
        );
        const totalNum = toNumber(order.totalAmount);
        const discNum = toNumber(order.discountAmount);
        const taxNum = toNumber(order.taxAmount);

        invoice = await tx.salesInvoice.create({
          data: {
            invoiceNumber,
            orderId: order.id,
            customerId: order.customerId,
            issueDate: today,
            dueDate: addDaysIso(today, termDays),
            subtotal: roundMoney(totalNum + discNum - taxNum),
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
                deliveredQty: it.quantity,
                unitPrice: it.unitPrice,
                discountPct: it.discountPct,
              })),
            },
          },
        });

        await tx.salesOrder.update({
          where: { id: order.id },
          data: { invoiceId: invoice.id },
        });

        await tx.customer.update({
          where: { id: order.customerId },
          data: { outstandingBalance: { increment: totalNum } },
        });
      }

      let changeDue = 0;
      const due = roundMoney(
        Math.max(0, toNumber(invoice.totalAmount) - toNumber(invoice.paidAmount)),
      );

      if (dto.paymentMethod && due > 0) {
        if (dto.paymentMethod === 'Cash' && dto.amountTendered !== undefined) {
          const tendered = roundMoney(dto.amountTendered);
          if (tendered < due) {
            throw new BadRequestException(
              `Cash tendered (LKR ${tendered.toLocaleString()}) is less than invoice balance (LKR ${due.toLocaleString()}).`,
            );
          }
          changeDue = roundMoney(tendered - due);
        }

        const receiptNumber = await nextDocNumber(
          tx,
          `PAY-${year}`,
          `PAY-${year}`,
          3,
        );
        const nextPaid = roundMoney(toNumber(invoice.paidAmount) + due);

        await tx.salesInvoice.update({
          where: { id: invoice.id },
          data: { paidAmount: nextPaid, status: 'Paid' },
        });

        await tx.customerPayment.create({
          data: {
            receiptNumber,
            customerId: order.customerId,
            date: today,
            method: dto.paymentMethod,
            amount: due,
            status: 'Posted',
            collectedBy: actor.name,
            reference: dto.reference ?? `POS Pickup ${order.orderNumber}`,
            allocations: { create: [{ invoiceId: invoice.id, amount: due }] },
          },
        });

        const freshCust = await tx.customer.findUnique({
          where: { id: order.customerId },
        });
        if (freshCust) {
          await tx.customer.update({
            where: { id: freshCust.id },
            data: {
              outstandingBalance: roundMoney(
                Math.max(0, toNumber(freshCust.outstandingBalance) - due),
              ),
            },
          });
        }
      }

      await recordActivity(
        tx,
        actor,
        'POS Dispatch',
        'Dispatched Order',
        `${order.orderNumber} dispatched at counter (${invoice.invoiceNumber})`,
      );

      return {
        ok: true,
        message: `${order.orderNumber} dispatched (${invoice.invoiceNumber}).`,
        orderId: order.id,
        orderNumber: order.orderNumber,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        totalAmount: toNumber(invoice.totalAmount),
        changeDue,
      };
    });
  }
}
