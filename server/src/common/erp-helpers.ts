import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';

export type PrismaTx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

export function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toLocalIsoParts(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString();
}

export function todayIso(): string {
  return toLocalIsoParts().slice(0, 10);
}

export function nowTimestamp(): string {
  return toLocalIsoParts().slice(0, 19);
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return toLocalIsoParts(dt).slice(0, 10);
}

export function toBottles(
  bottlesPerCase: number,
  unit: string,
  qty: number,
): number {
  return unit === 'Case' ? qty * Math.max(1, bottlesPerCase) : qty;
}

export interface ActorInfo {
  id: string;
  name: string;
  role: string;
  permissions?: readonly string[];
}

export async function nextDocNumber(
  tx: PrismaTx,
  sequenceKey: string,
  displayPrefix: string,
  pad = 3,
): Promise<string> {
  const seq = await tx.documentSequence.upsert({
    where: { prefix: sequenceKey },
    create: { prefix: sequenceKey, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
  });
  return `${displayPrefix}-${String(seq.lastValue).padStart(pad, '0')}`;
}

export async function ensureBaseDefaults(prisma: PrismaService): Promise<void> {
  const settings = await prisma.systemSetting.findUnique({
    where: { id: 'default' },
  });
  if (!settings) {
    await prisma.systemSetting.create({
      data: {
        id: 'default',
        companyName: 'DrinkFlow Distributors',
        currency: 'LKR',
        warehouseName: 'Central Distribution Warehouse',
        warehouseAddress: 'Colombo, Sri Lanka',
        taxId: '',
        taxRatePct: 0,
        defaultCreditTermDays: 15,
        fefoEnabled: true,
        blockOverCreditLimit: true,
        lowStockAlertsEnabled: true,
        openingCashBalance: 0,
        openingBankBalance: 0,
      },
    });
  }
}

export async function syncOverdueInvoices(prisma: PrismaService): Promise<void> {
  const today = todayIso();
  await prisma.salesInvoice.updateMany({
    where: {
      status: { in: ['Unpaid', 'Partially Paid'] },
      dueDate: { lt: today },
    },
    data: { status: 'Overdue' },
  });
}

export async function recordActivity(
  tx: PrismaTx,
  actor: ActorInfo,
  module: string,
  action: string,
  details: string,
): Promise<void> {
  await tx.activityLog.create({
    data: {
      timestamp: nowTimestamp().replace('T', ' ').slice(0, 16),
      userName: actor.name,
      role: actor.role,
      module,
      action,
      details,
    },
  });
}

export interface BatchAllocation {
  batchId: string;
  bottles: number;
}

interface LockedBatchRow {
  id: string;
  onHandBottles: number;
  reservedBottles: number;
  warehouseZone: string;
  expiryDate: string;
  receivedDate: string;
}

/**
 * FEFO / FIFO batch stock allocator using FOR UPDATE row locking inside a transaction.
 */
export async function allocateFefoBatches(
  tx: PrismaTx,
  productId: string,
  bottles: number,
  mode: 'reserve' | 'release' | 'deduct_with_release' | 'deduct_direct',
  options?: { strict?: boolean; useFefo?: boolean; excludeQuarantine?: boolean },
): Promise<BatchAllocation[]> {
  if (bottles <= 0) return [];

  const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
    SELECT id, onHandBottles, reservedBottles, warehouseZone, expiryDate, receivedDate
    FROM \`InventoryBatch\`
    WHERE productId = ${productId}
    ORDER BY expiryDate ASC, receivedDate ASC
    FOR UPDATE
  `;

  const useFefo = options?.useFefo ?? true;
  const excludeQuarantine = options?.excludeQuarantine ?? mode !== 'release';
  const strict = options?.strict ?? true;

  const eligible = lockedBatches
    .filter((b) => {
      if (excludeQuarantine && b.warehouseZone === 'Quarantine Zone') {
        return false;
      }
      return mode === 'release' ? b.reservedBottles > 0 : b.onHandBottles > 0;
    })
    .sort((a, b) =>
      useFefo
        ? a.expiryDate.localeCompare(b.expiryDate)
        : a.receivedDate.localeCompare(b.receivedDate),
    );

  let remaining = bottles;
  const allocations: BatchAllocation[] = [];

  for (const batch of eligible) {
    if (remaining <= 0) break;

    if (mode === 'reserve') {
      const avail = Math.max(0, batch.onHandBottles - batch.reservedBottles);
      const take = Math.min(avail, remaining);
      if (take > 0) {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: { reservedBottles: batch.reservedBottles + take },
        });
        allocations.push({ batchId: batch.id, bottles: take });
        remaining -= take;
      }
    } else if (mode === 'release') {
      const take = Math.min(batch.reservedBottles, remaining);
      if (take > 0) {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: { reservedBottles: batch.reservedBottles - take },
        });
        allocations.push({ batchId: batch.id, bottles: take });
        remaining -= take;
      }
    } else if (mode === 'deduct_with_release') {
      const take = Math.min(batch.onHandBottles, remaining);
      if (take > 0) {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: {
            onHandBottles: batch.onHandBottles - take,
            reservedBottles: Math.max(0, batch.reservedBottles - take),
          },
        });
        allocations.push({ batchId: batch.id, bottles: take });
        remaining -= take;
      }
    } else {
      // Direct deduction must never consume stock already reserved for other orders
      const unreserved = Math.max(
        0,
        batch.onHandBottles - batch.reservedBottles,
      );
      const take = Math.min(unreserved, remaining);
      if (take > 0) {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: { onHandBottles: batch.onHandBottles - take },
        });
        allocations.push({ batchId: batch.id, bottles: take });
        remaining -= take;
      }
    }
  }

  if (strict && remaining > 0 && mode !== 'release') {
    throw new BadRequestException(
      `Insufficient unreserved inventory to fulfill ${bottles} bottles (${remaining} bottles short).`,
    );
  }

  return allocations;
}
