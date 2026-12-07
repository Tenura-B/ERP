import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  allocateFefoBatches,
  applyCustomerPaymentInTx,
  createInvoiceForOrderInTx,
  deductVanStockInTx,
  fromCents,
  getBottlesPerUnit,
  nextDocNumber,
  nowTimestamp,
  percentOfCents,
  recordActivity,
  resolveProductUnitPriceCents,
  roundMoney,
  toBottles,
  toCents,
  todayIso,
  toNumber,
  type ActorInfo,
  type CustomerPaymentMethod,
  type PackagingUnit,
  type PrismaTx,
} from '../../common/erp-helpers.js';

export interface PosCheckoutDto {
  customerId?: string;
  /** Name typed at the counter for an unregistered walk-in customer (printed on the bill). */
  walkInName?: string;
  paymentMethod: 'Cash' | 'Card' | 'Bank Transfer' | 'Online Payment' | 'Credit';
  amountTendered?: number;
  cartDiscountType?: 'percent' | 'amount';
  cartDiscountValue?: number;
  reference?: string;
  notes?: string;
  items: {
    productId: string;
    unit: PackagingUnit;
    quantity: number;
    freeBottles?: number;
    discountPct?: number;
  }[];
}

/** When set, checkout sells from a lorry's van stock instead of the warehouse. */
export interface VanSaleContext {
  tripId: string;
  tripNumber: string;
  vehicleLabel: string;
}

export type PosHoldOrderDto = Omit<PosCheckoutDto, 'amountTendered'>;

export interface PosDispatchOrderDto {
  paymentMethod?: 'Cash' | 'Card' | 'Bank Transfer' | 'Online Payment';
  amountTendered?: number;
  reference?: string;
}

@Injectable()
export class PosService {
  constructor(private readonly prisma: PrismaService) {}

  private async preparePosCart(
    tx: PrismaTx,
    dto: PosHoldOrderDto,
    actor: ActorInfo,
  ) {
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

    let subtotalCents = 0;
    let discountCents = 0;
    let totalFreeBottles = 0;
    const bottlesByProduct = new Map<string, number>();
    const orderItems: {
      productId: string;
      productNameSnapshot: string;
      productSkuSnapshot: string;
      unit: PackagingUnit;
      bottlesPerUnit: number;
      quantity: number;
      unitPrice: number;
      discountPct: number;
      lineTaxAmount: number;
      lineTotal: number;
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

      const unitPriceCents = resolveProductUnitPriceCents(
        prod,
        line.unit,
        contractMap.get(prod.id),
      );

      const safeDisc = Math.min(
        Math.max(0, line.discountPct ?? custDefaultDisc),
        maxDiscountPct,
      );

      const grossCents = line.quantity * unitPriceCents;
      const lineDiscCents = percentOfCents(grossCents, safeDisc);
      subtotalCents += grossCents;
      discountCents += lineDiscCents;

      const bottlesPerUnit = getBottlesPerUnit(prod, line.unit);
      const paidBottles = toBottles(prod, line.unit, line.quantity);
      const freeBottles = Math.max(0, Math.trunc(line.freeBottles ?? 0));
      totalFreeBottles += freeBottles;

      bottlesByProduct.set(
        prod.id,
        (bottlesByProduct.get(prod.id) ?? 0) + paidBottles + freeBottles,
      );

      orderItems.push({
        productId: prod.id,
        productNameSnapshot: prod.name,
        productSkuSnapshot: prod.sku,
        unit: line.unit,
        bottlesPerUnit,
        quantity: line.quantity,
        unitPrice: fromCents(unitPriceCents),
        discountPct: roundMoney(safeDisc),
        lineTaxAmount: 0,
        lineTotal: fromCents(Math.max(0, grossCents - lineDiscCents)),
      });

      if (freeBottles > 0) {
        orderItems.push({
          productId: prod.id,
          productNameSnapshot: `${prod.name} (Free Issue)`,
          productSkuSnapshot: prod.sku,
          unit: 'Bottle',
          bottlesPerUnit: 1,
          quantity: freeBottles,
          unitPrice: 0,
          discountPct: 0,
          lineTaxAmount: 0,
          lineTotal: 0,
        });
      }
    }

    const afterLineNetCents = Math.max(0, subtotalCents - discountCents);
    const rawCartDiscVal = Math.max(0, dto.cartDiscountValue ?? 0);
    if (rawCartDiscVal > 0 && afterLineNetCents > 0) {
      const extraDiscountCents =
        dto.cartDiscountType === 'amount'
          ? toCents(rawCartDiscVal)
          : percentOfCents(afterLineNetCents, Math.min(100, rawCartDiscVal));
      const maxTotalAllowedDiscountCents = percentOfCents(
        subtotalCents,
        maxDiscountPct,
      );
      if (discountCents + extraDiscountCents > maxTotalAllowedDiscountCents + 1) {
        throw new BadRequestException(
          `Total POS discount cannot exceed ${maxDiscountPct}% (${actor.role} cap: LKR ${fromCents(maxTotalAllowedDiscountCents).toLocaleString()}).`,
        );
      }
      discountCents = Math.min(subtotalCents, discountCents + extraDiscountCents);
    }

    const roundedDiscount = fromCents(discountCents);
    const netSubtotalCents = Math.max(0, subtotalCents - discountCents);
    const taxRatePct = toNumber(settings?.taxRatePct ?? 0);
    const taxCents = percentOfCents(netSubtotalCents, taxRatePct);
    const taxAmount = fromCents(taxCents);
    const totalAmount = fromCents(netSubtotalCents + taxCents);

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

    return {
      customer,
      settings,
      useFefo,
      subtotalCents,
      roundedDiscount,
      taxAmount,
      totalAmount,
      totalFreeBottles,
      bottlesByProduct,
      orderItems,
    };
  }

