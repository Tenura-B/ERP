import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  nowTimestamp,
  recordActivity,
  roundMoney,
  todayIso,
  toNumber,
  type ActorInfo,
  type PrismaTx,
} from '../../common/erp-helpers.js';

export interface SaveProductDto {
  sku?: string;
  barcode?: string;
  name: string;
  brand: string;
  category: string;
  variant: string;
  bottlesPerPack?: number;
  bottlesPerCarton?: number;
  bottlesPerCase: number;
  purchasePricePerBottle: number;
  sellingPricePerBottle: number;
  packPrice?: number | null;
  cartonPrice?: number | null;
  wholesalePricePerCase: number;
  lowStockThresholdCases: number;
  brandColor: string;
  active: boolean;
  customerPrices?: Record<string, number>;
  openingCases?: number;
  openingZone?: string;
  openingExpiryDate?: string;
  openingBatchNumber?: string;
}

const BRAND_CODE_ALIASES: Record<string, string> = {
  COCACOLA: 'COKE',
  COCA: 'COKE',
  COKE: 'COKE',
  SPRITE: 'SPRT',
};

function buildBrandCode(brand: string, name: string): string {
  const source = brand.trim() || name.trim();
  const normalizedFull = source.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (BRAND_CODE_ALIASES[normalizedFull]) {
    return BRAND_CODE_ALIASES[normalizedFull];
  }
  const firstWord = source
    .split(/[\s-]+/)[0]
    ?.toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (firstWord && BRAND_CODE_ALIASES[firstWord]) {
    return BRAND_CODE_ALIASES[firstWord];
  }
  const code = (firstWord || normalizedFull || 'BEV').slice(0, 4);
  return code || 'BEV';
}

function extractVolumeCode(variant: string, name: string): string {
  const text = `${variant} ${name}`;
  const match = /(\d+(?:\.\d+)?)\s*(ml|ltr|litres|litre|cl|l)\b/i.exec(text);
  if (match) {
    const numeric = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(numeric) && numeric > 0) {
      if (unit === 'ml') return String(Math.round(numeric));
      if (unit === 'cl') return String(Math.round(numeric * 10));
      return String(Math.round(numeric * 1000));
    }
  }
  const fallbackDigits = /\d+/.exec(text);
  if (fallbackDigits) return fallbackDigits[0];
  const fallbackText = variant
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  return fallbackText || 'STD';
}

