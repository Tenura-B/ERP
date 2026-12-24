import {
  BadRequestException,
  Body,
  Controller,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  allocateFefoBatches,
  fromCents,
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  toBottles,
  toCents,
  todayIso,
  toNumber,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const createReturnSchema = z.object({
  kind: z.enum(['Customer Return', 'Supplier Return']),
  partyId: z.string().min(1),
  referenceNumber: z.string().trim().min(1),
  date: z.string().min(1),
  productId: z.string().min(1),
  batchId: z.string().optional(),
  unit: z.enum(['Case', 'Carton', 'Pack', 'Bottle']),
  quantity: z.coerce.number().int().min(1),
  condition: z.enum(['Good', 'Sellable', 'Damaged', 'Expired', 'Opened']),
  reason: z.string().trim().optional(),
  restockable: z.boolean().optional(),
  creditAmount: z.coerce.number().min(0),
  refundAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().optional(),
});

const resolveReturnSchema = z.object({
  resolution: z.enum([
    'Restocked',
    'Quarantined',
    'Written Off',
    'Returned to Supplier',
  ]),
});

const RESTOCKABLE_CONDITIONS = new Set(['Good', 'Sellable']);

@Controller('returns')
export class ReturnsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('returns:write')
  @Post()
  async create(
    @Body({ schema: createReturnSchema })
    body: z.infer<typeof createReturnSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({
        where: { id: body.productId },
      });
      if (!product) throw new NotFoundException('Product not found');

      if (body.kind === 'Customer Return') {
        const cust = await tx.customer.findUnique({
          where: { id: body.partyId },
        });
        if (!cust) throw new NotFoundException('Customer not found');

        const requestedBottles = toBottles(product, body.unit, body.quantity);
        const matchedInv = await tx.salesInvoice.findFirst({
          where: {
            customerId: cust.id,
            invoiceNumber: body.referenceNumber,
            status: { not: 'Voided' },
          },
          include: { items: true },
        });
        const matchedOrder = !matchedInv
          ? await tx.salesOrder.findFirst({
              where: {
                customerId: cust.id,
                orderNumber: body.referenceNumber,
                status: { notIn: ['Cancelled', 'Rejected'] },
              },
              include: { items: true },
            })
          : null;

        const docItems = matchedInv?.items ?? matchedOrder?.items ?? null;
        if (docItems) {
          const soldBottles = docItems
            .filter((it) => it.productId === product.id)
            .reduce(
              (sum, it) => sum + toBottles(product, it.unit, it.quantity),
              0,
            );
          if (soldBottles <= 0) {
            throw new BadRequestException(
              `${product.name} is not present on ${body.referenceNumber}.`,
            );
          }
          const priorReturns = await tx.returnRecord.findMany({
            where: {
              kind: 'Customer Return',
              partyId: cust.id,
              referenceNumber: body.referenceNumber,
              productId: product.id,
            },
          });
          const priorReturnedBottles = priorReturns.reduce(
            (sum, r) => sum + toBottles(product, r.unit, r.quantity),
            0,
          );
          if (priorReturnedBottles + requestedBottles > soldBottles) {
            throw new BadRequestException(
              `Return quantity (${requestedBottles} ea) exceeds remaining returnable quantity (${Math.max(0, soldBottles - priorReturnedBottles)} ea) on ${body.referenceNumber}.`,
            );
          }
        }
      } else {
        const sup = await tx.supplier.findUnique({
          where: { id: body.partyId },
        });
        if (!sup) throw new NotFoundException('Supplier not found');
      }

      if (body.batchId) {
        const batch = await tx.inventoryBatch.findUnique({
          where: { id: body.batchId },
        });
        if (!batch || batch.productId !== body.productId) {
          throw new BadRequestException(
            'Selected batch does not match product.',
          );
        }
      }

      const year = new Date().getFullYear();
      const returnNumber = await nextDocNumber(
        tx,
        `RET-${year}`,
        `RET-${year}`,
        3,
      );

      const canRestock = RESTOCKABLE_CONDITIONS.has(body.condition);

      const record = await tx.returnRecord.create({
        data: {
          kind: body.kind,
          partyId: body.partyId,
          referenceNumber: body.referenceNumber,
          date: body.date,
          productId: body.productId,
          batchId: body.batchId || null,
          unit: body.unit,
          quantity: body.quantity,
          condition: body.condition,
          reason: body.reason || null,
          restockable: canRestock ? (body.restockable ?? true) : false,
          creditAmount: fromCents(toCents(body.creditAmount)),
          refundAmount: fromCents(toCents(body.refundAmount ?? 0)),
          notes: body.notes || null,
          returnNumber,
          resolution: 'Pending Review',
        },
      });

      await recordActivity(
        tx,
        actor,
        'Returns',
        'Logged Return',
        `${returnNumber} (${body.kind} — ${body.quantity} ${body.unit}, ${body.condition})`,
      );

      return {
        ...record,
        creditAmount: toNumber(record.creditAmount),
        refundAmount: toNumber(record.refundAmount),
      };
    });
  }

  @RequirePermissions('returns:write')
  @Patch(':id/resolve')
  async resolve(
    @Param('id') id: string,
    @Body({ schema: resolveReturnSchema })
    body: z.infer<typeof resolveReturnSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.returnRecord.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Return record not found');
      if (!found.productId) {
        throw new BadRequestException(`${found.returnNumber} is a value-only lorry return, so there is no stock to process.`);
      }
      const ret = { ...found, productId: found.productId };
      if (ret.resolution !== 'Pending Review') {
        throw new BadRequestException(
          `${ret.returnNumber} has already been resolved (${ret.resolution}).`,
        );
      }

      if (body.resolution === 'Restocked') {
        if (ret.kind !== 'Customer Return') {
          throw new BadRequestException(
            'Only Customer Returns can be restocked into inventory.',
          );
        }
        if (!RESTOCKABLE_CONDITIONS.has(ret.condition)) {
          throw new BadRequestException(
            `Cannot restock a ${ret.condition} return into sellable stock. Choose Quarantined or Written Off.`,
          );
        }
      }

      if (
        body.resolution === 'Returned to Supplier' &&
        ret.kind !== 'Supplier Return'
      ) {
        throw new BadRequestException(
          'Returned to Supplier applies only to Supplier Return records.',
        );
      }

      const prod = await tx.product.findUnique({
        where: { id: ret.productId },
      });
      if (!prod) throw new NotFoundException('Product not found');
      const bottles = toBottles(prod, ret.unit, ret.quantity);
      const today = todayIso();

      if (body.resolution === 'Restocked') {
        const minHealthyExpiry = addDaysIso(today, 90);
        const healthyBatch = await tx.inventoryBatch.findFirst({
          where: {
            productId: ret.productId,
            quarantined: false,
            expiryDate: { gte: minHealthyExpiry },
          },
          orderBy: { expiryDate: 'asc' },
        });

        let batchId = healthyBatch?.id;
        if (healthyBatch) {
          await tx.inventoryBatch.update({
            where: { id: healthyBatch.id },
            data: { onHandBottles: healthyBatch.onHandBottles + bottles },
          });
        } else {
          const created = await tx.inventoryBatch.create({
            data: {
              productId: ret.productId,
              batchNumber: `RET-${ret.returnNumber.slice(-3)}`,
              expiryDate: addDaysIso(today, 120),
              receivedDate: today,
              onHandBottles: bottles,
              reservedBottles: 0,
              damagedBottles: 0,
              unitCostPerBottle: toNumber(prod.purchasePricePerBottle),
            },
          });
          batchId = created.id;
        }
        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: ret.productId,
            batchId,
            type: 'RETURN_RESTOCK',
            quantityBottles: bottles,
            reference: ret.returnNumber,
            note: `Restocked ${ret.condition.toLowerCase()} customer return (${ret.quantity} ${ret.unit})`,
            performedBy: actor.name,
          },
        });
      } else if (body.resolution === 'Quarantined') {
        if (ret.kind === 'Supplier Return') {
          await allocateFefoBatches(tx, ret.productId, bottles, 'deduct_direct', {
            strict: true,
          });
        }
        const qBatch = await tx.inventoryBatch.create({
          data: {
            productId: ret.productId,
            batchNumber: `QRN-${ret.returnNumber.slice(-3)}`,
            expiryDate: addDaysIso(today, 30),
            receivedDate: today,
            quarantined: true,
            onHandBottles: bottles,
            reservedBottles: 0,
            damagedBottles: RESTOCKABLE_CONDITIONS.has(ret.condition)
              ? 0
              : bottles,
            unitCostPerBottle: toNumber(prod.purchasePricePerBottle),
          },
        });
        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: ret.productId,
            batchId: qBatch.id,
            type: 'ADJUSTMENT',
            quantityBottles: bottles,
            reference: ret.returnNumber,
            note: `Moved ${bottles} ea to quarantine (${ret.condition})`,
            performedBy: actor.name,
          },
        });
      } else if (body.resolution === 'Written Off') {
        const targetBatch = ret.batchId
          ? await tx.inventoryBatch.findUnique({ where: { id: ret.batchId } })
          : ret.kind === 'Supplier Return'
            ? await tx.inventoryBatch.findFirst({
                where: {
                  productId: ret.productId,
                  onHandBottles: { gte: bottles },
                },
                orderBy: { expiryDate: 'asc' },
              })
            : null;

        let loggedBatchId = ret.batchId;
        if (targetBatch) {
          const avail = Math.max(
            0,
            targetBatch.onHandBottles - targetBatch.reservedBottles,
          );
          if (avail < bottles) {
            throw new BadRequestException(
              `Batch ${targetBatch.batchNumber} has only ${avail} unreserved units available to write off.`,
            );
          }
          await tx.inventoryBatch.update({
            where: { id: targetBatch.id },
            data: {
              onHandBottles: targetBatch.onHandBottles - bottles,
              damagedBottles: targetBatch.damagedBottles + bottles,
            },
          });
          loggedBatchId = targetBatch.id;
        }

        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: ret.productId,
            batchId: loggedBatchId,
            type:
              ret.condition === 'Expired'
                ? 'EXPIRED_WRITEOFF'
                : 'DAMAGED_WRITEOFF',
            quantityBottles: -bottles,
            reference: ret.returnNumber,
            note: `${ret.condition} return written off (${ret.quantity} ${ret.unit})`,
            performedBy: actor.name,
          },
        });
      } else if (body.resolution === 'Returned to Supplier') {
        const allocations = await allocateFefoBatches(
          tx,
          ret.productId,
          bottles,
          'deduct_direct',
          { strict: true, excludeQuarantine: false },
        );
        for (const alloc of allocations) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: ret.productId,
              batchId: alloc.batchId,
              type: 'SUPPLIER_RETURN',
              quantityBottles: -alloc.bottles,
              reference: ret.returnNumber,
              note: `Returned ${alloc.bottles} ea to supplier`,
              performedBy: actor.name,
            },
          });
        }
      }

      let linkedCreditNoteId: string | null = ret.creditNoteId ?? null;
      const creditCents = toCents(ret.creditAmount);

      if (creditCents > 0) {
        if (ret.kind === 'Customer Return') {
          const cust = await tx.customer.findUnique({
            where: { id: ret.partyId },
          });
          if (cust) {
            const matchedInv = await tx.salesInvoice.findFirst({
              where: {
                customerId: cust.id,
                invoiceNumber: ret.referenceNumber,
                status: { not: 'Voided' },
              },
            });
            const year = new Date().getFullYear();
            if (matchedInv) {
              const dueCents = Math.max(
                0,
                toCents(matchedInv.totalAmount) - toCents(matchedInv.paidAmount),
              );
              const invCreditCents = Math.min(creditCents, dueCents);
              if (invCreditCents > 0) {
                const invCredit = fromCents(invCreditCents);
                const cnNumber = await nextDocNumber(
                  tx,
                  `CN-${year}`,
                  `CN-${year}`,
                  3,
                );
                const nextTotalCents =
                  toCents(matchedInv.totalAmount) - invCreditCents;
                const cn = await tx.creditNote.create({
                  data: {
                    creditNoteNumber: cnNumber,
                    invoiceId: matchedInv.id,
                    customerId: cust.id,
                    date: today,
                    reason: `Return ${ret.returnNumber} (${body.resolution})`,
                    amount: invCredit,
                  },
                });
                linkedCreditNoteId = cn.id;

                await tx.salesInvoice.update({
                  where: { id: matchedInv.id },
                  data: {
                    creditNoteAmount: fromCents(
                      toCents(matchedInv.creditNoteAmount) + invCreditCents,
                    ),
                    totalAmount: fromCents(nextTotalCents),
                    status:
                      toCents(matchedInv.paidAmount) >= nextTotalCents
                        ? 'Paid'
                        : toCents(matchedInv.paidAmount) > 0
                          ? 'Partially Paid'
                          : matchedInv.status,
                  },
                });
              }
            }
            const curArCents = toCents(cust.outstandingBalance);
            const nextArCents = Math.max(0, curArCents - creditCents);
            const excessCents = Math.max(0, creditCents - curArCents);
            await tx.customer.update({
              where: { id: cust.id },
              data: {
                outstandingBalance: fromCents(nextArCents),
                ...(excessCents > 0
                  ? { creditBalance: { increment: fromCents(excessCents) } }
                  : {}),
              },
            });
          }
        } else if (body.resolution === 'Returned to Supplier') {
          const sup = await tx.supplier.findUnique({
            where: { id: ret.partyId },
          });
          if (sup) {
            await tx.supplier.update({
              where: { id: sup.id },
              data: {
                outstandingPayable: fromCents(
                  Math.max(0, toCents(sup.outstandingPayable) - creditCents),
                ),
              },
            });
          }
        }
      }

      const updated = await tx.returnRecord.update({
        where: { id },
        data: {
          resolution: body.resolution,
          ...(linkedCreditNoteId ? { creditNoteId: linkedCreditNoteId } : {}),
        },
      });

      await recordActivity(
        tx,
        actor,
        'Returns',
        'Approved Disposition',
        `${ret.returnNumber} → ${body.resolution}`,
      );

      return {
        ...updated,
        creditAmount: toNumber(updated.creditAmount),
        refundAmount: toNumber(updated.refundAmount),
      };
    });
  }
}

@Module({
  controllers: [ReturnsController],
})
export class ReturnsModule {}
