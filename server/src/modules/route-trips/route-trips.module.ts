import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import {
  addDaysIso,
  allocateFefoBatches,
  applyCustomerPaymentInTx,
  resolveTermDays,
  deductVanStockInTx,
  fromCents,
  nextDocNumber,
  nextTripLoadNumber,
  nowTimestamp,
  percentOfCents,
  recordActivity,
  resolveProductUnitPriceCents,
  toBottles,
  toCents,
  todayIso,
  toNumber,
  vanAvailableBottles,
  VAN_SELLING_STATUSES,
  type PrismaTx,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { PosModule } from '../pos/pos.module.js';
import { PosService } from '../pos/pos.service.js';

const OPEN_TRIP_STATUSES = ['Planned', 'Loaded', 'On Route', 'Returned'];
/** Cash differences up to this (LKR) are treated as rounding and need no reason. */
export const CASH_VARIANCE_TOLERANCE = 1000;
const UNITS = ['Case', 'Carton', 'Pack', 'Bottle'] as const;

const quickRepSchema = z.object({
  name: z.string().trim().min(2, 'Enter the rep name'),
  email: z.string().trim().email().optional().or(z.literal('')),
});

const loadItemSchema = z.object({
  productId: z.string().min(1),
  unit: z.enum(UNITS),
  quantity: z.coerce.number().int().min(1),
});

const createTripSchema = z.object({
  tripDate: z.string().min(1),
  routeName: z.string().trim().optional().default(''),
  vehicleId: z.string().min(1),
  driverId: z.string().min(1),
  repIds: z.array(z.string().min(1)).optional().default([]),
  /** When given, the lorry is loaded and sent on route in the same step. */
  items: z.array(loadItemSchema).optional().default([]),
  openingCash: z.coerce.number().min(0).default(0),
  startMileage: z.coerce.number().int().min(0).optional(),
  notes: z.string().trim().optional(),
});

const loadSchema = z.object({
  items: z.array(loadItemSchema).min(1),
});

const loadFromBillsSchema = z.object({
  routeId: z.string().min(1),
  /** Manual load: only these bills. Leave out for auto load (all waiting bills). */
  orderIds: z.array(z.string().min(1)).optional(),
  /** Edited load list (bottles per product). Leave out to load exactly what was billed. */
  items: z
    .array(z.object({ productId: z.string().min(1), bottles: z.coerce.number().int().min(0) }))
    .optional(),
});

const returnTripSchema = z.object({
  endMileage: z.coerce.number().int().min(0).optional(),
});

const vanSaleSchema = z.object({
  customerId: z.string().min(1, 'Select the customer (shop)'),
  paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Credit']),
  amountTendered: z.coerce.number().min(0).optional(),
  cartDiscountType: z.enum(['percent', 'amount']).optional(),
  cartDiscountValue: z.coerce.number().min(0).optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        unit: z.enum(UNITS),
        quantity: z.coerce.number().int().min(1),
        freeBottles: z.coerce.number().int().min(0).optional().default(0),
        discountPct: z.coerce.number().min(0).max(50).optional(),
      }),
    )
    .min(1),
});

const vanReturnSchema = z.object({
  /** Optional: route returns are logged against the generic route customer. */
  customerId: z.string().optional(),
  settlement: z.enum(['Credit Account', 'Cash Refund', 'Free Replacement']).default('Free Replacement'),
  /** Everything the shop gives back in one go. */
  items: z
    .array(
      z
        .object({
          productId: z.string().min(1),
          cases: z.coerce.number().int().min(0).default(0),
          bottles: z.coerce.number().int().min(0).default(0),
          condition: z.enum(['Good', 'Damaged', 'Expired']),
          /** Batch the stock came from (optional; defaults to the lorry's oldest batch). */
          batchId: z.string().optional(),
          /** Exchange only: price per bottle the shop originally paid (default: today's price). */
          paidPerBottle: z.coerce.number().min(0).optional(),
        })
        .refine((i) => i.cases + i.bottles > 0, 'Enter how many came back'),
    )
    .min(1, 'Add at least one returned product')
    .max(50),
  /** Exchange only: what the shop gets from the lorry. Any product on board, not only the same one. */
  given: z
    .array(
      z.object({
        productId: z.string().min(1),
        bottles: z.coerce.number().int().min(1),
        /** Price per bottle charged for it (default: the product's current price). */
        pricePerBottle: z.coerce.number().positive().optional(),
      }),
    )
    .max(50)
    .default([]),
  /** Exchange worth more than what came back: the shop pays in cash, or it is billed on credit. */
  priceDiffPaid: z.enum(['Cash', 'Credit']).default('Cash'),
  /** Exchange worth less than what came back: pay the rest to the shop from the lorry cash. */
  refundShortfall: z.boolean().default(false),
  invoiceNumber: z.string().trim().optional(),
  reason: z.string().trim().optional(),
});

/** Simple return: only what the returned goods are worth. */
const returnValueSchema = z.object({
  customerId: z.string().optional(),
  amount: z.coerce.number().positive('Enter the return value').max(100_000_000),
  /** Cash Refund = comes off the cash to hand in; Credit Account = reduces what the shop owes. */
  settlement: z.enum(['Cash Refund', 'Credit Account']).default('Cash Refund'),
  type: z.enum(['Expired', 'Damaged', 'Other']).default('Expired'),
  note: z.string().trim().max(200).optional(),
});

const tripExpenseSchema = z.object({
  category: z.enum([
    'Fuel',
    'Vehicle Maintenance',
    'Driver & Rep Allowance',
    'Tolls & Parking',
    'General Operating',
  ]),
  amount: z.coerce.number().positive(),
  description: z.string().trim().min(1),
  paidTo: z.string().trim().min(1),
  paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Card']),
});

const settleSchema = z.object({
  /** Omit to accept the expected cash (no variance). */
  cashHandedIn: z.coerce.number().min(0).optional(),
  endMileage: z.coerce.number().int().min(0).optional(),
  /** Keep good leftover stock on the lorry for tomorrow (default). False = unload to warehouse. */
  carryOver: z.boolean().default(true),
  items: z
    .array(
      z.object({
        vanStockItemId: z.string().min(1),
        countedGoodBottles: z.coerce.number().int().min(0),
        damagedOnVanBottles: z.coerce.number().int().min(0).default(0),
      }),
    )
    .default([]),
  /**
   * Simple end-of-day count per product: what came back on the lorry.
   * Everything that left and did not come back is invoiced as that day's sales.
   */
  products: z
    .array(
      z.object({
        productId: z.string().min(1),
        returnedBottles: z.coerce.number().int().min(0),
        damagedBottles: z.coerce.number().int().min(0).default(0),
      }),
    )
    .default([]),
  /**
   * Money collected on the route today: cash and cheques from shops, including
   * previous days' dues. Applied to each shop's oldest unpaid invoices first.
   */
  collections: z
    .array(
      z.object({
        customerId: z.string().min(1),
        method: z.enum(['Cash', 'Cheque']),
        amount: z.coerce.number().positive('Enter the amount collected'),
        chequeNumber: z.string().trim().max(40).optional(),
        bankName: z.string().trim().max(60).optional(),
        branch: z.string().trim().max(60).optional(),
        chequeDate: z.string().trim().optional(),
      }),
    )
    .default([]),
  /**
   * Part of today's sale an outlet did not pay in cash: given on credit, or paid by cheque.
   * Each line becomes that outlet's own receivable (cheques are applied to it at once).
   */
  outletSales: z
    .array(
      z.object({
        customerId: z.string().min(1),
        method: z.enum(['Credit', 'Cheque']),
        amount: z.coerce.number().positive('Enter the amount'),
        chequeNumber: z.string().trim().max(40).optional(),
        bankName: z.string().trim().max(60).optional(),
        branch: z.string().trim().max(60).optional(),
        chequeDate: z.string().trim().optional(),
      }),
    )
    .default([]),
  /** Discounts given to outlets on today's sale (reduce the day's invoice). */
  discounts: z
    .array(
      z.object({
        customerId: z.string().optional(),
        outletName: z.string().trim().max(120).optional(),
        amount: z.coerce.number().positive('Enter the discount'),
        note: z.string().trim().max(120).optional(),
      }),
    )
    .default([]),
  /** Note count of the cash handed in: { "5000": 27, "1000": 19, "coins": 35.5 }. Sets cashHandedIn. */
  denominations: z.record(z.string(), z.coerce.number().min(0)).optional(),
  /** Required when counted cash differs from expected by more than the tolerance. */
  varianceReason: z
    .enum(['Counting error', 'Change given', 'Driver shortage', 'Unrecorded expense', 'Other'])
    .optional(),
  varianceNote: z.string().trim().max(300).optional(),
  /** Who bears a cash shortage. Driver = recovered from the driver/rep. */
  shortageChargedTo: z.enum(['Driver', 'Company']).optional(),
  /** Shop the day's sales are billed to; defaults to the walk-in / route customer. */
  customerId: z.string().optional(),
  notes: z.string().trim().optional(),
});

function canManageTrips(actor: AuthenticatedUser): boolean {
  return (
    actor.role === 'Admin' ||
    actor.permissions.includes('*') ||
    actor.permissions.includes('trips:write')
  );
}

