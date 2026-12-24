import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ensureBaseDefaults,
  fromCents,
  toCents,
  syncOverdueInvoices,
  toNumber,
  parsePaymentTerms,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import {
  parsePermissionsJson,
  resolvePermissionsForUser,
} from '../auth/permissions.js';

@Controller('bootstrap')
export class BootstrapController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('dashboard:view')
  @Get()
  async getBootstrap(@CurrentUser() currentUser: AuthenticatedUser) {
    await ensureBaseDefaults(this.prisma);
    await syncOverdueInvoices(this.prisma);

    const perms = new Set(currentUser.permissions);
    const hasAny = (...required: string[]) =>
      perms.has('*') || required.some((p) => perms.has(p));

    const canManageUsers = hasAny('users:manage');
    const canReadCatalog = hasAny(
      'products:read',
      'inventory:read',
      'orders:read',
      'purchases:read',
      'returns:read',
      'pos:access',
      'accounting:read',
      'reports:read',
      'deliveries:read',
      'vansales:write',
    );
    const canReadMovements = hasAny('inventory:read', 'accounting:read', 'reports:read');
    const canReadPurchases = hasAny(
      'purchases:read',
      'accounting:read',
      'payments:read',
      'reports:read',
    );
    const canReadCustomersFull = hasAny(
      'customers:read',
      'orders:read',
      'invoices:read',
      'payments:read',
      'pos:access',
      'vansales:write',
      'accounting:read',
      'reports:read',
    );
    const canReadCustomersBasic =
      canReadCustomersFull || hasAny('deliveries:read');
    const canReadOrders = hasAny(
      'orders:read',
      'pos:access',
      'deliveries:read',
      'accounting:read',
      'reports:read',
    );
    const canReadInvoices = hasAny(
      'invoices:read',
      'payments:read',
      'accounting:read',
      'reports:read',
    );
    const canReadPayments = hasAny(
      'payments:read',
      'accounting:read',
      'reports:read',
    );
    const canReadLogistics = hasAny(
      'deliveries:read',
      'vehicles:read',
      'pos:access',
      'reports:read',
    );
    const canReadReturns = hasAny('returns:read', 'accounting:read', 'reports:read');
    const canReadExpenses = hasAny('expenses:read', 'accounting:read', 'reports:read');
    const canManageTrips = hasAny('trips:read', 'trips:write', 'trips:settle', 'reports:read');
    const canReadTrips = canManageTrips || hasAny('vansales:write');
    const tripSince = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);

    const [
      settings,
      users,
      roles,
      invites,
      activityLogs,
      products,
      batches,
      movements,
      suppliers,
      purchaseOrders,
      grns,
      supplierInvoices,
      customers,
      orders,
      invoices,
      creditNotes,
      customerPayments,
      supplierPayments,
      vehicles,
      drivers,
      deliveries,
      returns,
      expenses,
      salesReps,
      routeTrips,
    ] = await Promise.all([
      this.prisma.systemSetting.findUniqueOrThrow({ where: { id: 'default' } }),
      canManageUsers
        ? this.prisma.systemUser.findMany({ orderBy: { createdAt: 'asc' } })
        : this.prisma.systemUser.findMany({ where: { id: currentUser.id } }),
      canManageUsers
        ? this.prisma.role.findMany({ orderBy: { createdAt: 'asc' } })
        : Promise.resolve([]),
      canManageUsers
        ? this.prisma.userInvite.findMany({
            where: { usedAt: null },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canManageUsers
        ? this.prisma.activityLog.findMany({
            orderBy: { createdAt: 'desc' },
            take: 80,
          })
        : Promise.resolve([]),
      canReadCatalog
        ? this.prisma.product.findMany({
            include: { customerPrices: true },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadCatalog
        ? this.prisma.inventoryBatch.findMany({ orderBy: { expiryDate: 'asc' } })
        : Promise.resolve([]),
      canReadMovements
        ? this.prisma.stockMovement.findMany({
            orderBy: { createdAt: 'desc' },
            take: 200,
          })
        : Promise.resolve([]),
      canReadPurchases
        ? this.prisma.supplier.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadPurchases
        ? this.prisma.purchaseOrder.findMany({
            include: { items: true },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadPurchases
        ? this.prisma.goodsReceivedNote.findMany({
            include: { items: true },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadPurchases
        ? this.prisma.supplierInvoice.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadCustomersBasic
        ? this.prisma.customer.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadOrders
        ? this.prisma.salesOrder.findMany({
            include: {
              items: true,
              statusHistory: { orderBy: { createdAt: 'asc' } },
            },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadInvoices
        ? this.prisma.salesInvoice.findMany({
            include: { items: true },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadInvoices
        ? this.prisma.creditNote.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadPayments
        ? this.prisma.customerPayment.findMany({
            include: { allocations: true },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadPayments
        ? this.prisma.supplierPayment.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadLogistics
        ? this.prisma.vehicle.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadLogistics
        ? this.prisma.driver.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadLogistics
        ? this.prisma.delivery.findMany({
            include: { stops: { include: { items: true } } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      canReadReturns
        ? this.prisma.returnRecord.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadExpenses
        ? this.prisma.expenseRecord.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canReadOrders
        ? this.prisma.systemUser.findMany({
            where: { status: 'Active' },
            select: { id: true, name: true, role: true },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canReadTrips
        ? this.prisma.routeTrip.findMany({
            where: {
              AND: [
                {
                  OR: [
                    { tripDate: { gte: tripSince } },
                    { status: { notIn: ['Settled', 'Cancelled'] } },
                  ],
                },
                canManageTrips
                  ? {}
                  : {
                      OR: [
                        { reps: { some: { userId: currentUser.id } } },
                        { reps: { none: {} } },
                      ],
                    },
              ],
            },
            include: {
              reps: true,
              stock: true,
              loads: { where: { cancelledAt: null }, include: { items: true }, orderBy: { loadNumber: 'asc' } },
              vehicle: { select: { registrationNumber: true, capacityCases: true } },
              driver: { select: { name: true } },
              orders: {
                select: {
                  id: true,
                  orderNumber: true,
                  customerId: true,
                  orderDate: true,
                  paymentType: true,
                  orderType: true,
                  notes: true,
                  salesRepName: true,
                  totalAmount: true,
                },
              },
              returns: { select: { creditAmount: true, refundAmount: true, priceDifference: true, priceDiffPaid: true } },
              expenses: { select: { amount: true, paymentMethod: true, category: true } },
            },
            orderBy: [{ tripDate: 'desc' }, { createdAt: 'desc' }],
          })
        : Promise.resolve([]),
    ]);

    const tripOrderNumbers = routeTrips.flatMap((t) => t.orders.map((o) => o.orderNumber));
    const tripCashPayments = tripOrderNumbers.length
      ? await this.prisma.customerPayment.findMany({
          where: {
            reference: { in: tripOrderNumbers },
            method: 'Cash',
            status: { not: 'Reversed' },
          },
          select: { reference: true, amount: true },
        })
      : [];
    const cashByOrder = new Map<string, number>();
    for (const p of tripCashPayments) {
      if (!p.reference) continue;
      cashByOrder.set(p.reference, (cashByOrder.get(p.reference) ?? 0) + toCents(p.amount));
    }

    const routePlans = await this.prisma.routePlan.findMany({
      orderBy: { createdAt: 'asc' },
    });

    const cheques = hasAny('payments:read', 'payments:write', 'trips:read', 'reports:read')
      ? await this.prisma.cheque.findMany({ orderBy: { createdAt: 'desc' } })
      : [];

    return {
      routePlans,
      cheques: cheques.map((c) => ({ ...c, amount: toNumber(c.amount) })),
      activeUserId: currentUser.id,
      settings: {
        companyName: settings.companyName,
        currency: settings.currency,
        warehouseName: settings.warehouseName,
        warehouseAddress: settings.warehouseAddress,
        taxId: settings.taxId,
        taxRatePct: toNumber(settings.taxRatePct),
        defaultCreditTermDays: settings.defaultCreditTermDays,
        paymentTerms: parsePaymentTerms(settings),
        fefoEnabled: settings.fefoEnabled,
        blockOverCreditLimit: settings.blockOverCreditLimit,
        lowStockAlertsEnabled: settings.lowStockAlertsEnabled,
        openingCashBalance: toNumber(settings.openingCashBalance),
        openingBankBalance: toNumber(settings.openingBankBalance),
      },
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        lastLogin: u.lastLogin,
        mustChangePassword: u.mustChangePassword,
        permissions: resolvePermissionsForUser(u),
      })),
      roles: roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description ?? '',
        permissions: parsePermissionsJson(r.permissionsJson),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      invites,
      activityLogs,
      products: products.map((p) => ({
        id: p.id,
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        brand: p.brand,
        category: p.category,
        variant: p.variant,
        bottlesPerPack: p.bottlesPerPack,
        bottlesPerCarton: p.bottlesPerCarton,
        bottlesPerCase: p.bottlesPerCase,
        purchasePricePerBottle: toNumber(p.purchasePricePerBottle),
        sellingPricePerBottle: toNumber(p.sellingPricePerBottle),
        packPrice:
          p.packPrice !== null && p.packPrice !== undefined
            ? toNumber(p.packPrice)
            : null,
        cartonPrice:
          p.cartonPrice !== null && p.cartonPrice !== undefined
            ? toNumber(p.cartonPrice)
            : null,
        wholesalePricePerCase: toNumber(p.wholesalePricePerCase),
        lowStockThresholdCases: p.lowStockThresholdCases,
        brandColor: p.brandColor,
        active: p.active,
        customerPrices: Object.fromEntries(
          p.customerPrices.map((cp) => [cp.customerId, toNumber(cp.casePrice)]),
        ),
      })),
      batches: batches.map((b) => ({
        ...b,
        unitCostPerBottle: toNumber(b.unitCostPerBottle),
        sellingPricePerBottle:
          b.sellingPricePerBottle === null ? null : toNumber(b.sellingPricePerBottle),
      })),
      movements,
      suppliers: suppliers.map((s) => ({
        ...s,
        outstandingPayable: toNumber(s.outstandingPayable),
      })),
      purchaseOrders: purchaseOrders.map((po) => ({
        ...po,
        totalAmount: toNumber(po.totalAmount),
        items: po.items.map((it) => ({
          ...it,
          costPerCase: toNumber(it.costPerCase),
        })),
      })),
      grns,
      supplierInvoices: supplierInvoices.map((si) => ({
        ...si,
        totalAmount: toNumber(si.totalAmount),
        paidAmount: toNumber(si.paidAmount),
      })),
      customers: customers.map((c) => ({
        ...c,
        creditLimit: canReadCustomersFull ? toNumber(c.creditLimit) : 0,
        outstandingBalance: canReadCustomersFull
          ? toNumber(c.outstandingBalance)
          : 0,
        creditBalance: canReadCustomersFull ? toNumber(c.creditBalance) : 0,
        customDiscountPct: canReadCustomersFull
          ? toNumber(c.customDiscountPct)
          : 0,
      })),
      orders: orders.map((o) => ({
        ...o,
        orderDiscountValue: toNumber(o.orderDiscountValue),
        deliveryCharge: toNumber(o.deliveryCharge),
        advancePaymentAmount: toNumber(o.advancePaymentAmount),
        discountAmount: toNumber(o.discountAmount),
        taxAmount: toNumber(o.taxAmount),
        totalAmount: toNumber(o.totalAmount),
        items: o.items.map((it) => ({
          ...it,
          unitPrice: toNumber(it.unitPrice),
          discountPct: toNumber(it.discountPct),
          lineTaxAmount: toNumber(it.lineTaxAmount),
          lineTotal: toNumber(it.lineTotal),
        })),
      })),
      invoices: invoices.map((inv) => ({
        ...inv,
        subtotal: toNumber(inv.subtotal),
        discountAmount: toNumber(inv.discountAmount),
        taxAmount: toNumber(inv.taxAmount),
        deliveryCharge: toNumber(inv.deliveryCharge),
        creditNoteAmount: toNumber(inv.creditNoteAmount),
        totalAmount: toNumber(inv.totalAmount),
        paidAmount: toNumber(inv.paidAmount),
        items: inv.items.map((it) => ({
          ...it,
          unitPrice: toNumber(it.unitPrice),
          discountPct: toNumber(it.discountPct),
        })),
      })),
      creditNotes: creditNotes.map((cn) => ({
        ...cn,
        amount: toNumber(cn.amount),
      })),
      customerPayments: customerPayments.map((cp) => ({
        ...cp,
        amount: toNumber(cp.amount),
        allocations: cp.allocations.map((a) => ({
          ...a,
          amount: toNumber(a.amount),
        })),
      })),
      supplierPayments: supplierPayments.map((sp) => ({
        ...sp,
        amount: toNumber(sp.amount),
      })),
      vehicles: vehicles.map((v) => ({
        ...v,
        monthlyFuelCost: canReadExpenses ? toNumber(v.monthlyFuelCost) : 0,
        monthlyMaintenanceCost: canReadExpenses
          ? toNumber(v.monthlyMaintenanceCost)
          : 0,
      })),
      drivers,
      deliveries: deliveries.map((d) => ({
        ...d,
        stops: d.stops.map((s) => ({
          ...s,
          cashExpected: canReadPayments || hasAny('deliveries:write') ? toNumber(s.cashExpected) : 0,
          cashCollected: canReadPayments || hasAny('deliveries:write') ? toNumber(s.cashCollected) : 0,
        })),
      })),
      returns: returns.map((r) => ({
        ...r,
        creditAmount: toNumber(r.creditAmount),
        refundAmount: toNumber(r.refundAmount),
        priceDifference: toNumber(r.priceDifference),
      })),
      expenses: expenses.map((e) => ({
        ...e,
        amount: toNumber(e.amount),
      })),
      salesReps,
      routeTrips: routeTrips.map((t) => {
        let salesCents = 0;
        let creditSalesCents = 0;
        let cashSalesCents = 0;
        let chequeSalesCents = 0;
        let exchangeCashSalesCents = 0;
        for (const o of t.orders) {
          const cents = toCents(o.totalAmount);
          const isExchange =
            o.orderType === 'Route Credit' && (o.notes ?? '').startsWith('Exchange price difference');
          // Outlet credit and cheque bills are a part of the day sale, which is already in the
          // total: they only say how that part was paid. Exchange differences are extra income.
          if (o.orderType !== 'Route Credit' || isExchange) salesCents += cents;
          if (o.paymentType === 'Credit') creditSalesCents += cents;
          else if (o.paymentType === 'Cheque') chequeSalesCents += cents;
          else if (isExchange) exchangeCashSalesCents += cents;
          cashSalesCents += cashByOrder.get(o.orderNumber) ?? 0;
        }
        const otherSalesCents = Math.max(
          0,
          salesCents - cashSalesCents - exchangeCashSalesCents - creditSalesCents - chequeSalesCents,
        );
        const returnsCents = t.returns.reduce(
          (s, r) => s + toCents(r.creditAmount) + toCents(r.refundAmount),
          0,
        );
        const refundCents = t.returns.reduce((s, r) => s + toCents(r.refundAmount), 0);
        const exchangeCashCents = t.returns
          .filter((r) => r.priceDiffPaid === 'Cash')
          .reduce((s, r) => s + toCents(r.priceDifference), 0);
        const expensesCents = t.expenses.reduce((s, e) => s + toCents(e.amount), 0);
        const cashExpensesCents = t.expenses
          .filter((e) => e.paymentMethod === 'Cash')
          .reduce((s, e) => s + toCents(e.amount), 0);
        let cogsCents = 0;
        let lossCents = 0;
        for (const r of t.stock) {
          const cost = toCents(r.unitCostPerBottle);
          cogsCents += (r.soldBottles - r.returnGoodBottles) * cost;
          lossCents += (r.shortageBottles + r.damagedOnVanBottles) * cost;
        }
        const netSalesCents = salesCents - returnsCents;
        const grossProfitCents = netSalesCents - cogsCents;
        const expectedCashCents =
          toCents(t.openingCash) + cashSalesCents + exchangeCashCents - refundCents - cashExpensesCents;
        return {
          id: t.id,
          tripNumber: t.tripNumber,
          tripDate: t.tripDate,
          routeName: t.routeName,
          vehicleId: t.vehicleId,
          vehicleRegistration: t.vehicle.registrationNumber,
          vehicleCapacityCases: t.vehicle.capacityCases,
          driverId: t.driverId,
          driverName: t.driver.name,
          status: t.status,
          openingCash: toNumber(t.openingCash),
          cashHandedIn: toNumber(t.cashHandedIn),
          cashVariance: toNumber(t.cashVariance),
          daySheet: t.daySheet ?? null,
          startMileage: t.startMileage,
          endMileage: t.endMileage,
          loadedAt: t.loadedAt,
          departedAt: t.departedAt,
          returnedAt: t.returnedAt,
          settledAt: t.settledAt,
          settledBy: t.settledBy,
          notes: t.notes,
          createdBy: t.createdBy,
          reps: t.reps.map((r) => ({ userId: r.userId, userName: r.userName })),
          stock: t.stock.map((r) => ({
            ...r,
            unitCostPerBottle: toNumber(r.unitCostPerBottle),
          })),
          loads: t.loads.map((l) => ({
            id: l.id,
            loadNumber: l.loadNumber,
            loadedAt: l.loadedAt,
            loadedBy: l.loadedBy,
            items: l.items.map((i) => ({ productId: i.productId, bottles: i.bottles })),
          })),
          orderIds: t.orders.map((o) => o.id),
          summary: {
            salesCount: t.orders.length,
            sales: fromCents(salesCents),
            cashSales: fromCents(cashSalesCents + exchangeCashSalesCents),
            creditSales: fromCents(creditSalesCents),
            chequeSales: fromCents(chequeSalesCents),
            otherSales: fromCents(otherSalesCents),
            returns: fromCents(returnsCents),
            cashRefunds: fromCents(refundCents),
            netSales: fromCents(netSalesCents),
            cogs: fromCents(cogsCents),
            grossProfit: fromCents(grossProfitCents),
            expenses: fromCents(expensesCents),
            expenseBreakdown: t.expenses.reduce<Record<string, number>>((acc, e) => {
              acc[e.category] = fromCents(toCents(acc[e.category] ?? 0) + toCents(e.amount));
              return acc;
            }, {}),
            stockLoss: fromCents(lossCents),
            netProfit: fromCents(grossProfitCents - expensesCents - lossCents),
            expectedCash: fromCents(expectedCashCents),
          },
        };
      }),
    };
  }
}

@Module({
  controllers: [BootstrapController],
})
export class BootstrapModule {}
