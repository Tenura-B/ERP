import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ensureBaseDefaults,
  syncOverdueInvoices,
  toNumber,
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
            include: { items: true },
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
    ]);

    return {
      activeUserId: currentUser.id,
      settings: {
        companyName: settings.companyName,
        currency: settings.currency,
        warehouseName: settings.warehouseName,
        warehouseAddress: settings.warehouseAddress,
        taxId: settings.taxId,
        taxRatePct: toNumber(settings.taxRatePct),
        defaultCreditTermDays: settings.defaultCreditTermDays,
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
        bottlesPerCase: p.bottlesPerCase,
        purchasePricePerBottle: toNumber(p.purchasePricePerBottle),
        sellingPricePerBottle: toNumber(p.sellingPricePerBottle),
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
        discountAmount: toNumber(o.discountAmount),
        taxAmount: toNumber(o.taxAmount),
        totalAmount: toNumber(o.totalAmount),
        items: o.items.map((it) => ({
          ...it,
          unitPrice: toNumber(it.unitPrice),
          discountPct: toNumber(it.discountPct),
        })),
      })),
      invoices: invoices.map((inv) => ({
        ...inv,
        subtotal: toNumber(inv.subtotal),
        discountAmount: toNumber(inv.discountAmount),
        taxAmount: toNumber(inv.taxAmount),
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
      })),
      expenses: expenses.map((e) => ({
        ...e,
        amount: toNumber(e.amount),
      })),
    };
  }
}

@Module({
  controllers: [BootstrapController],
})
export class BootstrapModule {}
