import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  todayIso,
  toNumber,
  type ActorInfo,
} from '../../common/erp-helpers.js';

export interface AdjustStockDto {
  productId: string;
  batchId?: string;
  type:
    | 'ADJUSTMENT'
    | 'DAMAGED_WRITEOFF'
    | 'EXPIRED_WRITEOFF'
    | 'MANUAL_DEDUCTION'
    | 'PURCHASE_RECEIPT';
  deltaBottles: number;
  batchNumber?: string;
  expiryDate?: string;
  note: string;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async adjustStock(dto: AdjustStockDto, actor: ActorInfo) {
    if (!Number.isInteger(dto.deltaBottles) || dto.deltaBottles === 0) {
      throw new BadRequestException(
        'Adjustment quantity must be a non-zero integer.',
      );
    }

    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
    });
    if (!product) throw new NotFoundException('Product not found');

    if (dto.type === 'MANUAL_DEDUCTION') {
      const perms = actor.permissions ?? [];
      const allowed =
        actor.role === 'Admin' ||
        perms.includes('*') ||
        perms.includes('inventory:manual_deduct');
      if (!allowed) {
        throw new ForbiddenException(
          'Only an Admin or a user with Manual Stock Deduction permission can deduct stock without a reason code.',
        );
      }
      if (dto.deltaBottles >= 0) {
        throw new BadRequestException('Manual deduction quantity must be negative.');
      }
    }

    if (dto.deltaBottles < 0 && !dto.batchId) {
      throw new BadRequestException(
        'Please select an existing batch to deduct or write off stock from.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      let targetBatchId = dto.batchId;

      if (dto.batchId) {
        const existing = await tx.inventoryBatch.findUnique({
          where: { id: dto.batchId },
        });
        if (!existing || existing.productId !== dto.productId) {
          throw new NotFoundException(
            'Selected batch was not found for this product.',
          );
        }

        const availableInBatch = Math.max(
          0,
          existing.onHandBottles - existing.reservedBottles,
        );
        if (
          dto.deltaBottles < 0 &&
          Math.abs(dto.deltaBottles) > availableInBatch
        ) {
          throw new BadRequestException(
            `Cannot deduct ${Math.abs(dto.deltaBottles)} bottles from batch ${existing.batchNumber}. Only ${availableInBatch} unreserved bottles available (${existing.reservedBottles} reserved for orders).`,
          );
        }

        const nextOnHand = existing.onHandBottles + dto.deltaBottles;
        const nextDamaged =
          dto.type === 'DAMAGED_WRITEOFF'
            ? existing.damagedBottles + Math.abs(dto.deltaBottles)
            : existing.damagedBottles;

        await tx.inventoryBatch.update({
          where: { id: existing.id },
          data: {
            onHandBottles: nextOnHand,
            damagedBottles: nextDamaged,
          },
        });
      } else {
        const created = await tx.inventoryBatch.create({
          data: {
            productId: dto.productId,
            batchNumber:
              dto.batchNumber?.trim() ||
              `ADJ-${todayIso().slice(2).replaceAll('-', '')}`,
            expiryDate: dto.expiryDate || addDaysIso(todayIso(), 180),
            receivedDate: todayIso(),
            onHandBottles: dto.deltaBottles,
            reservedBottles: 0,
            damagedBottles: 0,
            unitCostPerBottle: toNumber(product.purchasePricePerBottle),
          },
        });
        targetBatchId = created.id;
      }

      const ref = await nextDocNumber(tx, 'STK', 'STK', 4);
      const movement = await tx.stockMovement.create({
        data: {
          timestamp: nowTimestamp(),
          productId: dto.productId,
          batchId: targetBatchId,
          type: dto.type,
          quantityBottles: dto.deltaBottles,
          reference: ref,
          note: dto.note,
          performedBy: actor.name,
        },
      });

      await recordActivity(
        tx,
        actor,
        'Inventory',
        dto.type,
        `${product.name}: ${dto.deltaBottles > 0 ? '+' : ''}${dto.deltaBottles} bottles (${dto.note})`,
      );

      return {
        ok: true,
        message: `${product.name} adjusted by ${dto.deltaBottles > 0 ? '+' : ''}${dto.deltaBottles} bottles.`,
        movement,
      };
    });
  }
}
