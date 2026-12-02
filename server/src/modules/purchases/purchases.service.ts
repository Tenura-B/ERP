import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { ADMIN_ROLE_NAME } from '../auth/permissions.js';
import {
  addDaysIso,
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  roundMoney,
  todayIso,
  toNumber,
  type ActorInfo,
} from '../../common/erp-helpers.js';

@Injectable()
export class PurchasesService {
  constructor(private readonly prisma: PrismaService) {}

  async createSupplier(
    dto: {
      code: string;
      name: string;
      category: string;
      contactName: string;
      phone: string;
      email: string;
      address: string;
      paymentTerms: string;
      active?: boolean;
    },
    actor: ActorInfo,
  ) {
    const dup = await this.prisma.supplier.findUnique({
      where: { code: dto.code },
    });
    if (dup) {
      throw new ConflictException(`Supplier code ${dto.code} already exists.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.create({
        data: { ...dto, outstandingPayable: 0 },
      });
      await recordActivity(
        tx,
        actor,
        'Purchases',
        'Added Supplier',
        `${dto.code} — ${dto.name}`,
      );
      return {
        ...supplier,
        outstandingPayable: toNumber(supplier.outstandingPayable),
      };
    });
  }

  async updateSupplier(
    id: string,
    dto: {
      code: string;
      name: string;
      category: string;
      contactName: string;
      phone: string;
      email: string;
      address: string;
      paymentTerms: string;
      active: boolean;
    },
    actor: ActorInfo,
  ) {
    const existing = await this.prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Supplier not found');

    if (dto.code !== existing.code) {
      const dup = await this.prisma.supplier.findUnique({
        where: { code: dto.code },
      });
      if (dup) {
        throw new ConflictException(`Supplier code ${dto.code} already exists.`);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.update({
        where: { id },
        data: dto,
      });
      await recordActivity(
        tx,
        actor,
        'Purchases',
        'Updated Supplier',
        `${dto.code} — ${dto.name}`,
      );
      return {
        ok: true,
        message: `${supplier.name} updated.`,
        supplier: {
          ...supplier,
          outstandingPayable: toNumber(supplier.outstandingPayable),
        },
      };
    });
  }

  async createPurchaseOrder(
    dto: {
      supplierId: string;
      expectedDate: string;
      notes?: string;
      items: { productId: string; casesOrdered: number; costPerCase: number }[];
    },
    actor: ActorInfo,
  ) {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: dto.supplierId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');

    for (const item of dto.items) {
      const prod = await this.prisma.product.findUnique({
        where: { id: item.productId },
      });
      if (!prod) throw new NotFoundException('Product not found');
    }

    const totalAmount = roundMoney(
      dto.items.reduce((s, i) => s + i.casesOrdered * i.costPerCase, 0),
    );

    return this.prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const poNumber = await nextDocNumber(tx, `PO-${year}`, `PO-${year}`, 3);

      const po = await tx.purchaseOrder.create({
        data: {
          poNumber,
          supplierId: dto.supplierId,
          orderDate: todayIso(),
          expectedDate: dto.expectedDate,
          status: 'Ordered',
          totalAmount,
          notes: dto.notes,
          items: {
            create: dto.items.map((i) => ({
              productId: i.productId,
              casesOrdered: i.casesOrdered,
              casesReceived: 0,
              costPerCase: roundMoney(i.costPerCase),
            })),
          },
        },
        include: { items: true },
      });

      await recordActivity(
        tx,
        actor,
        'Purchases',
        'Created PO',
        `${poNumber} created for LKR ${totalAmount.toLocaleString()}`,
      );
      return {
        ...po,
        totalAmount: toNumber(po.totalAmount),
        items: po.items.map((i) => ({
          ...i,
          costPerCase: toNumber(i.costPerCase),
        })),
      };
    });
  }

  async cancelPurchaseOrder(poId: string, actor: ActorInfo) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      include: { items: true },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    if (po.status === 'Cancelled') {
      throw new BadRequestException('Purchase order is already cancelled.');
    }
    if (
      po.status === 'Received' ||
      po.status === 'Partially Received' ||
      po.items.some((i) => i.casesReceived > 0)
    ) {
      throw new BadRequestException(
        'Cannot cancel a purchase order that has already received stock.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: 'Cancelled' },
      });
      await recordActivity(
        tx,
        actor,
        'Purchases',
        'Cancelled PO',
        `${po.poNumber} cancelled`,
      );
      return { ok: true, message: `${po.poNumber} cancelled.` };
    });
  }

  async receivePurchaseOrder(
    poId: string,
    dto: {
      warehouseZone: string;
      paymentStatus?: 'Unpaid' | 'Paid';
      paymentMethod?: 'Cash' | 'Bank Transfer' | 'Cheque';
      paymentReference?: string;
      items: {
        productId: string;
        casesReceived: number;
        batchNumber: string;
        expiryDate: string;
      }[];
    },
    actor: ActorInfo,
  ) {
    const positiveItems = dto.items.filter((i) => i.casesReceived > 0);
    if (positiveItems.length === 0) {
      throw new BadRequestException(
        'At least one line must have casesReceived greater than zero.',
      );
    }

    const paidImmediately = dto.paymentStatus === 'Paid';
    if (paidImmediately) {
      const perms = actor.permissions ?? [];
      if (
        actor.role !== ADMIN_ROLE_NAME &&
        !perms.includes('*') &&
        !perms.includes('payments:write')
      ) {
        throw new ForbiddenException(
          'Your role does not have permission to record supplier payments during GRN receiving.',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        include: { items: true, supplier: true },
      });
      if (!po) throw new NotFoundException('Purchase order not found');
      if (po.status === 'Cancelled') {
        throw new BadRequestException('Cannot receive a cancelled PO.');
      }
      if (po.status === 'Received') {
        throw new BadRequestException(
          `${po.poNumber} has already been fully received.`,
        );
      }

      // Validate requested receive quantities against remaining PO lines (prevents over-receiving)
      for (const rec of positiveItems) {
        const poLine = po.items.find((i) => i.productId === rec.productId);
        if (!poLine) {
          throw new BadRequestException(
            `Product ${rec.productId} is not part of ${po.poNumber}.`,
          );
        }
        const remaining = poLine.casesOrdered - poLine.casesReceived;
        if (rec.casesReceived > remaining) {
          throw new BadRequestException(
            `Over-receiving blocked: attempted to receive ${rec.casesReceived} cases, only ${remaining} cases remaining on ${po.poNumber}.`,
          );
        }
      }

      const year = new Date().getFullYear();
      const grnNumber = await nextDocNumber(tx, `GRN-${year}`, `GRN-${year}`, 3);
      let receivedValue = 0;

      for (const rec of positiveItems) {
        const product = await tx.product.findUnique({
          where: { id: rec.productId },
        });
        const poLine = po.items.find((i) => i.productId === rec.productId)!;
        const perCase = product?.bottlesPerCase ?? 12;
        const bottles = rec.casesReceived * perCase;
        const lineCostPerCase = toNumber(poLine.costPerCase);
        const unitCost =
          perCase > 0
            ? roundMoney(lineCostPerCase / perCase)
            : toNumber(product?.purchasePricePerBottle);

        receivedValue += rec.casesReceived * lineCostPerCase;

        const batch = await tx.inventoryBatch.create({
          data: {
            productId: rec.productId,
            batchNumber: rec.batchNumber,
            expiryDate: rec.expiryDate,
            receivedDate: todayIso(),
            warehouseZone: dto.warehouseZone,
            onHandBottles: bottles,
            reservedBottles: 0,
            damagedBottles: 0,
            unitCostPerBottle: unitCost,
          },
        });

        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: rec.productId,
            batchId: batch.id,
            type: 'PURCHASE_RECEIPT',
            quantityBottles: bottles,
            reference: grnNumber,
            note: `Received ${rec.casesReceived} cases on ${po.poNumber} (Batch ${rec.batchNumber})`,
            performedBy: actor.name,
          },
        });

        await tx.purchaseOrderItem.update({
          where: { id: poLine.id },
          data: { casesReceived: poLine.casesReceived + rec.casesReceived },
        });
      }

      receivedValue = roundMoney(receivedValue);

      const refreshedItems = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: po.id },
      });
      const allReceived = refreshedItems.every(
        (l) => l.casesReceived >= l.casesOrdered,
      );

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: allReceived ? 'Received' : 'Partially Received' },
      });

      await tx.goodsReceivedNote.create({
        data: {
          grnNumber,
          poId: po.id,
          supplierId: po.supplierId,
          receivedDate: todayIso(),
          receivedBy: actor.name,
          items: { create: positiveItems },
        },
      });

      if (receivedValue > 0) {
        const supTermDays =
          po.supplier.paymentTerms === 'Cash'
            ? 0
            : po.supplier.paymentTerms === 'Net 15'
              ? 15
              : 30;
        const supInvNum = await nextDocNumber(tx, 'SUP-INV', 'SUP-INV', 4);
        const supInv = await tx.supplierInvoice.create({
          data: {
            invoiceNumber: supInvNum,
            supplierId: po.supplierId,
            poId: po.id,
            issueDate: todayIso(),
            dueDate: addDaysIso(todayIso(), supTermDays),
            totalAmount: receivedValue,
            paidAmount: paidImmediately ? receivedValue : 0,
            status: paidImmediately ? 'Paid' : 'Unpaid',
          },
        });

        if (paidImmediately) {
          const paymentNumber = await nextDocNumber(
            tx,
            `SPAY-${year}`,
            `SPAY-${year}`,
            3,
          );
          await tx.supplierPayment.create({
            data: {
              paymentNumber,
              supplierId: po.supplierId,
              supplierInvoiceId: supInv.id,
              date: todayIso(),
              method: dto.paymentMethod ?? 'Cash',
              amount: receivedValue,
              reference: dto.paymentReference || grnNumber,
            },
          });
        } else {
          await tx.supplier.update({
            where: { id: po.supplierId },
            data: { outstandingPayable: { increment: receivedValue } },
          });
        }
      }

      await recordActivity(
        tx,
        actor,
        'Purchases',
        'Posted GRN',
        `${grnNumber} received stock for ${po.poNumber}${paidImmediately ? ` (Paid via ${dto.paymentMethod ?? 'Cash'})` : ''}`,
      );

      return {
        ok: true,
        message: `${grnNumber} received into warehouse inventory${paidImmediately ? ' and marked Paid' : ''}.`,
      };
    });
  }
}