function computeEan13CheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(twelveDigits[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

async function generateUniqueSku(
  tx: PrismaTx,
  brand: string,
  name: string,
  variant: string,
): Promise<string> {
  const brandCode = buildBrandCode(brand, name);
  const volumeCode = extractVolumeCode(variant, name);
  const baseSku = `BEV-${brandCode}-${volumeCode}`;

  const baseExists = await tx.product.findUnique({
    where: { sku: baseSku },
    select: { id: true },
  });
  if (!baseExists) return baseSku;

  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${baseSku}-${String(suffix).padStart(2, '0')}`;
    const clash = await tx.product.findUnique({
      where: { sku: candidate },
      select: { id: true },
    });
    if (!clash) return candidate;
  }
}

async function generateUniqueInternalBarcode(tx: PrismaTx): Promise<string> {
  for (;;) {
    const seq = await tx.documentSequence.upsert({
      where: { prefix: 'BARCODE-200' },
      create: { prefix: 'BARCODE-200', lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });
    const payload = `200${String(seq.lastValue).padStart(9, '0')}`;
    const candidate = `${payload}${computeEan13CheckDigit(payload)}`;
    const clash = await tx.product.findUnique({
      where: { barcode: candidate },
      select: { id: true },
    });
    if (!clash) return candidate;
  }
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  private serialize(p: {
    id: string;
    sku: string;
    barcode: string;
    name: string;
    brand: string;
    category: string;
    variant: string;
    bottlesPerPack: number;
    bottlesPerCarton: number;
    bottlesPerCase: number;
    purchasePricePerBottle: unknown;
    sellingPricePerBottle: unknown;
    packPrice?: unknown;
    cartonPrice?: unknown;
    wholesalePricePerCase: unknown;
    lowStockThresholdCases: number;
    brandColor: string;
    active: boolean;
  }) {
    return {
      ...p,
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
    };
  }

  async save(id: string | undefined, dto: SaveProductDto, actor: ActorInfo) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = id
          ? await tx.product.findUnique({ where: { id } })
          : null;
        if (id && !existing) {
          throw new NotFoundException('Product not found');
        }

        const resolvedSku = existing
          ? existing.sku
          : dto.sku?.trim() ||
            (await generateUniqueSku(tx, dto.brand, dto.name, dto.variant));

        const resolvedBarcode = existing
          ? dto.barcode?.trim() || existing.barcode
          : dto.barcode?.trim() || (await generateUniqueInternalBarcode(tx));

        const data = {
          sku: resolvedSku,
          barcode: resolvedBarcode,
          name: dto.name,
          brand: dto.brand,
          category: dto.category,
          variant: dto.variant,
          bottlesPerPack: dto.bottlesPerPack ?? 6,
          bottlesPerCarton: dto.bottlesPerCarton ?? 12,
          bottlesPerCase: dto.bottlesPerCase,
          purchasePricePerBottle: roundMoney(dto.purchasePricePerBottle),
          sellingPricePerBottle: roundMoney(dto.sellingPricePerBottle),
          packPrice:
            dto.packPrice !== undefined && dto.packPrice !== null
              ? roundMoney(dto.packPrice)
              : null,
          cartonPrice:
            dto.cartonPrice !== undefined && dto.cartonPrice !== null
              ? roundMoney(dto.cartonPrice)
              : null,
          wholesalePricePerCase: roundMoney(dto.wholesalePricePerCase),
          lowStockThresholdCases: dto.lowStockThresholdCases,
          brandColor: dto.brandColor,
          active: dto.active,
        };

        const product = existing
          ? await tx.product.update({ where: { id: existing.id }, data })
          : await tx.product.create({ data });

        const openingCases = Math.max(0, Math.trunc(dto.openingCases ?? 0));
        if (!existing && openingCases > 0) {
          const openingBottles = openingCases * product.bottlesPerCase;
          const receivedDate = todayIso();
          const expiryDate =
            dto.openingExpiryDate?.trim() || addDaysIso(receivedDate, 180);
          const batchNumber =
            dto.openingBatchNumber?.trim() || `INIT-${resolvedSku}`;
          const warehouseZone =
            dto.openingZone?.trim() || 'Ambient High-Bay';

          const batch = await tx.inventoryBatch.create({
            data: {
              productId: product.id,
              batchNumber,
              expiryDate,
              receivedDate,
              warehouseZone,
              onHandBottles: openingBottles,
              reservedBottles: 0,
              damagedBottles: 0,
              unitCostPerBottle: roundMoney(dto.purchasePricePerBottle),
            },
          });

          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: product.id,
              batchId: batch.id,
              type: 'PURCHASE_RECEIPT',
              quantityBottles: openingBottles,
              reference: batchNumber,
              note: `Opening stock (${openingCases} cases / ${openingBottles} bottles) added on product creation`,
              performedBy: actor.name,
            },
          });
        }

        if (dto.customerPrices) {
          await tx.customerProductPrice.deleteMany({
            where: { productId: product.id },
          });
          const entries = Object.entries(dto.customerPrices).filter(
            ([custId, price]) => custId && price > 0,
          );
          if (entries.length > 0) {
            await tx.customerProductPrice.createMany({
              data: entries.map(([customerId, casePrice]) => ({
                productId: product.id,
                customerId,
                casePrice: roundMoney(casePrice),
              })),
            });
          }
        }

        await recordActivity(
          tx,
          actor,
          'Products',
          existing ? 'Updated Product' : 'Created Product',
          `${resolvedSku} — ${dto.name}`,
        );

        return this.serialize(product);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'P2002'
      ) {
        const meta = (error as { meta?: { target?: unknown } }).meta;
        const targetText = Array.isArray(meta?.target)
          ? meta.target.map((item) => String(item)).join(',').toLowerCase()
          : typeof meta?.target === 'string'
            ? meta.target.toLowerCase()
            : '';
        if (targetText.includes('barcode')) {
          throw new BadRequestException(
            'A beverage product with this Barcode already exists.',
          );
        }
        if (targetText.includes('sku')) {
          throw new BadRequestException(
            'A beverage product with this SKU already exists.',
          );
        }
        throw new BadRequestException(
          'A product with a duplicate SKU or Barcode already exists.',
        );
      }
      const msg = error instanceof Error ? error.message : 'Failed to save product';
      throw new BadRequestException(msg);
    }
  }

  async setActive(id: string, active: boolean, actor: ActorInfo) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Product not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id },
        data: { active },
      });
      await recordActivity(
        tx,
        actor,
        'Products',
        active ? 'Activated Product' : 'Archived Product',
        `${updated.sku} — ${updated.name}`,
      );
      return {
        ok: true,
        message: `${updated.name} marked as ${active ? 'Active' : 'Inactive'}.`,
        product: this.serialize(updated),
      };
    });
  }

  async remove(id: string, actor: ActorInfo) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Product not found');

    const [batches, poItems, orderItems, invoiceItems, returns] =
      await Promise.all([
        this.prisma.inventoryBatch.count({ where: { productId: id } }),
        this.prisma.purchaseOrderItem.count({ where: { productId: id } }),
        this.prisma.salesOrderItem.count({ where: { productId: id } }),
        this.prisma.salesInvoiceItem.count({ where: { productId: id } }),
        this.prisma.returnRecord.count({ where: { productId: id } }),
      ]);

    if (batches + poItems + orderItems + invoiceItems + returns > 0) {
      throw new ConflictException(
        'Cannot delete product with existing inventory or transaction history. Archive (deactivate) it instead.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id } });
      await recordActivity(
        tx,
        actor,
        'Products',
        'Deleted Product',
        `${existing.sku} — ${existing.name}`,
      );
      return { ok: true, message: `${existing.name} permanently deleted.` };
    });
  }
}