/** Cash the crew must hand in: opening float + cash sales − cash refunds − cash expenses. */
export async function computeTripExpectedCashCents(
  tx: PrismaTx,
  tripId: string,
): Promise<number> {
  const trip = await tx.routeTrip.findUniqueOrThrow({
    where: { id: tripId },
    include: {
      orders: { select: { orderNumber: true } },
      returns: { select: { refundAmount: true, priceDifference: true, priceDiffPaid: true } },
      expenses: { select: { amount: true, paymentMethod: true } },
    },
  });
  const orderNumbers = trip.orders.map((o) => o.orderNumber);
  const cashPayments = orderNumbers.length
    ? await tx.customerPayment.findMany({
        where: {
          reference: { in: orderNumbers },
          method: 'Cash',
          status: { not: 'Reversed' },
        },
        select: { amount: true },
      })
    : [];
  const collected = await tx.customerPayment.findMany({
    where: {
      reference: `Trip ${trip.tripNumber} collection`,
      method: 'Cash',
      status: { not: 'Reversed' },
    },
    select: { amount: true },
  });
  let cents = toCents(trip.openingCash);
  for (const p of cashPayments) cents += toCents(p.amount);
  for (const p of collected) cents += toCents(p.amount);
  for (const r of trip.returns) {
    cents -= toCents(r.refundAmount);
    if (r.priceDiffPaid === 'Cash') cents += toCents(r.priceDifference);
  }
  for (const e of trip.expenses) {
    if (e.paymentMethod === 'Cash') cents -= toCents(e.amount);
  }
  return cents;
}