  async checkout(dto: PosCheckoutDto, actor: ActorInfo, van?: VanSaleContext) {
    return this.prisma.$transaction((tx) => this.checkoutInTx(tx, dto, actor, van));
  }

  async checkoutInTx(
    tx: PrismaTx,
    dto: PosCheckoutDto,
    actor: ActorInfo,
    van?: VanSaleContext,
  ) {
    {
      const {
        customer,
        settings,
        useFefo,
        subtotalCents,
        roundedDiscount,
        taxAmount,
        totalAmount,
        totalFreeBottles,
        bottlesByProduct,
        orderItems,
      } = await this.preparePosCart(tx, dto, actor);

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
      const docPrefix = van ? `VAN-${year}` : `POS-${year}`;
      const orderNumber = await nextDocNumber(tx, docPrefix, docPrefix, 4);
      const today = todayIso();

      // Lock and deduct FEFO unreserved stock (paid + free bonus bottles)
      for (const [productId, bottles] of bottlesByProduct.entries()) {
        if (van) {
          // Warehouse stock already left at load time; only the lorry is decremented.
          await deductVanStockInTx(tx, van.tripId, productId, bottles);
          continue;
        }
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
              note: `POS counter sale & dispatch (${alloc.bottles} ea)`,
              performedBy: actor.name,
            },
          });
        }
      }

      const freeNote =
        totalFreeBottles > 0
          ? ` (includes ${totalFreeBottles} free issue ea)`
          : '';

      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          orderType: 'Sales Order',
          channel: van ? 'Van' : 'POS',
          tripId: van?.tripId ?? null,
          customerId: customer.id,
          orderDate: today,
          deliveryDate: today,
          paymentType: dto.paymentMethod === 'Credit' ? 'Credit' : 'Cash',
          status: 'Delivered',
          warehouseName:
            settings?.warehouseName ?? 'Central Distribution Warehouse',
          salesRepId: actor.id,
          salesRepName: actor.name,
          discountAmount: roundedDiscount,
          taxAmount,
          totalAmount,
          stockReserved: false,
          stockDeducted: true,
          notes:
            dto.notes ??
            (van
              ? `Van sale ${van.tripNumber} (${van.vehicleLabel})${freeNote}`
              : `Counter POS instant dispatch${freeNote}`),
          billingAddressSnapshot: customer.billingAddress,
          deliveryAddressSnapshot: customer.deliveryAddress,
          items: {
            create: orderItems.map((it) => ({
              productId: it.productId,
              unit: it.unit,
              bottlesPerUnit: it.bottlesPerUnit,
              quantity: it.quantity,
              deliveredQty: it.quantity,
              unitPrice: it.unitPrice,
              discountPct: it.discountPct,
              lineTaxAmount: it.lineTaxAmount,
              lineTotal: it.lineTotal,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'Delivered',
              changedBy: actor.name,
              reason: van
                ? `Van sale on ${van.tripNumber}`
                : 'POS Counter Instant Checkout & Dispatch',
            },
          },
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
          subtotal: fromCents(subtotalCents),
          discountAmount: roundedDiscount,
          taxAmount,
          deliveryCharge: 0,
          creditNoteAmount: 0,
          totalAmount,
          paidAmount: isPaidNow ? totalAmount : 0,
          status: isPaidNow ? 'Paid' : 'Unpaid',
          customerNameSnapshot:
            customer.code === 'CUS-WALKIN' && dto.walkInName?.trim()
              ? dto.walkInName.trim()
              : customer.name,
          customerBillingAddressSnapshot: customer.billingAddress,
          customerPhoneSnapshot: customer.phone,
          warehouseName:
            settings?.warehouseName ?? 'Central Distribution Warehouse',
          salesRepName: actor.name,
          notes:
            dto.notes ??
            (van
              ? `Van sale ${van.tripNumber} (${van.vehicleLabel})${freeNote}`
              : `Counter POS instant dispatch${freeNote}`),
          items: {
            create: orderItems.map((it) => ({
              productId: it.productId,
              productNameSnapshot: it.productNameSnapshot,
              productSkuSnapshot: it.productSkuSnapshot,
              unit: it.unit,
              bottlesPerUnit: it.bottlesPerUnit,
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
        van ? 'Van Sales' : 'POS Dispatch',
        van ? `Van Sale (${van.tripNumber})` : 'Counter Checkout',
        `${orderNumber} / ${invoiceNumber} for ${customer.name} — LKR ${totalAmount.toLocaleString()} (${dto.paymentMethod})${freeNote}`,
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
    }
  }

  async holdOrder(dto: PosHoldOrderDto, actor: ActorInfo) {
    return this.prisma.$transaction(async (tx) => {
      const {
        customer,
        settings,
        useFefo,
        roundedDiscount,
        taxAmount,
        totalAmount,
        totalFreeBottles,
        bottlesByProduct,
        orderItems,
      } = await this.preparePosCart(tx, dto, actor);

      const year = new Date().getFullYear();
      const orderNumber = await nextDocNumber(
        tx,
        `POS-${year}`,
        `POS-${year}`,
        4,
      );
      const today = todayIso();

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
              quantityBottles: -alloc.bottles,
              reference: orderNumber,
              note: `POS counter hold reservation (${alloc.bottles} ea)`,
              performedBy: actor.name,
            },
          });
        }
      }

      const freeNote =
        totalFreeBottles > 0
          ? ` (includes ${totalFreeBottles} free issue ea)`
          : '';

      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          orderType: 'Sales Order',
          channel: 'POS',
          customerId: customer.id,
          orderDate: today,
          deliveryDate: today,
          paymentType: dto.paymentMethod === 'Credit' ? 'Credit' : 'Cash',
          status: 'On Hold',
          warehouseName:
            settings?.warehouseName ?? 'Central Distribution Warehouse',
          salesRepId: actor.id,
          salesRepName: actor.name,
          orderDiscountType:
            (dto.cartDiscountValue ?? 0) > 0
              ? (dto.cartDiscountType ?? 'percent')
              : null,
          orderDiscountValue: Math.max(0, dto.cartDiscountValue ?? 0),
          discountAmount: roundedDiscount,
          taxAmount,
          totalAmount,
          stockReserved: true,
          stockDeducted: false,
          notes:
            dto.notes ?? `Held at Counter POS${freeNote}`,
          billingAddressSnapshot: customer.billingAddress,
          deliveryAddressSnapshot: customer.deliveryAddress,
          items: {
            create: orderItems.map((it) => ({
              productId: it.productId,
              unit: it.unit,
              bottlesPerUnit: it.bottlesPerUnit,
              quantity: it.quantity,
              deliveredQty: 0,
              unitPrice: it.unitPrice,
              discountPct: it.discountPct,
              lineTaxAmount: it.lineTaxAmount,
              lineTotal: it.lineTotal,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'On Hold',
              changedBy: actor.name,
              reason: 'Held at Counter POS — Stock Reserved',
            },
          },
        },
        include: { items: true },
      });

      await recordActivity(
        tx,
        actor,
        'POS Hold',
        'Saved Held Bill',
        `${orderNumber} for ${customer.name} — LKR ${totalAmount.toLocaleString()} placed on hold${freeNote}`,
      );

      return {
        ok: true,
        message: `${orderNumber} saved to Held Bills (stock reserved).`,
        orderId: order.id,
        orderNumber,
        totalAmount,
      };
    });
  }

  async releaseHoldOrder(
    orderId: string,
    mode: 'resume' | 'remove',
    actor: ActorInfo,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: {
          items: { include: { product: true } },
          invoice: true,
          deliveryStops: true,
        },
      });
      if (!order) throw new NotFoundException('Held bill not found');
      if (
        order.channel !== 'POS' ||
        order.status !== 'On Hold' ||
        order.invoiceId ||
        order.invoice ||
        order.stockDeducted ||
        order.deliveryStops.length > 0
      ) {
        throw new BadRequestException(
          `Order ${order.orderNumber} is not an active POS held bill and cannot be ${mode === 'resume' ? 'resumed' : 'removed'}.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      if (order.stockReserved) {
        for (const line of order.items) {
          const remainingQty = Math.max(0, line.quantity - line.deliveredQty);
          if (remainingQty <= 0) continue;
          const bottles = toBottles(line.product, line.unit, remainingQty);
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
                note:
                  mode === 'resume'
                    ? `Released hold reservation for POS resume (${alloc.bottles} ea)`
                    : `Released reservation on removed held bill (${alloc.bottles} ea)`,
                performedBy: actor.name,
              },
            });
          }
        }
      }

      await tx.salesOrder.delete({ where: { id: order.id } });

      await recordActivity(
        tx,
        actor,
        'POS Hold',
        mode === 'resume' ? 'Resumed Held Bill' : 'Removed Held Bill',
        mode === 'resume'
          ? `${order.orderNumber} loaded back into Counter Cart and reservation released.`
          : `${order.orderNumber} removed from Held Bills and stock reservation released.`,
      );

      return {
        ok: true,
        message:
          mode === 'resume'
            ? `${order.orderNumber} resumed into Counter Cart.`
            : `${order.orderNumber} removed and reserved stock released.`,
        orderId: order.id,
        orderNumber: order.orderNumber,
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
      if (![
        'Confirmed',
      ].includes(order.status)) {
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
          const remainingQty = Math.max(0, line.quantity - line.deliveredQty);
          if (remainingQty <= 0) continue;
          const bottles = toBottles(line.product, line.unit, remainingQty);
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
                note: `Counter dispatch pickup (${alloc.bottles} ea)`,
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
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: 'Delivered',
              changedBy: actor.name,
              reason: 'Dispatched via Counter POS',
            },
          },
        },
      });

      let invoice = order.invoice;

      if (!invoice) {
        const created = await createInvoiceForOrderInTx(tx, order.id, actor, {
          forceFullDeliveredQty: true,
        });
        invoice = created.invoice;
      }

      let changeDue = 0;
      const dueCents = Math.max(
        0,
        toCents(invoice.totalAmount) - toCents(invoice.paidAmount),
      );
      const due = fromCents(dueCents);
      let finalPaidAmount = toNumber(invoice.paidAmount);

      if (dto.paymentMethod && dueCents > 0) {
        if (dto.paymentMethod === 'Cash' && dto.amountTendered !== undefined) {
          const tenderedCents = toCents(dto.amountTendered);
          if (tenderedCents < dueCents) {
            throw new BadRequestException(
              `Cash tendered (LKR ${fromCents(tenderedCents).toLocaleString()}) is less than invoice balance (LKR ${due.toLocaleString()}).`,
            );
          }
          changeDue = fromCents(tenderedCents - dueCents);
        }

        await applyCustomerPaymentInTx(
          tx,
          {
            customerId: order.customerId,
            method: dto.paymentMethod,
            type: 'Payment',
            amount: due,
            allocations: [{ invoiceId: invoice.id, amount: due }],
            reference: dto.reference ?? `POS Pickup ${order.orderNumber}`,
            activityModule: 'POS Dispatch',
          },
          actor,
        );
        finalPaidAmount = toNumber(invoice.totalAmount);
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
        paidAmount: finalPaidAmount,
        amountDue: fromCents(
          Math.max(0, toCents(invoice.totalAmount) - toCents(finalPaidAmount)),
        ),
        changeDue,
      };
    });
  }

  async settleCredit(
    dto: {
      customerId: string;
      method: CustomerPaymentMethod;
      amount: number;
      amountTendered?: number;
      allocations?: { invoiceId: string; amount: number }[];
      autoAllocate?: boolean;
      reference?: string;
      idempotencyKey?: string;
    },
    actor: ActorInfo,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const payCents = toCents(dto.amount);
      if (payCents <= 0) {
        throw new BadRequestException('Payment amount must be greater than zero');
      }

      let changeDue = 0;
      if (dto.method === 'Cash' && dto.amountTendered !== undefined) {
        const tenderedCents = toCents(dto.amountTendered);
        if (tenderedCents < payCents) {
          throw new BadRequestException(
            `Cash tendered (LKR ${fromCents(tenderedCents).toLocaleString()}) is less than amount received (LKR ${fromCents(payCents).toLocaleString()}).`,
          );
        }
        changeDue = fromCents(tenderedCents - payCents);
      }

      const res = await applyCustomerPaymentInTx(
        tx,
        {
          customerId: dto.customerId,
          method: dto.method,
          type: 'Payment',
          amount: fromCents(payCents),
          allocations: dto.allocations,
          autoAllocate:
            dto.allocations && dto.allocations.length > 0
              ? false
              : dto.autoAllocate ?? true,
          reference: dto.reference || 'Counter POS Credit Settlement',
          idempotencyKey: dto.idempotencyKey,
          activityModule: 'POS Counter',
        },
        actor,
      );

      return {
        ok: true,
        message: `${res.payment.receiptNumber} — Collected LKR ${res.payment.amount.toLocaleString()}.`,
        receiptNumber: res.payment.receiptNumber,
        paymentId: res.payment.id,
        totalAmount: res.payment.amount,
        changeDue,
        payment: res.payment,
      };
    });
  }
}
