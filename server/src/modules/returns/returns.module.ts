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
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  roundMoney,
  toBottles,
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
  unit: z.enum(['Case', 'Bottle']),
  quantity: z.coerce.number().int().min(1),
  condition: z.enum(['Good', 'Damaged', 'Expired']),
  creditAmount: z.coerce.number().min(0),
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
          throw new BadRequestException('Selected batch does not match product.');
        }
      }

      const year = new Date().getFullYear();
      const returnNumber = await nextDocNumber(
        tx,
        `RET-${year}`,
        `RET-${year}`,
        3,
      );

      const record = await tx.returnRecord.create({
        data: {
          ...body,
          batchId: body.batchId || null,
          creditAmount: roundMoney(body.creditAmount),
          returnNumber,
          resolution: 'Pending Review',
        },
      });

      await recordActivity(
        tx,
        actor,
        'Returns',
        'Logged Return',
        `${returnNumber} (${body.kind} — ${body.quantity} ${body.unit})`,
      );

      return { ...record, creditAmount: toNumber(record.creditAmount) };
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
      const ret = await tx.returnRecord.findUnique({ where: { id } });
      if (!ret) throw new NotFoundException('Return record not found');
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
        if (ret.condition !== 'Good') {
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
      const bottles = toBottles(prod.bottlesPerCase, ret.unit, ret.quantity);
      const today = todayIso();

      if (body.resolution === 'Restocked') {
        const minHealthyExpiry = addDaysIso(today, 90);
        const healthyBatch = await tx.inventoryBatch.findFirst({
          where: {
            productId: ret.productId,
            warehouseZone: { not: 'Quarantine Zone' },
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
              warehouseZone: 'Ambient High-Bay',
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
            note: `Restocked good-condition customer return (${ret.quantity} ${ret.unit})`,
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
            warehouseZone: 'Quarantine Zone',
            onHandBottles: bottles,
            reservedBottles: 0,
            damagedBottles: ret.condition === 'Good' ? 0 : bottles,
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
            note: `Moved ${bottles} bottle(s) to Quarantine Zone (${ret.condition})`,
            performedBy: actor.name,
          },
        });
      } else if (body.resolution === 'Written Off') {
        // Deduct physical batch inventory if writing off stock already in warehouse (Supplier Return or target batch)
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
              `Batch ${targetBatch.batchNumber} has only ${avail} unreserved bottles available to write off.`,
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
              note: `Returned ${alloc.bottles} bottle(s) to supplier`,
              performedBy: actor.name,
            },
          });
        }
      }

      // Sync AR / AP financial impact
      const creditVal = roundMoney(toNumber(ret.creditAmount));
      if (creditVal > 0) {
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
              const due = roundMoney(
                Math.max(
                  0,
                  toNumber(matchedInv.totalAmount) -
                    toNumber(matchedInv.paidAmount),
                ),
              );
              const invCredit = roundMoney(Math.min(creditVal, due));
              if (invCredit > 0) {
                const cnNumber = await nextDocNumber(
                  tx,
                  `CN-${year}`,
                  `CN-${year}`,
                  3,
                );
                const nextTotal = roundMoney(
                  toNumber(matchedInv.totalAmount) - invCredit,
                );
                await tx.creditNote.create({
                  data: {
                    creditNoteNumber: cnNumber,
                    invoiceId: matchedInv.id,
                    customerId: cust.id,
                    date: today,
                    reason: `Return ${ret.returnNumber} (${body.resolution})`,
                    amount: invCredit,
                  },
                });
                await tx.salesInvoice.update({
                  where: { id: matchedInv.id },
                  data: {
                    creditNoteAmount: roundMoney(
                      toNumber(matchedInv.creditNoteAmount) + invCredit,
                    ),
                    totalAmount: nextTotal,
                    status:
                      toNumber(matchedInv.paidAmount) >= nextTotal
                        ? 'Paid'
                        : toNumber(matchedInv.paidAmount) > 0
                          ? 'Partially Paid'
                          : matchedInv.status,
                  },
                });
              }
            }
            const curAr = toNumber(cust.outstandingBalance);
            const nextAr = roundMoney(Math.max(0, curAr - creditVal));
            const excess = roundMoney(Math.max(0, creditVal - curAr));
            await tx.customer.update({
              where: { id: cust.id },
              data: {
                outstandingBalance: nextAr,
                ...(excess > 0 ? { creditBalance: { increment: excess } } : {}),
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
                outstandingPayable: roundMoney(
                  Math.max(0, toNumber(sup.outstandingPayable) - creditVal),
                ),
              },
            });
          }
        }
      }

      const updated = await tx.returnRecord.update({
        where: { id },
        data: { resolution: body.resolution },
      });

      await recordActivity(
        tx,
        actor,
        'Returns',
        'Approved Disposition',
        `${ret.returnNumber} → ${body.resolution}`,
      );

      return { ...updated, creditAmount: toNumber(updated.creditAmount) };
    });
  }
}

@Module({
  controllers: [ReturnsController],
})
export class ReturnsModule {}