@Controller('route-trips')
export class RouteTripsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos: PosService,
  ) {}

  private async getTripOrThrow(tx: PrismaTx, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM \`RouteTrip\` WHERE id = ${id} FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Trip not found');
    return tx.routeTrip.findUniqueOrThrow({
      where: { id },
      include: { reps: true, vehicle: true, driver: true },
    });
  }

  /** Generic party for route returns that are not tied to a shop. */
  private walkInCustomer(tx: PrismaTx) {
    return tx.customer.upsert({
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

  /** Reduce what the shop owes; anything above that becomes its advance. */
  private async creditCustomer(
    tx: PrismaTx,
    customer: { id: string; outstandingBalance: Parameters<typeof toCents>[0] },
    cents: number,
  ) {
    const arCents = toCents(customer.outstandingBalance);
    const applied = Math.min(arCents, cents);
    const excess = cents - applied;
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        outstandingBalance: fromCents(arCents - applied),
        ...(excess > 0 ? { creditBalance: { increment: fromCents(excess) } } : {}),
      },
    });
  }

  private assertCrew(
    trip: { reps: { userId: string }[] },
    actor: AuthenticatedUser,
  ) {
    if (canManageTrips(actor)) return;
    // No reps assigned → any van-sales rep may sell from this lorry.
    if (trip.reps.length && !trip.reps.some((r) => r.userId === actor.id)) {
      throw new ForbiddenException('You are not assigned to this trip.');
    }
  }

  // ── Quick-register a sales rep (no login needed) ───────────────────────
  @RequirePermissions('trips:write')
  @Post('reps')
  async createRep(
    @Body({ schema: quickRepSchema }) body: z.infer<typeof quickRepSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const repPerms = JSON.stringify(['dashboard:view', 'vansales:write']);
      await tx.role.upsert({
        where: { name: 'Sales Rep' },
        update: {},
        create: {
          name: 'Sales Rep',
          description: 'Van sales representative',
          permissionsJson: repPerms,
        },
      });
      const role = await tx.role.findUniqueOrThrow({ where: { name: 'Sales Rep' } });
      const email = (
        body.email ||
        `rep-${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}@reps.local`
      ).toLowerCase();
      if (await tx.systemUser.findUnique({ where: { email } })) {
        throw new ConflictException('A user with this email already exists.');
      }
      const user = await tx.systemUser.create({
        data: {
          name: body.name,
          email,
          passwordHash: null,
          role: role.name,
          status: 'Active',
          lastLogin: 'Never logged in',
          permissionsJson: role.permissionsJson,
          mustChangePassword: false,
        },
      });
      await recordActivity(tx, actor, 'Van Sales', 'Registered Rep', body.name);
      return { ok: true, message: `Rep ${body.name} registered.`, rep: { id: user.id, name: user.name } };
    });
  }

  // ── Plan ────────────────────────────────────────────────────────────────
  @RequirePermissions('trips:write')
  @Post()
  async create(
    @Body({ schema: createTripSchema }) body: z.infer<typeof createTripSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.findUnique({
        where: { id: body.vehicleId },
      });
      if (!vehicle) throw new NotFoundException('Vehicle not found');
      if (vehicle.status === 'In Maintenance') {
        throw new BadRequestException(
          `${vehicle.registrationNumber} is in maintenance.`,
        );
      }
      const driver = await tx.driver.findUnique({
        where: { id: body.driverId },
      });
      if (!driver) throw new NotFoundException('Driver not found');
      if (driver.status === 'Off Duty') {
        throw new BadRequestException(`${driver.name} is off duty.`);
      }

      const clash = await tx.routeTrip.findFirst({
        where: {
          status: { in: OPEN_TRIP_STATUSES },
          OR: [{ vehicleId: vehicle.id }, { driverId: driver.id }],
        },
      });
      if (clash) {
        throw new ConflictException(
          `${clash.tripNumber} is still open for this vehicle or driver. Settle or cancel it first.`,
        );
      }

      const repIds = Array.from(new Set(body.repIds));
      const reps = repIds.length
        ? await tx.systemUser.findMany({
            where: { id: { in: repIds }, status: 'Active' },
            select: { id: true, name: true },
          })
        : [];
      if (reps.length !== repIds.length) {
        throw new BadRequestException('One or more sales reps are invalid.');
      }

      // A lorry may run different routes on different weekdays: pick the one for the trip date.
      let routeName = body.routeName;
      if (!routeName) {
        const weekday = new Date(`${body.tripDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
        const plans = await tx.routePlan.findMany({
          where: { vehicleId: vehicle.id, active: true, dayOfWeek: { in: [weekday, ''] } },
        });
        routeName = (plans.find((p) => p.dayOfWeek === weekday) ?? plans[0])?.name;
      }

      const year = new Date().getFullYear();
      const tripNumber = await nextDocNumber(tx, `TRP-${year}`, `TRP-${year}`, 4);
      const trip = await tx.routeTrip.create({
        data: {
          tripNumber,
          tripDate: body.tripDate,
          routeName: routeName || 'Daily Route',
          vehicleId: vehicle.id,
          driverId: driver.id,
          openingCash: fromCents(toCents(body.openingCash)),
          startMileage: body.startMileage ?? vehicle.mileageKm,
          notes: body.notes || null,
          createdBy: actor.name,
          reps: {
            create: reps.map((r) => ({ userId: r.id, userName: r.name })),
          },
        },
      });
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Planned Trip',
        `${tripNumber} — ${vehicle.registrationNumber} / ${driver.name}${reps.length ? ` / ${reps.map((r) => r.name).join(', ')}` : ''}`,
      );
      // Leftover stock kept on this lorry from earlier days becomes the opening balance.
      const carried = await tx.vanStockItem.findMany({
        where: {
          carryClaimed: false,
          carriedOutBottles: { gt: 0 },
          trip: { vehicleId: vehicle.id, status: 'Settled' },
        },
      });
      let carriedBottles = 0;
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
        await tx.vanStockItem.update({
          where: { id: c.id },
          data: { carryClaimed: true },
        });
        carriedBottles += c.carriedOutBottles;
      }
      if (carriedBottles > 0) {
        await tx.routeTrip.update({
          where: { id: trip.id },
          data: { status: 'Loaded', loadedAt: nowTimestamp() },
        });
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { status: 'On Route' },
        });
        await tx.driver.update({
          where: { id: driver.id },
          data: { status: 'On Route' },
        });
        await recordActivity(
          tx,
          actor,
          'Van Sales',
          'Carried Over Stock',
          `${tripNumber} — ${carriedBottles} ea carried over on ${vehicle.registrationNumber}`,
        );
      }
      if (body.items.length) {
        const loaded = await this.loadInTx(tx, trip.id, body.items, actor);
        return { ...loaded, tripId: trip.id };
      }
      return { ok: true, message: `${tripNumber} planned.`, tripId: trip.id };
    });
  }

  // ── Load the lorry from counter bills (auto = all waiting, manual = chosen) ──
  @RequirePermissions('trips:write')
  @Post('load-from-bills')
  async loadFromBills(
    @Body({ schema: loadFromBillsSchema }) body: z.infer<typeof loadFromBillsSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction((tx) =>
      this.pos.loadLorryFromBillsInTx(tx, body.routeId, body.orderIds, actor, body.items),
    );
  }

  // ── Issue stock to the lorry: each load is the day's next trip ─────────
  @RequirePermissions('trips:write')
  @Post(':id/load')
  async load(
    @Param('id') id: string,
    @Body({ schema: loadSchema }) body: z.infer<typeof loadSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction((tx) =>
      this.loadInTx(tx, id, body.items, actor),
    );
  }

  private async loadInTx(
    tx: PrismaTx,
    id: string,
    items: z.infer<typeof loadItemSchema>[],
    actor: AuthenticatedUser,
  ) {
    {
      const trip = await this.getTripOrThrow(tx, id);
      if (!['Planned', 'Loaded', 'On Route'].includes(trip.status)) {
        throw new BadRequestException(
          `Cannot load stock on a ${trip.status} trip.`,
        );
      }
      const loadNumber = await nextTripLoadNumber(tx, trip, trip.vehicle.registrationNumber);
      const loadItems: { productId: string; batchId: string; bottles: number }[] = [];
      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      // Capacity check (in full-case equivalents). Sales are only counted at End Day, so what
      // is really left from earlier trips is unknown: each later trip is checked on its own.
      const existing = await tx.vanStockItem.findMany({
        where: { tripId: id },
        include: { product: { select: { bottlesPerCase: true } } },
      });
      let casesOnBoard =
        loadNumber > 1
          ? 0
          : existing.reduce(
              (s, r) =>
                s +
                Math.max(0, vanAvailableBottles(r)) /
                  Math.max(1, r.product.bottlesPerCase),
              0,
            );

      let totalBottles = 0;
      for (const line of items) {
        const prod = await tx.product.findUnique({
          where: { id: line.productId },
        });
        if (!prod) throw new NotFoundException('Product not found');
        if (!prod.active) {
          throw new BadRequestException(`${prod.name} is inactive.`);
        }
        const bottles = toBottles(prod, line.unit, line.quantity);
        casesOnBoard += bottles / Math.max(1, prod.bottlesPerCase);
        if (casesOnBoard > trip.vehicle.capacityCases + 1e-9) {
          throw new BadRequestException(
            `Load exceeds ${trip.vehicle.registrationNumber} capacity of ${trip.vehicle.capacityCases} cases.`,
          );
        }

        const allocations = await allocateFefoBatches(
          tx,
          prod.id,
          bottles,
          'deduct_direct',
          { strict: true, useFefo },
        );
        for (const alloc of allocations) {
          const batch = await tx.inventoryBatch.findUniqueOrThrow({
            where: { id: alloc.batchId },
            select: { unitCostPerBottle: true },
          });
          await tx.vanStockItem.upsert({
            where: { tripId_batchId: { tripId: id, batchId: alloc.batchId } },
            update: { loadedBottles: { increment: alloc.bottles } },
            create: {
              tripId: id,
              productId: prod.id,
              batchId: alloc.batchId,
              loadedBottles: alloc.bottles,
              unitCostPerBottle: batch.unitCostPerBottle,
            },
          });
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: prod.id,
              batchId: alloc.batchId,
              type: 'VAN_LOAD',
              quantityBottles: -alloc.bottles,
              reference: trip.tripNumber,
              note: `Issued to lorry ${trip.vehicle.registrationNumber}, Trip ${loadNumber} (${alloc.bottles} ea)`,
              performedBy: actor.name,
            },
          });
          loadItems.push({ productId: prod.id, batchId: alloc.batchId, bottles: alloc.bottles });
        }
        totalBottles += bottles;
      }

      await tx.routeTripLoad.create({
        data: {
          tripId: id,
          loadNumber,
          loadedAt: nowTimestamp(),
          loadedBy: actor.name,
          items: { create: loadItems },
        },
      });

      if (trip.status === 'Planned' || trip.status === 'Loaded') {
        // Simple flow: once stock is issued the lorry is out selling.
        const now = nowTimestamp();
        await tx.routeTrip.update({
          where: { id },
          data: {
            status: 'On Route',
            loadedAt: trip.loadedAt ?? now,
            departedAt: now,
          },
        });
        await tx.vehicle.update({
          where: { id: trip.vehicleId },
          data: { status: 'On Route' },
        });
        await tx.driver.update({
          where: { id: trip.driverId },
          data: { status: 'On Route' },
        });
      }
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Loaded Lorry',
        `${trip.tripNumber} Trip ${loadNumber} — ${totalBottles} ea issued to ${trip.vehicle.registrationNumber}`,
      );
      return {
        ok: true,
        message: `Trip ${loadNumber} loaded on ${trip.vehicle.registrationNumber} and deducted from inventory.`,
      };
    }
  }

  // ── Cancel the latest load (wrong quantity): everything goes back to the warehouse ──
  @RequirePermissions('trips:write')
  @Post(':id/loads/:loadId/cancel')
  async cancelLoad(
    @Param('id') id: string,
    @Param('loadId') loadId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (actor.role !== 'Admin' && !actor.permissions.includes('*')) {
      throw new ForbiddenException('Only an Admin can cancel a load.');
    }
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (trip.status !== 'On Route') {
        throw new BadRequestException(`Cannot cancel a load on a ${trip.status} trip.`);
      }
      const loads = await tx.routeTripLoad.findMany({
        where: { tripId: id, cancelledAt: null },
        include: { items: true },
        orderBy: { loadNumber: 'desc' },
      });
      const load = loads.find((l) => l.id === loadId);
      if (!load) throw new NotFoundException('Load not found or already cancelled.');
      if (load.id !== loads[0].id) {
        throw new BadRequestException(`Only the latest load (Trip ${loads[0].loadNumber}) can be cancelled.`);
      }
      // routeId set = counter bill that was already sold when it was loaded.
      const sales = await tx.salesOrder.count({
        where: { tripId: id, OR: [{ createdAt: { gte: load.createdAt } }, { routeId: { not: null } }] },
      });
      const returns = await tx.returnRecord.count({
        where: { tripId: id, createdAt: { gte: load.createdAt } },
      });
      if (sales + returns > 0) {
        throw new BadRequestException(
          `Trip ${load.loadNumber} already has sales or returns, so its load cannot be cancelled.`,
        );
      }

      let totalBottles = 0;
      for (const it of load.items) {
        await tx.$queryRaw`SELECT id FROM \`VanStockItem\` WHERE tripId = ${id} AND batchId = ${it.batchId} FOR UPDATE`;
        const row = await tx.vanStockItem.findUnique({
          where: { tripId_batchId: { tripId: id, batchId: it.batchId } },
        });
        if (!row || Math.min(row.loadedBottles, vanAvailableBottles(row)) < it.bottles) {
          throw new BadRequestException('Some of this load has already left the lorry, so it cannot be cancelled.');
        }
        if (row.loadedBottles === it.bottles && !row.soldBottles && !row.returnGoodBottles && !row.returnDamagedBottles) {
          await tx.vanStockItem.delete({ where: { id: row.id } });
        } else {
          await tx.vanStockItem.update({
            where: { id: row.id },
            data: { loadedBottles: { decrement: it.bottles } },
          });
        }
        await tx.inventoryBatch.update({
          where: { id: it.batchId },
          data: { onHandBottles: { increment: it.bottles } },
        });
        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: it.productId,
            batchId: it.batchId,
            type: 'VAN_RETURN',
            quantityBottles: it.bottles,
            reference: trip.tripNumber,
            note: `Trip ${load.loadNumber} load cancelled, returned from lorry ${trip.vehicle.registrationNumber} (${it.bottles} ea)`,
            performedBy: actor.name,
          },
        });
        totalBottles += it.bottles;
      }

      // Counter load requests go back to "Waiting to be loaded".
      const requestIds = Array.isArray(load.requestIds) ? load.requestIds.map(String) : [];
      const requests = requestIds.length
        ? await tx.salesOrder.findMany({ where: { id: { in: requestIds } }, select: { id: true, status: true } })
        : [];
      for (const o of requests) {
        await tx.salesOrder.update({
          where: { id: o.id },
          data: {
            status: 'Draft',
            stockDeducted: false,
            notes: 'Lorry load request - waiting to be loaded',
            items: { updateMany: { where: {}, data: { deliveredQty: 0 } } },
            statusHistory: {
              create: {
                fromStatus: o.status,
                toStatus: 'Draft',
                changedBy: actor.name,
                reason: `Load cancelled (${trip.tripNumber} Trip ${load.loadNumber})`,
              },
            },
          },
        });
      }

      await tx.routeTripLoad.update({
        where: { id: load.id },
        data: { cancelledAt: nowTimestamp(), cancelledBy: actor.name },
      });

      if (loads.length === 1) {
        // Nothing is out any more. Close the day unless it still holds something to account for.
        const [stock, orders, returned, expenses] = await Promise.all([
          tx.vanStockItem.count({ where: { tripId: id } }),
          tx.salesOrder.count({ where: { tripId: id } }),
          tx.returnRecord.count({ where: { tripId: id } }),
          tx.expenseRecord.count({ where: { tripId: id } }),
        ]);
        const empty = stock + orders + returned + expenses === 0;
        await tx.routeTrip.update({
          where: { id },
          data: { status: empty ? 'Cancelled' : 'Loaded', departedAt: null },
        });
        await tx.vehicle.update({ where: { id: trip.vehicleId }, data: { status: 'Operational' } });
        await tx.driver.update({ where: { id: trip.driverId }, data: { status: 'Available' } });
      }
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Cancelled Lorry Load',
        `${trip.tripNumber} Trip ${load.loadNumber} — ${totalBottles} ea returned from ${trip.vehicle.registrationNumber} to the warehouse`,
      );
      return {
        ok: true,
        message: `Trip ${load.loadNumber} load cancelled. The stock is back in the warehouse.`,
      };
    });
  }

  // ── Status moves ───────────────────────────────────────────────────────
  @RequirePermissions('trips:write')
  @Post(':id/depart')
  async depart(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (trip.status !== 'Loaded') {
        throw new BadRequestException('Load the lorry before departure.');
      }
      await tx.routeTrip.update({
        where: { id },
        data: { status: 'On Route', departedAt: nowTimestamp() },
      });
      await tx.vehicle.update({
        where: { id: trip.vehicleId },
        data: { status: 'On Route' },
      });
      await tx.driver.update({
        where: { id: trip.driverId },
        data: { status: 'On Route' },
      });
      await recordActivity(tx, actor, 'Van Sales', 'Trip Departed', trip.tripNumber);
      return { ok: true, message: `${trip.tripNumber} is on route.` };
    });
  }

  @RequirePermissions('trips:write')
  @Post(':id/return')
  async markReturned(
    @Param('id') id: string,
    @Body({ schema: returnTripSchema }) body: z.infer<typeof returnTripSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (!VAN_SELLING_STATUSES.includes(trip.status as never)) {
        throw new BadRequestException(
          `Cannot mark a ${trip.status} trip as returned.`,
        );
      }
      if (
        body.endMileage !== undefined &&
        trip.startMileage !== null &&
        body.endMileage < trip.startMileage
      ) {
        throw new BadRequestException(
          'End mileage cannot be less than start mileage.',
        );
      }
      await tx.routeTrip.update({
        where: { id },
        data: {
          status: 'Returned',
          returnedAt: nowTimestamp(),
          endMileage: body.endMileage ?? null,
        },
      });
      await tx.vehicle.update({
        where: { id: trip.vehicleId },
        data: {
          status: 'Operational',
          ...(body.endMileage !== undefined &&
          body.endMileage > trip.vehicle.mileageKm
            ? { mileageKm: body.endMileage }
            : {}),
        },
      });
      await tx.driver.update({
        where: { id: trip.driverId },
        data: { status: 'Available' },
      });
      await recordActivity(tx, actor, 'Van Sales', 'Trip Returned', trip.tripNumber);
      return {
        ok: true,
        message: `${trip.tripNumber} returned — ready for settlement.`,
      };
    });
  }

  @RequirePermissions('trips:write')
  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (!['Planned', 'Loaded'].includes(trip.status)) {
        throw new BadRequestException(
          'Only planned or loaded (not departed) trips can be cancelled.',
        );
      }
      const salesCount = await tx.salesOrder.count({ where: { tripId: id } });
      if (salesCount > 0) {
        throw new BadRequestException('Trip already has sales; settle it instead.');
      }
      const rows = await tx.vanStockItem.findMany({ where: { tripId: id } });
      for (const r of rows) {
        if (r.loadedBottles <= 0) continue;
        await tx.inventoryBatch.update({
          where: { id: r.batchId },
          data: { onHandBottles: { increment: r.loadedBottles } },
        });
        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: r.productId,
            batchId: r.batchId,
            type: 'VAN_RETURN',
            quantityBottles: r.loadedBottles,
            reference: trip.tripNumber,
            note: 'Trip cancelled — stock returned from lorry',
            performedBy: actor.name,
          },
        });
      }
      await tx.vanStockItem.deleteMany({ where: { tripId: id } });
      await tx.routeTrip.update({
        where: { id },
        data: { status: 'Cancelled' },
      });
      await recordActivity(tx, actor, 'Van Sales', 'Cancelled Trip', trip.tripNumber);
      return { ok: true, message: `${trip.tripNumber} cancelled.` };
    });
  }

  // ── Rep actions on route ───────────────────────────────────────────────
  @RequirePermissions('vansales:write')
  @Post(':id/sales')
  async sell(
    @Param('id') id: string,
    @Body({ schema: vanSaleSchema }) body: z.infer<typeof vanSaleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      this.assertCrew(trip, actor);
      if (!VAN_SELLING_STATUSES.includes(trip.status as never)) {
        throw new BadRequestException(
          `Sales are only allowed while the lorry is loaded or on route (now ${trip.status}).`,
        );
      }
      return this.pos.checkoutInTx(tx, { ...body, reference: undefined }, actor, {
        tripId: trip.id,
        tripNumber: trip.tripNumber,
        vehicleLabel: trip.vehicle.registrationNumber,
      });
    });
  }

  @RequirePermissions('vansales:write')
  @Post(':id/returns')
  async customerReturn(
    @Param('id') id: string,
    @Body({ schema: vanReturnSchema }) body: z.infer<typeof vanReturnSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      this.assertCrew(trip, actor);
      // 'Returned' too: End Day records the day's returns once the lorry is back.
      if (![...VAN_SELLING_STATUSES, 'Returned'].includes(trip.status)) {
        throw new BadRequestException(
          `Returns can only be taken while the lorry's day is open (now ${trip.status}).`,
        );
      }
      const customer = body.customerId
        ? await tx.customer.findUnique({ where: { id: body.customerId } })
        : await this.walkInCustomer(tx);
      if (!customer) throw new NotFoundException('Customer not found');
      const isRefund = body.settlement === 'Cash Refund';
      const isReplacement = body.settlement === 'Free Replacement';
      const creditNeedsOutlet = 'Credit needs an outlet. Choose the outlet, or exchange / refund in cash.';
      if (!body.customerId && body.settlement === 'Credit Account') {
        throw new BadRequestException(creditNeedsOutlet);
      }
      if (isReplacement && !body.given.length) {
        throw new BadRequestException('Choose what the shop gets from the lorry.');
      }
      // Stock loaded from old counter bills was marked sold; it is still on the lorry.
      await this.restoreBillSoldStock(tx, id);
      // ── Exchange: what the shop gets leaves the lorry first, so it is never the stock coming back ──
      const givenByProduct = new Map<string, number>();
      if (isReplacement) {
        for (const g of body.given) givenByProduct.set(g.productId, (givenByProduct.get(g.productId) ?? 0) + g.bottles);
      }
      const givenNames: string[] = [];
      let givenCents = 0;
      let givenBottles = 0;
      for (const [productId, bottles] of givenByProduct) {
        const prod = await tx.product.findUnique({ where: { id: productId } });
        if (!prod) throw new NotFoundException('Product not found');
        await deductVanStockInTx(tx, id, productId, bottles);
        const listCents = resolveProductUnitPriceCents(prod, 'Bottle', undefined);
        const typedPrices = new Set<number>();
        for (const g of body.given) {
          if (g.productId !== productId) continue;
          const priceCents = g.pricePerBottle === undefined ? listCents : toCents(g.pricePerBottle);
          if (priceCents !== listCents) typedPrices.add(priceCents);
          givenCents += priceCents * g.bottles;
        }
        givenBottles += bottles;
        // A price other than the product's own is named, so it shows in the activity log.
        const at = typedPrices.size ? ` at LKR ${[...typedPrices].map((c) => fromCents(c).toLocaleString()).join(' / ')}` : '';
        givenNames.push(`${bottles} ea ${prod.name}${prod.variant ? ` ${prod.variant}` : ''}${at}`);
      }
      const givenLabel = givenNames.join(', ');

      // ── What came back goes onto the lorry ──
      const lines: {
        productId: string;
        name: string;
        batchId: string;
        cases: number;
        bottles: number;
        totalBottles: number;
        condition: string;
        valueCents: number;
      }[] = [];
      let returnedCents = 0;
      for (const item of body.items) {
        const prod = await tx.product.findUnique({ where: { id: item.productId } });
        if (!prod) throw new NotFoundException('Product not found');
        const totalBottles = toBottles(prod, 'Case', item.cases) + item.bottles;
        const bottleCents = resolveProductUnitPriceCents(prod, 'Bottle', undefined);
        let valueCents: number;
        if (isReplacement) {
          // Both sides of an exchange are valued per bottle, so equal swaps always cancel out.
          valueCents = (item.paidPerBottle === undefined ? bottleCents : toCents(item.paidPerBottle)) * totalBottles;
        } else {
          const contract = await tx.customerProductPrice.findFirst({
            where: { customerId: customer.id, productId: prod.id },
          });
          const caseCents = resolveProductUnitPriceCents(
            prod,
            'Case',
            contract ? toNumber(contract.casePrice) : undefined,
          );
          const grossCents = caseCents * item.cases + bottleCents * item.bottles;
          valueCents = grossCents - percentOfCents(grossCents, toNumber(customer.customDiscountPct));
        }
        returnedCents += valueCents;

        if (item.batchId) {
          const chosen = await tx.inventoryBatch.findUnique({ where: { id: item.batchId }, select: { productId: true } });
          if (!chosen || chosen.productId !== prod.id) {
            throw new BadRequestException(`That batch does not belong to ${prod.name}.`);
          }
        }
        const vanRow = await tx.vanStockItem.findFirst({
          where: { tripId: id, productId: prod.id },
          orderBy: { batch: { expiryDate: 'asc' } },
        });
        const batchId =
          item.batchId ??
          vanRow?.batchId ??
          (
            await tx.inventoryBatch.findFirst({
              where: { productId: prod.id },
              orderBy: { receivedDate: 'desc' },
            })
          )?.id;
        if (!batchId) {
          throw new BadRequestException(`No inventory batch exists for ${prod.name} to return into.`);
        }
        const good = item.condition === 'Good';
        const batch = await tx.inventoryBatch.findUniqueOrThrow({
          where: { id: batchId },
          select: { unitCostPerBottle: true },
        });
        await tx.vanStockItem.upsert({
          where: { tripId_batchId: { tripId: id, batchId } },
          update: good
            ? { returnGoodBottles: { increment: totalBottles } }
            : { returnDamagedBottles: { increment: totalBottles } },
          create: {
            tripId: id,
            productId: prod.id,
            batchId,
            unitCostPerBottle: batch.unitCostPerBottle,
            returnGoodBottles: good ? totalBottles : 0,
            returnDamagedBottles: good ? 0 : totalBottles,
          },
        });
        lines.push({
          productId: prod.id,
          name: prod.name,
          batchId,
          cases: item.cases,
          bottles: item.bottles,
          totalBottles,
          condition: item.condition,
          valueCents,
        });
      }

      // ── Exchange money: the shop pays the extra, or gets the rest back ──
      const priceDiffCents = isReplacement ? Math.max(0, givenCents - returnedCents) : 0;
      const shortfallCents =
        isReplacement && body.refundShortfall ? Math.max(0, returnedCents - givenCents) : 0;
      if (priceDiffCents > 0) {
        if (!body.customerId && body.priceDiffPaid === 'Credit') {
          throw new BadRequestException(creditNeedsOutlet);
        }
        const amount = fromCents(priceDiffCents);
        const today = todayIso();
        const yr = new Date().getFullYear();
        const settings = await tx.systemSetting.findUnique({ where: { id: 'default' } });
        const termDays =
          body.priceDiffPaid === 'Credit'
            ? resolveTermDays(customer.paymentTerms, settings, settings?.defaultCreditTermDays ?? 15)
            : 0;
        // Bill the difference so it shows on the outlet's account like any other credit.
        const orderNumber = await nextDocNumber(tx, `RCR-${yr}`, `RCR-${yr}`, 4);
        const order = await tx.salesOrder.create({
          data: {
            orderNumber,
            orderType: 'Route Credit',
            channel: 'Van',
            tripId: trip.id,
            routeId: customer.routeId,
            customerId: customer.id,
            orderDate: today,
            deliveryDate: today,
            paymentType: body.priceDiffPaid === 'Credit' ? 'Credit' : 'Cash',
            status: 'Delivered',
            salesRepId: actor.id,
            salesRepName: actor.name,
            totalAmount: amount,
            stockDeducted: true,
            notes: `Exchange price difference — ${givenLabel} (${trip.tripNumber})`,
          },
        });
        const invoiceNumber = await nextDocNumber(tx, `INV-${yr}`, `INV-${yr}`, 4);
        const invoice = await tx.salesInvoice.create({
          data: {
            invoiceNumber,
            orderId: order.id,
            customerId: customer.id,
            issueDate: today,
            dueDate: addDaysIso(today, termDays),
            subtotal: amount,
            totalAmount: amount,
            paidAmount: 0,
            status: 'Unpaid',
            customerNameSnapshot: customer.name,
            customerBillingAddressSnapshot: customer.billingAddress,
            customerPhoneSnapshot: customer.phone,
            salesRepName: actor.name,
            notes: `Exchange price difference — ${trip.tripNumber}`,
          },
        });
        await tx.salesOrder.update({ where: { id: order.id }, data: { invoiceId: invoice.id } });
        await tx.customer.update({
          where: { id: customer.id },
          data: { outstandingBalance: { increment: amount } },
        });
        if (body.priceDiffPaid === 'Cash') {
          await applyCustomerPaymentInTx(
            tx,
            {
              customerId: customer.id,
              method: 'Cash',
              amount,
              allocations: [{ invoiceId: invoice.id, amount }],
              reference: `Trip ${trip.tripNumber} exchange`,
              activityModule: 'Van Sales',
            },
            actor,
          );
        }
      }
      if (isReplacement) {
        await tx.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: lines[0].productId,
            batchId: lines[0].batchId,
            type: 'VAN_EXCHANGE',
            quantityBottles: 0,
            reference: trip.tripNumber,
            note: `${givenLabel} given to ${customer.name} in exchange for ${lines.map((l) => `${l.totalBottles} ea ${l.name} (${l.condition.toLowerCase()})`).join(', ')}`,
            performedBy: actor.name,
          },
        });
      }
      if (!isRefund && !isReplacement) {
        await this.creditCustomer(tx, customer, returnedCents);
      }

      const year = new Date().getFullYear();
      const returnNumbers: string[] = [];
      for (const [i, l] of lines.entries()) {
        const returnNumber = await nextDocNumber(tx, `RET-${year}`, `RET-${year}`, 3);
        returnNumbers.push(returnNumber);
        const wholeCases = l.cases > 0 && l.bottles === 0;
        // The exchange belongs to the whole return, so its totals are kept once, on the first record.
        const holdsExchange = isReplacement && i === 0;
        await tx.returnRecord.create({
          data: {
            returnNumber,
            kind: 'Customer Return',
            partyId: customer.id,
            referenceNumber: body.invoiceNumber || trip.tripNumber,
            date: todayIso(),
            productId: l.productId,
            batchId: l.batchId,
            // Mixed cases + bottles are stored as a bottle count.
            unit: wholeCases ? 'Case' : 'Bottle',
            quantity: wholeCases ? l.cases : l.totalBottles,
            condition: l.condition,
            reason: body.reason || null,
            restockable: l.condition === 'Good',
            resolution: 'Pending Review',
            creditAmount: isRefund || isReplacement ? 0 : fromCents(l.valueCents),
            refundAmount: isRefund ? fromCents(l.valueCents) : holdsExchange ? fromCents(shortfallCents) : 0,
            replacementBottles: holdsExchange ? givenBottles : 0,
            ...(holdsExchange
              ? { replacementItems: [...givenByProduct].map(([productId, bottles]) => ({ productId, bottles })) }
              : {}),
            priceDifference: holdsExchange ? fromCents(priceDiffCents) : 0,
            priceDiffPaid: holdsExchange && priceDiffCents > 0 ? body.priceDiffPaid : null,
            tripId: id,
            notes: `Collected on van ${trip.vehicle.registrationNumber} (${trip.tripNumber})`,
          },
        });
      }
      const numbers = returnNumbers.length > 1 ? `${returnNumbers[0]} to ${returnNumbers[returnNumbers.length - 1]}` : returnNumbers[0];
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Van Return',
        `${numbers} on ${trip.tripNumber}: ${lines.map((l) => `${l.totalBottles} ea ${l.name} (${l.condition})`).join(', ')} from ${customer.name} — ${isReplacement ? `exchanged for ${givenLabel}` : `LKR ${fromCents(returnedCents).toLocaleString()} ${body.settlement}`}`,
      );
      const money =
        priceDiffCents > 0
          ? `; LKR ${fromCents(priceDiffCents).toLocaleString()} ${body.priceDiffPaid === 'Cash' ? 'collected in cash' : "added to the shop's credit"}`
          : shortfallCents > 0
            ? `; LKR ${fromCents(shortfallCents).toLocaleString()} paid back in cash`
            : '';
      return {
        ok: true,
        message: isReplacement
          ? `${numbers}: exchanged for ${givenLabel}${money}.`
          : `${numbers} recorded (LKR ${fromCents(returnedCents).toLocaleString()} ${isRefund ? 'refunded in cash' : 'credited'}).`,
      };
    });
  }

  /**
   * Return by value: no products. Goods given in exchange simply leave the lorry, so the
   * End Day count bills them as sold and this amount takes the old value off again.
   */
  @RequirePermissions('vansales:write')
  @Post(':id/return-values')
  async returnValue(
    @Param('id') id: string,
    @Body({ schema: returnValueSchema }) body: z.infer<typeof returnValueSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (!canManageTrips(actor)) this.assertCrew(trip, actor);
      if (![...VAN_SELLING_STATUSES, 'Returned'].includes(trip.status)) {
        throw new BadRequestException(
          `Returns can only be taken while the lorry's day is open (now ${trip.status}).`,
        );
      }
      const isRefund = body.settlement === 'Cash Refund';
      if (!isRefund && !body.customerId) {
        throw new BadRequestException('Choose the shop to credit, or take the value off the cash.');
      }
      // Like an expense, a return belongs to the lorry's day. A shop is only set when it is known.
      const customer = body.customerId
        ? await tx.customer.findUnique({ where: { id: body.customerId } })
        : null;
      if (body.customerId && !customer) throw new NotFoundException('Customer not found');
      const cents = toCents(body.amount);
      if (cents <= 0) throw new BadRequestException('Enter the return value.');
      const amount = fromCents(cents);
      if (!isRefund && customer) await this.creditCustomer(tx, customer, cents);
      const year = new Date().getFullYear();
      const returnNumber = await nextDocNumber(tx, `RET-${year}`, `RET-${year}`, 3);
      await tx.returnRecord.create({
        data: {
          returnNumber,
          kind: 'Customer Return',
          partyId: customer?.id ?? '',
          referenceNumber: trip.tripNumber,
          date: todayIso(),
          productId: null,
          unit: 'Bottle',
          quantity: 0,
          condition: body.type === 'Other' ? 'Not Recorded' : body.type,
          // No product means no stock to review, so it is closed from the start.
          resolution: 'Written Off',
          reason: body.note || null,
          creditAmount: isRefund ? 0 : amount,
          refundAmount: isRefund ? amount : 0,
          tripId: id,
          notes: `Return value taken on van ${trip.vehicle.registrationNumber} (${trip.tripNumber})`,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Van Return',
        `${returnNumber} on ${trip.tripNumber}: LKR ${amount.toLocaleString()} ${isRefund ? 'off the cash' : `credited to ${customer?.name}`}${body.note ? ` — ${body.note}` : ''}`,
      );
      return { ok: true, message: `${returnNumber}: return of LKR ${amount.toLocaleString()} recorded.` };
    });
  }

  @RequirePermissions('vansales:write')
  @Post(':id/expenses')
  async addExpense(
    @Param('id') id: string,
    @Body({ schema: tripExpenseSchema }) body: z.infer<typeof tripExpenseSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      this.assertCrew(trip, actor);
      if (['Settled', 'Cancelled'].includes(trip.status)) {
        throw new BadRequestException(`Trip is ${trip.status}.`);
      }
      const amount = fromCents(toCents(body.amount));
      await tx.expenseRecord.create({
        data: {
          date: trip.tripDate,
          category: body.category,
          description: `${body.description} (${trip.tripNumber})`,
          amount,
          paidTo: body.paidTo,
          paymentMethod: body.paymentMethod,
          vehicleId: trip.vehicleId,
          tripId: id,
        },
      });
      if (body.category === 'Fuel' || body.category === 'Vehicle Maintenance') {
        await tx.vehicle.update({
          where: { id: trip.vehicleId },
          data:
            body.category === 'Fuel'
              ? { monthlyFuelCost: { increment: amount } }
              : { monthlyMaintenanceCost: { increment: amount } },
        });
      }
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Trip Expense',
        `${trip.tripNumber} ${body.category}: LKR ${amount.toLocaleString()}`,
      );
      return { ok: true, message: `${body.category} expense recorded.` };
    });
  }

  /** A wrong entry can be taken back only until End Day closes the lorry's figures. */
  private async openTripForCancel(tx: PrismaTx, id: string, actor: AuthenticatedUser) {
    const trip = await this.getTripOrThrow(tx, id);
    if (!canManageTrips(actor)) this.assertCrew(trip, actor);
    if (['Settled', 'Cancelled'].includes(trip.status)) {
      throw new BadRequestException(`This day is already ${trip.status}, so it cannot be changed.`);
    }
    return trip;
  }

  @RequirePermissions('vansales:write')
  @Delete(':id/return-values/:returnId')
  async cancelReturnValue(
    @Param('id') id: string,
    @Param('returnId') returnId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.openTripForCancel(tx, id, actor);
      const ret = await tx.returnRecord.findFirst({ where: { id: returnId, tripId: id } });
      if (!ret) throw new NotFoundException('Return not found on this lorry.');
      if (ret.productId) {
        throw new BadRequestException(`${ret.returnNumber} was recorded with products and moved stock, so it cannot be cancelled here.`);
      }
      const creditCents = toCents(ret.creditAmount);
      if (creditCents > 0) {
        // Undo the shop credit: use up its advance only when nothing is owed, the rest is owed again.
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: ret.partyId } });
        const owedCents = toCents(customer.outstandingBalance);
        const advanceCents = toCents(customer.creditBalance);
        const fromAdvance = owedCents === 0 ? Math.min(advanceCents, creditCents) : 0;
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            creditBalance: fromCents(advanceCents - fromAdvance),
            outstandingBalance: fromCents(owedCents + creditCents - fromAdvance),
          },
        });
      }
      await tx.returnRecord.delete({ where: { id: ret.id } });
      const amount = fromCents(creditCents + toCents(ret.refundAmount));
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Cancelled Return',
        `${ret.returnNumber} on ${trip.tripNumber}: LKR ${amount.toLocaleString()} cancelled${ret.reason ? ` — ${ret.reason}` : ''}`,
      );
      return { ok: true, message: `${ret.returnNumber} cancelled (LKR ${amount.toLocaleString()}).` };
    });
  }

  @RequirePermissions('vansales:write')
  @Delete(':id/expenses/:expenseId')
  async cancelExpense(
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.openTripForCancel(tx, id, actor);
      const expense = await tx.expenseRecord.findFirst({ where: { id: expenseId, tripId: id } });
      if (!expense) throw new NotFoundException('Expense not found on this lorry.');
      const cents = toCents(expense.amount);
      if (expense.vehicleId && (expense.category === 'Fuel' || expense.category === 'Vehicle Maintenance')) {
        const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: expense.vehicleId } });
        const less = (v: Parameters<typeof toCents>[0]) => fromCents(Math.max(0, toCents(v) - cents));
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data:
            expense.category === 'Fuel'
              ? { monthlyFuelCost: less(vehicle.monthlyFuelCost) }
              : { monthlyMaintenanceCost: less(vehicle.monthlyMaintenanceCost) },
        });
      }
      await tx.expenseRecord.delete({ where: { id: expense.id } });
      const amount = fromCents(cents).toLocaleString();
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Cancelled Expense',
        `${trip.tripNumber} ${expense.category}: LKR ${amount} cancelled — ${expense.description}`,
      );
      return { ok: true, message: `${expense.category} expense cancelled (LKR ${amount}).` };
    });
  }

  /**
   * Lorry loaded from counter bills (old flow): the bills only decided what to load.
   * Put their quantities back on the lorry so counts decide what was really sold, and
   * detach the bills from the trip so they are not counted as trip sales twice.
   */
  private async restoreBillSoldStock(tx: PrismaTx, id: string) {
    const billOrders = await tx.salesOrder.findMany({
      // Exchange price bills (Route Credit) are real income of this trip, so they stay on it.
      where: { tripId: id, routeId: { not: null }, orderType: { not: 'Route Credit' } },
      include: { items: true },
    });
    if (!billOrders.length) return;
    const billed = new Map<string, number>();
    for (const o of billOrders)
      for (const it of o.items)
        billed.set(it.productId, (billed.get(it.productId) ?? 0) + it.quantity * it.bottlesPerUnit);
    const stockRows = await tx.vanStockItem.findMany({
      where: { tripId: id },
      include: { batch: { select: { expiryDate: true } } },
      orderBy: { batch: { expiryDate: 'asc' } },
    });
    for (const [productId, bottles] of billed) {
      let left = bottles;
      for (const r of stockRows.filter((x) => x.productId === productId)) {
        if (left <= 0) break;
        const give = Math.min(left, r.soldBottles);
        if (give <= 0) continue;
        await tx.vanStockItem.update({
          where: { id: r.id },
          data: { soldBottles: { decrement: give } },
        });
        left -= give;
      }
    }
    await tx.salesOrder.updateMany({
      where: { id: { in: billOrders.map((o) => o.id) } },
      data: { tripId: null },
    });
  }

  // ── End-of-day settlement: count stock, restock, reconcile cash ────────
  @RequirePermissions('trips:settle')
  @Post(':id/settle')
  async settle(
    @Param('id') id: string,
    @Body({ schema: settleSchema }) body: z.infer<typeof settleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const trip = await this.getTripOrThrow(tx, id);
      if (!['Loaded', 'On Route', 'Returned'].includes(trip.status)) {
        throw new BadRequestException(`Trip is already ${trip.status}.`);
      }
      if (trip.status !== 'Returned') {
        if (
          body.endMileage !== undefined &&
          trip.startMileage !== null &&
          body.endMileage < trip.startMileage
        ) {
          throw new BadRequestException(
            'End mileage cannot be less than start mileage.',
          );
        }
        await tx.routeTrip.update({
          where: { id },
          data: { returnedAt: nowTimestamp(), endMileage: body.endMileage ?? null },
        });
        await tx.vehicle.update({
          where: { id: trip.vehicleId },
          data: {
            status: 'Operational',
            ...(body.endMileage !== undefined &&
            body.endMileage > trip.vehicle.mileageKm
              ? { mileageKm: body.endMileage }
              : {}),
          },
        });
        await tx.driver.update({
          where: { id: trip.driverId },
          data: { status: 'Available' },
        });
      }
      // ── Per-product count: unreturned stock = sold → one invoice for the day ──
      let daySale: {
        orderNumber: string;
        invoiceId: string;
        invoiceNumber: string;
        totalAmount: number;
      } | null = null;
      const discountCents = body.discounts.reduce((s, d) => s + toCents(d.amount), 0);
      const derivedCounts: z.infer<typeof settleSchema>['items'] = [];
      await this.restoreBillSoldStock(tx, id);
      const lorryBillTrip = false;
      if (body.products.length) {
        const before = await tx.vanStockItem.findMany({ where: { tripId: id } });
        const saleItems: { productId: string; unit: 'Case' | 'Bottle'; quantity: number }[] = [];
        for (const line of body.products) {
          const prod = await tx.product.findUnique({ where: { id: line.productId } });
          if (!prod) throw new NotFoundException('Product not found');
          const onLorry = before
            .filter((r) => r.productId === line.productId)
            .reduce((sum, r) => sum + Math.max(0, vanAvailableBottles(r)), 0);
          const back = line.returnedBottles + line.damagedBottles;
          if (back > onLorry) {
            throw new BadRequestException(
              `${prod.name}: ${back} bottles counted but only ${onLorry} were on the lorry.`,
            );
          }
          const sold = onLorry - back;
          // Lorry bills were invoiced at the counter: anything not back is a shortage, not a new sale.
          if (sold <= 0 || lorryBillTrip) continue;
          const bpc = Math.max(1, prod.bottlesPerCase);
          const cases = Math.floor(sold / bpc);
          const loose = sold % bpc;
          if (cases > 0) saleItems.push({ productId: prod.id, unit: 'Case', quantity: cases });
          if (loose > 0) saleItems.push({ productId: prod.id, unit: 'Bottle', quantity: loose });
        }
        if (saleItems.length) {
          const res = await this.pos.checkoutInTx(
            tx,
            {
              customerId: body.customerId || undefined,
              paymentMethod: 'Cash',
              ...(discountCents > 0
                ? { cartDiscountType: 'amount' as const, cartDiscountValue: fromCents(discountCents) }
                : {}),
              notes: `Route sales ${trip.tripDate} — ${trip.vehicle.registrationNumber} (${trip.tripNumber})`,
              items: saleItems,
            },
            actor,
            {
              tripId: trip.id,
              tripNumber: trip.tripNumber,
              vehicleLabel: trip.vehicle.registrationNumber,
            },
          );
          daySale = {
            orderNumber: res.orderNumber,
            invoiceId: res.invoiceId,
            invoiceNumber: res.invoiceNumber,
            totalAmount: res.totalAmount,
          };
        }
        if (!daySale && discountCents > 0) {
          throw new BadRequestException('No sale was counted for this trip, so there is nothing to discount.');
        }
        // Spread what came back over the lorry's batch rows (oldest expiry first).
        const after = await tx.vanStockItem.findMany({
          where: { tripId: id },
          orderBy: { batch: { expiryDate: 'asc' } },
        });
        for (const line of body.products) {
          let good = line.returnedBottles;
          let dmg = line.damagedBottles;
          for (const r of after.filter((x) => x.productId === line.productId)) {
            const avail = Math.max(0, vanAvailableBottles(r));
            const g = Math.min(good, avail);
            const d = Math.min(dmg, avail - g);
            good -= g;
            dmg -= d;
            derivedCounts.push({ vanStockItemId: r.id, countedGoodBottles: g, damagedOnVanBottles: d });
          }
        }
      }

      const rows = await tx.vanStockItem.findMany({
        where: { tripId: id },
        include: { product: { select: { name: true } } },
      });
      const counts = new Map(
        [...body.items, ...derivedCounts].map((i) => [i.vanStockItemId, i]),
      );
      for (const key of counts.keys()) {
        if (!rows.some((r) => r.id === key)) {
          throw new BadRequestException('Unknown van stock line in settlement.');
        }
      }

      let restocked = 0;
      let damaged = 0;
      let shortage = 0;
      let shortageCostCents = 0;
      for (const r of rows) {
        const expected = Math.max(0, vanAvailableBottles(r));
        const c = counts.get(r.id);
        const counted = c ? c.countedGoodBottles : expected;
        const damagedOnVan = c ? c.damagedOnVanBottles : 0;
        if (counted + damagedOnVan > expected) {
          throw new BadRequestException(
            `${r.product.name}: counted ${counted + damagedOnVan} ea but only ${expected} ea should be on the lorry.`,
          );
        }
        const short = expected - counted - damagedOnVan;
        const damagedTotal = damagedOnVan + r.returnDamagedBottles;

        const keepOnLorry = body.carryOver;
        if ((!keepOnLorry && counted > 0) || damagedTotal > 0) {
          await tx.inventoryBatch.update({
            where: { id: r.batchId },
            data: {
              onHandBottles: { increment: keepOnLorry ? 0 : counted },
              damagedBottles: { increment: damagedTotal },
            },
          });
        }
        if (keepOnLorry && counted > 0) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: r.productId,
              batchId: r.batchId,
              type: 'VAN_CARRYOVER',
              quantityBottles: 0,
              reference: trip.tripNumber,
              note: `${counted} ea kept on lorry ${trip.vehicle.registrationNumber} for next trip`,
              performedBy: actor.name,
            },
          });
        }
        if (!keepOnLorry && counted > 0) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: r.productId,
              batchId: r.batchId,
              type: 'VAN_RETURN',
              quantityBottles: counted,
              reference: trip.tripNumber,
              note: `Restocked from lorry ${trip.vehicle.registrationNumber}`,
              performedBy: actor.name,
            },
          });
        }
        if (damagedTotal > 0) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: r.productId,
              batchId: r.batchId,
              type: 'VAN_DAMAGE',
              quantityBottles: 0,
              reference: trip.tripNumber,
              note: `${damagedTotal} ea damaged/expired from lorry moved to damaged stock`,
              performedBy: actor.name,
            },
          });
        }
        if (short > 0) {
          await tx.stockMovement.create({
            data: {
              timestamp: nowTimestamp(),
              productId: r.productId,
              batchId: r.batchId,
              type: 'VAN_SHORTAGE',
              quantityBottles: 0,
              reference: trip.tripNumber,
              note: `${short} ea missing from lorry at settlement`,
              performedBy: actor.name,
            },
          });
        }
        await tx.vanStockItem.update({
          where: { id: r.id },
          data: {
            countedGoodBottles: counted,
            damagedOnVanBottles: damagedOnVan,
            shortageBottles: short,
            carriedOutBottles: keepOnLorry ? counted : 0,
          },
        });
        restocked += counted;
        damaged += damagedTotal;
        shortage += short;
        shortageCostCents += short * toCents(r.unitCostPerBottle);
      }

      await tx.returnRecord.updateMany({
        where: { tripId: id, resolution: 'Pending Review', restockable: true },
        data: { resolution: 'Restocked' },
      });
      await tx.returnRecord.updateMany({
        where: { tripId: id, resolution: 'Pending Review', restockable: false },
        data: { resolution: 'Written Off' },
      });

      let chequesCollected = 0;
      let cashCollected = 0;

      // ── Outlet credit / cheque sales: move that part of the day's sale onto each outlet ──
      const outletCents = body.outletSales.reduce((s, l) => s + toCents(l.amount), 0);
      let creditGivenCents = 0;
      let saleChequesCents = 0;
      const outletLines: {
        customerName: string;
        method: string;
        amount: number;
        invoiceNumber: string;
        chequeNumber?: string;
      }[] = [];
      if (outletCents > 0) {
        if (!daySale) {
          throw new BadRequestException(
            'No sale was counted for this trip, so there is nothing to give on credit or take by cheque.',
          );
        }
        const daySaleCents = toCents(daySale.totalAmount);
        if (outletCents > daySaleCents) {
          throw new BadRequestException(
            `Credit and cheque sales (LKR ${fromCents(outletCents).toLocaleString()}) exceed today's sale (LKR ${daySale.totalAmount.toLocaleString()}).`,
          );
        }
        // The day's cash payment shrinks by the part outlets did not pay in cash.
        const cashPay = await tx.customerPayment.findFirst({
          where: { reference: daySale.orderNumber, method: 'Cash' },
          include: { allocations: true },
        });
        if (!cashPay) throw new BadRequestException('Day sale payment not found.');
        const remainingCash = toCents(cashPay.amount) - outletCents;
        if (remainingCash > 0) {
          await tx.paymentAllocation.updateMany({
            where: { paymentId: cashPay.id, invoiceId: daySale.invoiceId },
            data: { amount: fromCents(remainingCash) },
          });
          await tx.customerPayment.update({
            where: { id: cashPay.id },
            data: { amount: fromCents(remainingCash) },
          });
        } else {
          await tx.paymentAllocation.deleteMany({ where: { paymentId: cashPay.id } });
          await tx.customerPayment.delete({ where: { id: cashPay.id } });
        }
        const year = new Date().getFullYear();
        const settings = await tx.systemSetting.findUnique({ where: { id: 'default' } });
        await tx.customerPayment.create({
          data: {
            receiptNumber: await nextDocNumber(tx, `PAY-${year}`, `PAY-${year}`, 3),
            customerId: cashPay.customerId,
            date: todayIso(),
            method: 'Route Credit',
            amount: fromCents(outletCents),
            status: 'Posted',
            collectedBy: actor.name,
            reference: `Trip ${trip.tripNumber} outlet credit`,
            allocations: {
              create: [{ invoiceId: daySale.invoiceId, amount: fromCents(outletCents) }],
            },
          },
        });

        for (const l of body.outletSales) {
          const customer = await tx.customer.findUnique({ where: { id: l.customerId } });
          if (!customer) throw new NotFoundException('Outlet not found');
          if (l.method === 'Cheque') {
            if (!l.chequeNumber || !l.bankName || !l.chequeDate) {
              throw new BadRequestException(
                `Cheque from ${customer.name}: enter cheque number, bank and cheque date.`,
              );
            }
            const dup = await tx.cheque.findFirst({
              where: { chequeNumber: l.chequeNumber, bankName: l.bankName, status: { not: 'Returned' } },
            });
            if (dup) {
              throw new ConflictException(`Cheque ${l.chequeNumber} (${l.bankName}) is already recorded.`);
            }
          }
          const amount = fromCents(toCents(l.amount));
          const today = todayIso();
          const termDays =
            l.method === 'Credit'
              ? resolveTermDays(customer.paymentTerms, settings, settings?.defaultCreditTermDays ?? 15)
              : 0;
          const orderNumber = await nextDocNumber(tx, `RCR-${year}`, `RCR-${year}`, 4);
          const order = await tx.salesOrder.create({
            data: {
              orderNumber,
              orderType: 'Route Credit',
              channel: 'Van',
              tripId: trip.id,
              routeId: customer.routeId,
              customerId: customer.id,
              orderDate: today,
              deliveryDate: today,
              paymentType: l.method === 'Credit' ? 'Credit' : 'Cheque',
              status: 'Delivered',
              salesRepId: actor.id,
              salesRepName: actor.name,
              totalAmount: amount,
              stockDeducted: true,
              notes: `Part of route sale ${daySale.invoiceNumber} (${trip.tripNumber}) taken by ${customer.name}`,
            },
          });
          const invoiceNumber = await nextDocNumber(tx, `INV-${year}`, `INV-${year}`, 4);
          const invoice = await tx.salesInvoice.create({
            data: {
              invoiceNumber,
              orderId: order.id,
              customerId: customer.id,
              issueDate: today,
              dueDate: addDaysIso(today, termDays),
              subtotal: amount,
              totalAmount: amount,
              paidAmount: 0,
              status: 'Unpaid',
              customerNameSnapshot: customer.name,
              customerBillingAddressSnapshot: customer.billingAddress,
              customerPhoneSnapshot: customer.phone,
              salesRepName: actor.name,
              notes: `Route ${l.method === 'Credit' ? 'credit' : 'cheque'} sale — ${trip.tripNumber}, from ${daySale.invoiceNumber}`,
            },
          });
          await tx.salesOrder.update({ where: { id: order.id }, data: { invoiceId: invoice.id } });
          await tx.customer.update({
            where: { id: customer.id },
            data: { outstandingBalance: { increment: amount } },
          });
          if (l.method === 'Cheque') {
            const res = await applyCustomerPaymentInTx(
              tx,
              {
                customerId: customer.id,
                method: 'Cheque',
                amount,
                allocations: [{ invoiceId: invoice.id, amount }],
                reference: `CHQ ${l.chequeNumber} · ${l.bankName}`,
                activityModule: 'Van Sales',
              },
              actor,
            );
            await tx.cheque.create({
              data: {
                chequeNumber: l.chequeNumber!,
                bankName: l.bankName!,
                branch: l.branch ?? '',
                chequeDate: l.chequeDate!,
                receivedDate: today,
                amount,
                customerId: customer.id,
                paymentId: res.payment.id,
                routeId: customer.routeId,
                tripId: id,
                collectedBy: actor.name,
              },
            });
            saleChequesCents += toCents(amount);
          } else {
            creditGivenCents += toCents(amount);
          }
          outletLines.push({
            customerName: customer.name,
            method: l.method,
            amount,
            invoiceNumber,
            chequeNumber: l.chequeNumber,
          });
        }
      }

      const collectionLines: { customerName: string; method: string; amount: number; chequeNumber?: string }[] = [];
      for (const c of body.collections) {
        const customer = await tx.customer.findUnique({ where: { id: c.customerId } });
        if (!customer) throw new NotFoundException('Collection customer not found');
        if (c.method === 'Cheque') {
          if (!c.chequeNumber || !c.bankName || !c.chequeDate) {
            throw new BadRequestException(
              `Cheque from ${customer.name}: enter cheque number, bank and cheque date.`,
            );
          }
          const dup = await tx.cheque.findFirst({
            where: { chequeNumber: c.chequeNumber, bankName: c.bankName, status: { not: 'Returned' } },
          });
          if (dup) {
            throw new ConflictException(`Cheque ${c.chequeNumber} (${c.bankName}) is already recorded.`);
          }
        }
        const res = await applyCustomerPaymentInTx(
          tx,
          {
            customerId: customer.id,
            method: c.method,
            amount: c.amount,
            allocations: [],
            autoAllocate: true,
            reference:
              c.method === 'Cash'
                ? `Trip ${trip.tripNumber} collection`
                : `CHQ ${c.chequeNumber} · ${c.bankName}`,
            activityModule: 'Van Sales',
          },
          actor,
        );
        if (c.method === 'Cheque') {
          await tx.cheque.create({
            data: {
              chequeNumber: c.chequeNumber!,
              bankName: c.bankName!,
              branch: c.branch ?? '',
              chequeDate: c.chequeDate!,
              receivedDate: todayIso(),
              amount: fromCents(toCents(c.amount)),
              customerId: customer.id,
              paymentId: res.payment.id,
              routeId: customer.routeId,
              tripId: id,
              collectedBy: actor.name,
            },
          });
          chequesCollected += toCents(c.amount);
        } else {
          cashCollected += toCents(c.amount);
        }
        collectionLines.push({
          customerName: customer.name,
          method: c.method,
          amount: fromCents(toCents(c.amount)),
          chequeNumber: c.chequeNumber,
        });
      }

      const expectedCashCents = await computeTripExpectedCashCents(tx, id);
      let countedCents: number | undefined;
      if (body.denominations) {
        countedCents = 0;
        for (const [note, qty] of Object.entries(body.denominations)) {
          // "coins" is an amount; every other key is a note value × count
          countedCents += note === 'coins' ? toCents(qty) : toCents(Number(note) || 0) * Math.round(qty);
        }
      }
      const handedInCents =
        countedCents ??
        (body.cashHandedIn === undefined ? expectedCashCents : toCents(body.cashHandedIn));
      const varianceCents = handedInCents - expectedCashCents;

      // ── Variance control: reason above tolerance; shortages need a supervisor ──
      const toleranceCents = toCents(CASH_VARIANCE_TOLERANCE);
      if (Math.abs(varianceCents) > toleranceCents) {
        const label = `${varianceCents < 0 ? 'short' : 'over'} by LKR ${fromCents(Math.abs(varianceCents)).toLocaleString()}`;
        if (!body.varianceReason) {
          throw new BadRequestException(`Cash is ${label}. Select a reason for the difference.`);
        }
        if (varianceCents < 0) {
          const canApprove =
            actor.role === 'Admin' ||
            actor.permissions.includes('*') ||
            actor.permissions.includes('trips:approve_variance');
          if (!canApprove) {
            throw new ForbiddenException(
              `Cash is ${label}. A supervisor with "Approve Cash Shortages" must end this day.`,
            );
          }
          if (!body.shortageChargedTo) {
            throw new BadRequestException('Choose who bears the shortage: driver or company.');
          }
        }
      }

      const tripMoney = await tx.routeTrip.findUniqueOrThrow({
        where: { id },
        select: {
          openingCash: true,
          expenses: { select: { amount: true, paymentMethod: true, category: true, description: true, paidTo: true } },
          returns: {
            select: {
              returnNumber: true,
              partyId: true,
              unit: true,
              quantity: true,
              condition: true,
              creditAmount: true,
              refundAmount: true,
              replacementBottles: true,
              priceDifference: true,
              priceDiffPaid: true,
              product: { select: { name: true } },
            },
          },
        },
      });
      const cashExpensesCents = tripMoney.expenses
        .filter((e) => e.paymentMethod === 'Cash')
        .reduce((s, e) => s + toCents(e.amount), 0);
      const refundsCents = tripMoney.returns.reduce((s, r) => s + toCents(r.refundAmount), 0);
      const exchangeCashCents = tripMoney.returns
        .filter((r) => r.priceDiffPaid === 'Cash')
        .reduce((s, r) => s + toCents(r.priceDifference), 0);
      const daySheet = {
        saleGross: fromCents((daySale ? toCents(daySale.totalAmount) : 0) + discountCents),
        discountTotal: fromCents(discountCents),
        saleNet: daySale?.totalAmount ?? 0,
        saleInvoiceNumber: daySale?.invoiceNumber ?? null,
        openingCash: toNumber(tripMoney.openingCash),
        creditGiven: fromCents(creditGivenCents),
        saleCheques: fromCents(saleChequesCents),
        collectedCash: fromCents(cashCollected),
        collectedCheques: fromCents(chequesCollected),
        cashExpenses: fromCents(cashExpensesCents),
        cashRefunds: fromCents(refundsCents),
        exchangeCash: fromCents(exchangeCashCents),
        expectedCash: fromCents(expectedCashCents),
        countedCash: fromCents(handedInCents),
        variance: fromCents(varianceCents),
        varianceReason: body.varianceReason ?? null,
        varianceNote: body.varianceNote ?? null,
        shortageChargedTo: varianceCents < 0 ? (body.shortageChargedTo ?? null) : null,
        approvedBy: Math.abs(varianceCents) > toleranceCents ? actor.name : null,
        cashCounted: countedCents !== undefined || body.cashHandedIn !== undefined,
        denominations: body.denominations ?? null,
        discounts: body.discounts.map((d) => ({ ...d, amount: fromCents(toCents(d.amount)) })),
        outletSales: outletLines,
        collections: collectionLines,
        expenses: tripMoney.expenses.map((e) => ({
          category: e.category,
          description: e.description,
          paidTo: e.paidTo,
          method: e.paymentMethod,
          amount: toNumber(e.amount),
        })),
        returns: await Promise.all(
          tripMoney.returns.map(async (r) => ({
            returnNumber: r.returnNumber,
            customerName:
              (await tx.customer.findUnique({ where: { id: r.partyId }, select: { name: true } }))?.name ?? 'Lorry',
            productName: r.product?.name ?? (r.condition === 'Not Recorded' ? 'Other return' : `${r.condition} return`),
            quantity: r.quantity,
            unit: r.unit,
            condition: r.condition,
            refund: toNumber(r.refundAmount),
            credit: toNumber(r.creditAmount),
            replacedBottles: r.replacementBottles,
            priceDifference: toNumber(r.priceDifference),
            priceDiffPaid: r.priceDiffPaid,
          })),
        ),
      };

      await tx.routeTrip.update({
        where: { id },
        data: {
          status: 'Settled',
          settledAt: nowTimestamp(),
          settledBy: actor.name,
          cashHandedIn: fromCents(handedInCents),
          cashVariance: fromCents(varianceCents),
          daySheet,
          notes: body.notes
            ? [trip.notes, `Settlement: ${body.notes}`].filter(Boolean).join('\n')
            : trip.notes,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Van Sales',
        'Settled Trip',
        `${trip.tripNumber}: ${body.carryOver ? 'carried over' : 'restocked'} ${restocked} ea, damaged ${damaged} ea, shortage ${shortage} ea (LKR ${fromCents(shortageCostCents).toLocaleString()}), cash variance LKR ${fromCents(varianceCents).toLocaleString()}`,
      );
      return {
        ok: true,
        sale: daySale,
        daySheet,
        collections: { cash: fromCents(cashCollected), cheques: fromCents(chequesCollected) },
        message: `${trip.vehicle.registrationNumber} day closed.${daySale ? ` Sales ${daySale.invoiceNumber}: LKR ${daySale.totalAmount.toLocaleString()}.` : ''} ${body.carryOver ? 'Kept on lorry' : 'Restocked'} ${restocked} ea${shortage ? `, shortage ${shortage} ea` : ''}${varianceCents ? `, cash variance LKR ${fromCents(varianceCents).toLocaleString()}` : ''}.`,
      };
    });
  }
}

@Module({
  imports: [PosModule],
  controllers: [RouteTripsController],
})
export class RouteTripsModule {}
