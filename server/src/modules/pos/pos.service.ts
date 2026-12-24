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
  nextTripLoadNumber,
  nowTimestamp,
  percentOfCents,
  recordActivity,
  resolveProductUnitPriceCents,
  resolveTermDays,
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
  /** Route plan (lorry) the bill is assigned to. */
  routeId?: string;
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

  /** Validate an optional route assignment and return its id. */
  private async resolveRouteId(
    tx: PrismaTx,
    routeId?: string,
  ): Promise<string | null> {
    if (!routeId) return null;
    const route = await tx.routePlan.findUnique({ where: { id: routeId } });
    if (!route) throw new BadRequestException('Selected route no longer exists.');
    return route.id;
  }

  /**
   * Finds (or opens) today's trip for the route's lorry and issues the bill's
   * stock from the warehouse onto it, so the van stock stays exact.
   */
  private async loadRouteVanInTx(
    tx: PrismaTx,
    routeId: string,
    bottlesByProduct: Map<string, number>,
    useFefo: boolean,
    actor: ActorInfo,
    /** Load requests this load fulfils (put back to waiting if the load is cancelled). */
    requestIds: string[],
  ): Promise<VanSaleContext> {
    const route = await tx.routePlan.findUnique({ where: { id: routeId } });
    if (!route) throw new BadRequestException('Selected route no longer exists.');
    if (!route.vehicleId) {
      throw new BadRequestException(
        `Route ${route.name} has no lorry. Edit the route and choose a lorry first.`,
      );
    }
    // Serialise billing per lorry so two simultaneous bills cannot each open a trip.
    await tx.$queryRaw`SELECT id FROM \`Vehicle\` WHERE id = ${route.vehicleId} FOR UPDATE`;
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: route.vehicleId } });
    const now = nowTimestamp();

    let trip = await tx.routeTrip.findFirst({
      where: {
        vehicleId: vehicle.id,
        status: { in: ['Planned', 'Loaded', 'On Route', 'Returned'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (trip) {
      const [locked] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM \`RouteTrip\` WHERE id = ${trip.id} FOR UPDATE
      `;
      if (locked?.status !== trip.status) {
        throw new BadRequestException('This lorry was just updated by someone else. Try again.');
      }
    }
    if (trip?.status === 'Returned') {
      throw new BadRequestException(
        `${trip.tripNumber} has returned and is waiting to be settled. Settle it before billing this lorry again.`,
      );
    }
    if (!trip) {
      const driver =
        (vehicle.driverId
          ? await tx.driver.findUnique({ where: { id: vehicle.driverId } })
          : null) ?? (await tx.driver.findFirst({ where: { vehicleId: vehicle.id } }));
      if (!driver) {
        throw new BadRequestException(
          `Lorry ${vehicle.registrationNumber} has no driver assigned. Assign a driver first.`,
        );
      }
      const year = new Date().getFullYear();
      const tripNumber = await nextDocNumber(tx, `TRP-${year}`, `TRP-${year}`, 4);
      trip = await tx.routeTrip.create({
        data: {
          tripNumber,
          tripDate: todayIso(),
          routeName: route.name,
          vehicleId: vehicle.id,
          driverId: driver.id,
          status: 'On Route',
          startMileage: vehicle.mileageKm,
          loadedAt: now,
          departedAt: now,
          createdBy: actor.name,
          notes: 'Opened automatically from counter POS billing',
        },
      });
      await tx.vehicle.update({ where: { id: vehicle.id }, data: { status: 'On Route' } });
      await tx.driver.update({ where: { id: driver.id }, data: { status: 'On Route' } });
      // Leftover stock kept on this lorry from earlier days becomes the opening balance.
      const carried = await tx.vanStockItem.findMany({
        where: {
          carryClaimed: false,
          carriedOutBottles: { gt: 0 },
          trip: { vehicleId: vehicle.id, status: 'Settled' },
        },
      });
      for (const c of carried) {
        await tx.vanStockItem.upsert({
          where: { tripId_batchId: { tripId: trip.id, batchId: c.batchId } },
          update: {
            loadedBottles: { increment: c.carriedOutBottles },
            openingBottles: { increment: c.carriedOutBottles },
          },
          create: {
            tripId: trip.id,
            productId: c.productId,
            batchId: c.batchId,
            loadedBottles: c.carriedOutBottles,
            openingBottles: c.carriedOutBottles,
            unitCostPerBottle: c.unitCostPerBottle,
          },
        });
        await tx.vanStockItem.update({ where: { id: c.id }, data: { carryClaimed: true } });
      }
    } else if (trip.status !== 'On Route') {
      trip = await tx.routeTrip.update({
        where: { id: trip.id },
        data: { status: 'On Route', loadedAt: trip.loadedAt ?? now, departedAt: trip.departedAt ?? now },
      });
    }

    const loadNumber = await nextTripLoadNumber(tx, trip, vehicle.registrationNumber);
    const loadItems: { productId: string; batchId: string; bottles: number }[] = [];
    for (const [productId, bottles] of bottlesByProduct.entries()) {
      const allocations = await allocateFefoBatches(tx, productId, bottles, 'deduct_direct', {
        strict: true,
        useFefo,
      });
      for (const alloc of allocations) {
        const batch = await tx.inventoryBatch.findUniqueOrThrow({
          where: { id: alloc.batchId },
          select: { unitCostPerBottle: true },
        });
        await tx.vanStockItem.upsert({
          where: { tripId_batchId: { tripId: trip.id, batchId: alloc.batchId } },
          update: { loadedBottles: { increment: alloc.bottles } },
          create: {
            tripId: trip.id,
            productId,
            batchId: alloc.batchId,
            loadedBottles: alloc.bottles,
            unitCostPerBottle: batch.unitCostPerBottle,
          },
        });
        await tx.stockMovement.create({
          data: {
            timestamp: now,
            productId,
            batchId: alloc.batchId,
            type: 'VAN_LOAD',
            quantityBottles: -alloc.bottles,
            reference: trip.tripNumber,
            note: `Issued to lorry ${vehicle.registrationNumber}, Trip ${loadNumber} (${alloc.bottles} ea)`,
            performedBy: actor.name,
          },
        });
        loadItems.push({ productId, batchId: alloc.batchId, bottles: alloc.bottles });
      }
    }
    await tx.routeTripLoad.create({
      data: {
        tripId: trip.id,
        loadNumber,
        loadedAt: now,
        loadedBy: actor.name,
        requestIds,
        items: { create: loadItems },
      },
    });
    return {
      tripId: trip.id,
      tripNumber: trip.tripNumber,
      vehicleLabel: vehicle.registrationNumber,
    };
  }

  /**
   * Loads the lorry for its waiting counter bills: issues exactly the billed
   * items from the warehouse onto the lorry's trip and marks those bills loaded.
   * orderIds = manual selection; omitted = auto (every waiting bill of the route).
   */
  async loadLorryFromBillsInTx(
    tx: PrismaTx,
    routeId: string,
    orderIds: string[] | undefined,
    actor: ActorInfo,
    /** Edited load list from Van Stock; replaces the billed quantities. */
    items?: { productId: string; bottles: number }[],
  ) {
    const orders = await tx.salesOrder.findMany({
      where: {
        routeId,
        channel: 'Route',
        stockDeducted: false,
        status: { not: 'Cancelled' },
        ...(orderIds?.length ? { id: { in: orderIds } } : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!orders.length) {
      throw new BadRequestException(
        'No counter bills are waiting to be loaded for this lorry. Bill the items at the POS counter first.',
      );
    }
    const bottlesByProduct = new Map<string, number>();
    if (items) {
      for (const it of items) {
        if (it.bottles <= 0) continue;
        const prod = await tx.product.findUnique({ where: { id: it.productId } });
        if (!prod) throw new NotFoundException('Product not found');
        if (!prod.active) throw new BadRequestException(`${prod.name} is inactive.`);
        bottlesByProduct.set(it.productId, (bottlesByProduct.get(it.productId) ?? 0) + it.bottles);
      }
      if (!bottlesByProduct.size) {
        throw new BadRequestException('The load list is empty. Add at least one product.');
      }
    } else {
      for (const o of orders) {
        for (const it of o.items) {
          bottlesByProduct.set(
            it.productId,
            (bottlesByProduct.get(it.productId) ?? 0) + it.quantity * it.bottlesPerUnit,
          );
        }
      }
    }
    const settings = await tx.systemSetting.findUnique({ where: { id: 'default' } });
    const van = await this.loadRouteVanInTx(
      tx,
      routeId,
      bottlesByProduct,
      settings?.fefoEnabled ?? true,
      actor,
      orders.filter((o) => !o.invoiceId).map((o) => o.id),
    );
    // Old-style lorry bills (already invoiced) are sold on loading. New load requests
    // are not bills: the stock just goes onto the lorry and End Day decides what sold.
    const soldByBills = new Map<string, number>();
    for (const o of orders.filter((x) => x.invoiceId)) {
      for (const it of o.items) {
        soldByBills.set(it.productId, (soldByBills.get(it.productId) ?? 0) + it.quantity * it.bottlesPerUnit);
      }
    }
    for (const [productId, bottles] of soldByBills.entries()) {
      await deductVanStockInTx(tx, van.tripId, productId, bottles);
    }
    for (const o of orders) {
      const legacy = !!o.invoiceId;
      const toStatus = legacy ? 'Delivered' : 'Completed';
      await tx.salesOrder.update({
        where: { id: o.id },
        data: legacy
          ? {
              channel: 'Van',
              tripId: van.tripId,
              status: toStatus,
              stockDeducted: true,
              notes: `Van sale ${van.tripNumber} (${van.vehicleLabel})`,
            }
          : {
              // Load request fulfilled: stock is on the lorry. Not a sale (orderType 'Lorry Load').
              status: toStatus,
              stockDeducted: true,
              notes: `Loaded on lorry ${van.vehicleLabel} (${van.tripNumber}). Not a sale.`,
              statusHistory: {
                create: {
                  fromStatus: o.status,
                  toStatus,
                  changedBy: actor.name,
                  reason: `Loaded on lorry ${van.vehicleLabel} (${van.tripNumber})`,
                },
              },
            },
      });
      for (const it of o.items) {
        await tx.salesOrderItem.update({
          where: { id: it.id },
          data: { deliveredQty: it.quantity },
        });
      }
    }
    await recordActivity(
      tx,
      actor,
      'Van Sales',
      'Loaded Lorry From Bills',
      `${van.tripNumber} — ${orders.length} bill(s) loaded on ${van.vehicleLabel}`,
    );
    return {
      ok: true,
      message: `${orders.length} bill(s) loaded on ${van.vehicleLabel} (${van.tripNumber}).`,
      tripId: van.tripId,
    };
  }

  async checkout(dto: PosCheckoutDto, actor: ActorInfo, van?: VanSaleContext) {
    return this.prisma.$transaction((tx) => this.checkoutInTx(tx, dto, actor, van));
  }

  async checkoutInTx(
    tx: PrismaTx,
    dto: PosCheckoutDto,
    actor: ActorInfo,
    vanIn?: VanSaleContext,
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

      const van = vanIn;
      // Lorry load request: not a bill. Nothing is invoiced; stock leaves the warehouse only
      // when the lorry is loaded from the Van Stock screen (loadLorryFromBillsInTx).
      const routeBill = !van && !!dto.routeId;

      let changeDue = 0;
      // Amount actually paid now; less than the total = part payment (registered customers only).
      let paidNowAmount = dto.paymentMethod === 'Credit' ? 0 : totalAmount;
      if (dto.paymentMethod === 'Cash' && dto.amountTendered !== undefined) {
        const tendered = roundMoney(dto.amountTendered);
        if (tendered < totalAmount) {
          if (customer.code === 'CUS-WALKIN') {
            throw new BadRequestException(
              'Part payment needs a registered customer. Register or select the customer first.',
            );
          }
          if (tendered <= 0) {
            throw new BadRequestException(
              'Enter the amount received, or use Credit for an unpaid sale.',
            );
          }
          paidNowAmount = tendered;
        } else {
          changeDue = roundMoney(tendered - totalAmount);
        }
      }

      const year = new Date().getFullYear();
      const docPrefix = van ? `VAN-${year}` : routeBill ? `LRY-${year}` : `POS-${year}`;
      const orderNumber = await nextDocNumber(tx, docPrefix, docPrefix, 4);
      const today = todayIso();

      // Lock and deduct FEFO unreserved stock (paid + free bonus bottles)
      for (const [productId, bottles] of bottlesByProduct.entries()) {
        if (routeBill) continue;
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
          orderType: routeBill ? 'Lorry Load' : 'Sales Order',
          channel: van ? 'Van' : routeBill ? 'Route' : 'POS',
          tripId: van?.tripId ?? null,
          routeId: await this.resolveRouteId(tx, dto.routeId),
          customerId: customer.id,
          orderDate: today,
          deliveryDate: today,
          paymentType: dto.paymentMethod === 'Credit' ? 'Credit' : 'Cash',
          status: routeBill ? 'Draft' : 'Delivered',
          warehouseName:
            settings?.warehouseName ?? 'Central Distribution Warehouse',
          salesRepId: actor.id,
          salesRepName: actor.name,
          discountAmount: roundedDiscount,
          taxAmount,
          totalAmount,
          stockReserved: false,
          stockDeducted: !routeBill,
          notes:
            dto.notes ??
            (van
              ? `Van sale ${van.tripNumber} (${van.vehicleLabel})${freeNote}`
              : routeBill
                ? `Lorry load request - waiting to be loaded${freeNote}`
                : `Counter POS instant dispatch${freeNote}`),
          billingAddressSnapshot: customer.billingAddress,
          deliveryAddressSnapshot: customer.deliveryAddress,
          items: {
            create: orderItems.map((it) => ({
              productId: it.productId,
              unit: it.unit,
              bottlesPerUnit: it.bottlesPerUnit,
              quantity: it.quantity,
              deliveredQty: routeBill ? 0 : it.quantity,
              unitPrice: it.unitPrice,
              discountPct: it.discountPct,
              lineTaxAmount: it.lineTaxAmount,
              lineTotal: it.lineTotal,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: routeBill ? 'Draft' : 'Delivered',
              changedBy: actor.name,
              reason: van
                ? `Van sale on ${van.tripNumber}`
                : routeBill
                  ? 'Lorry load request from POS'
                  : 'POS Counter Instant Checkout & Dispatch',
            },
          },
        },
        include: { items: true },
      });

      if (routeBill) {
        await recordActivity(
          tx,
          actor,
          'Van Sales',
          'Lorry Load Request',
          `${orderNumber} — waiting to be loaded on the lorry`,
        );
        return {
          ok: true,
          message: `${orderNumber} added to the lorry's load list. Load it from Van Stock.`,
          orderId: order.id,
          orderNumber,
          invoiceId: '',
          invoiceNumber: '',
          totalAmount,
          changeDue: 0,
          paidAmount: 0,
          payment: null,
        };
      }

      const termDays =
        dto.paymentMethod === 'Credit'
          ? resolveTermDays(
              customer.paymentTerms,
              settings,
              settings?.defaultCreditTermDays ?? 15,
            )
          : 0;

      const invoiceNumber = await nextDocNumber(
        tx,
        `INV-${year}`,
        `INV-${year}`,
        4,
      );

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
          paidAmount: paidNowAmount,
          status:
            paidNowAmount >= totalAmount
              ? 'Paid'
              : paidNowAmount > 0
                ? 'Partially Paid'
                : 'Unpaid',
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
      if (paidNowAmount > 0) {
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
            amount: paidNowAmount,
            status: 'Posted',
            collectedBy: actor.name,
            reference: dto.reference ?? orderNumber,
            allocations: {
              create: [{ invoiceId: invoice.id, amount: paidNowAmount }],
            },
          },
          include: { allocations: true },
        });
      }
      if (paidNowAmount < totalAmount) {
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            outstandingBalance: {
              increment: roundMoney(totalAmount - paidNowAmount),
            },
          },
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
        message: routeBill
          ? `${orderNumber} billed (${invoiceNumber}). Waiting to be loaded on the lorry.`
          : paidNowAmount > 0 && paidNowAmount < totalAmount
            ? `${orderNumber} dispatched (${invoiceNumber}). Part payment LKR ${paidNowAmount.toLocaleString()} received; LKR ${roundMoney(totalAmount - paidNowAmount).toLocaleString()} outstanding.`
            : `${orderNumber} completed and dispatched (${invoiceNumber}).`,
        orderId: order.id,
        orderNumber,
        invoiceId: invoice.id,
        invoiceNumber,
        totalAmount,
        changeDue,
        paidAmount: paidNowAmount,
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
          routeId: await this.resolveRouteId(tx, dto.routeId),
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
