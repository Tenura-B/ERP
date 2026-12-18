import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import { recordActivity, type PrismaTx } from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const DAYS = [
  '',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const routeSchema = z.object({
  name: z.string().trim().min(2, 'Enter a route name').max(60),
  fromPlace: z.string().trim().max(80).default(''),
  toPlace: z.string().trim().max(80).default(''),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#163b6b'),
  dayOfWeek: z.enum(DAYS).default(''),
  vehicleId: z.string().optional().nullable(),
  repName: z.string().trim().max(80).default(''),
  notes: z.string().trim().max(500).optional().nullable(),
  active: z.boolean().default(true),
});

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

/**
 * A lorry can run several routes (e.g. X on Monday, Y on Tuesday) but not two on the same day.
 * "Any day" ('') overlaps every day.
 */
async function assertLorryFree(tx: PrismaTx, vehicleId: string, day: string, excludeId?: string) {
  const used = await tx.routePlan.findFirst({
    where: {
      vehicleId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(day ? { dayOfWeek: { in: [day, ''] } } : {}),
    },
  });
  if (used) {
    throw new ConflictException(
      day && used.dayOfWeek
        ? `This lorry already runs route ${used.name} on ${day}.`
        : `This lorry already runs route ${used.name} (${used.dayOfWeek || 'any day'}). Pick a specific day for each route to share a lorry.`,
    );
  }
}

/** PATCH body: no defaults, so omitted fields are left untouched (zod 4 applies defaults inside .partial()). */
const routeUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Enter a route name').max(60),
  fromPlace: z.string().trim().max(80),
  toPlace: z.string().trim().max(80),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  dayOfWeek: z.enum(DAYS),
  vehicleId: z.string().nullable(),
  repName: z.string().trim().max(80),
  notes: z.string().trim().max(500).nullable(),
  active: z.boolean(),
}).partial();

const outletsSchema = z.object({
  /** Customer ids in visiting order. Anything not listed is removed from the route. */
  customerIds: z.array(z.string().min(1)),
});

const locationSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90).nullable(),
  longitude: z.coerce.number().min(-180).max(180).nullable(),
});

@Controller('route-plans')
export class RoutePlansController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('trips:write')
  @Post()
  async create(
    @Body({ schema: routeSchema }) body: z.infer<typeof routeSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const clash = await tx.routePlan.findUnique({ where: { name: body.name } });
      if (clash) throw new ConflictException('A route with this name already exists.');
      if (body.vehicleId) await assertLorryFree(tx, body.vehicleId, body.dayOfWeek ?? '');
      const route = await tx.routePlan.create({
        data: { ...body, vehicleId: body.vehicleId || null, notes: body.notes || null },
      });
      await recordActivity(tx, actor, 'Routes', 'Created Route', route.name);
      return { ok: true, message: `Route ${route.name} created.`, id: route.id };
    });
  }

  @RequirePermissions('trips:write')
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: routeUpdateSchema }) body: z.infer<typeof routeUpdateSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.routePlan.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Route not found');
      if (body.name && body.name !== existing.name) {
        const clash = await tx.routePlan.findUnique({ where: { name: body.name } });
        if (clash) throw new ConflictException('A route with this name already exists.');
      }
      const vehicleId = body.vehicleId !== undefined ? body.vehicleId : existing.vehicleId;
      if (vehicleId) await assertLorryFree(tx, vehicleId, body.dayOfWeek ?? existing.dayOfWeek, id);
      const route = await tx.routePlan.update({
        where: { id },
        data: {
          ...body,
          ...(body.vehicleId !== undefined ? { vehicleId: body.vehicleId || null } : {}),
          ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
        },
      });
      await recordActivity(tx, actor, 'Routes', 'Updated Route', route.name);
      return { ok: true, message: `Route ${route.name} updated.` };
    });
  }

  @RequirePermissions('trips:write')
  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.routePlan.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Route not found');
      await tx.customer.updateMany({
        where: { routeId: id },
        data: { routeId: null, stopOrder: 0 },
      });
      await tx.routePlan.delete({ where: { id } });
      await recordActivity(tx, actor, 'Routes', 'Deleted Route', existing.name);
      return { ok: true, message: `Route ${existing.name} deleted. Its outlets are now unassigned.` };
    });
  }

  /** Replace the outlets on a route and set their visiting order. */
  @RequirePermissions('trips:write')
  @Put(':id/outlets')
  async setOutlets(
    @Param('id') id: string,
    @Body({ schema: outletsSchema }) body: z.infer<typeof outletsSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const route = await tx.routePlan.findUnique({ where: { id } });
      if (!route) throw new NotFoundException('Route not found');
      const ids = Array.from(new Set(body.customerIds));
      const found = await tx.customer.count({ where: { id: { in: ids } } });
      if (found !== ids.length) {
        throw new BadRequestException('One or more outlets were not found.');
      }
      await tx.customer.updateMany({
        where: { routeId: id, id: { notIn: ids } },
        data: { routeId: null, stopOrder: 0 },
      });
      for (let i = 0; i < ids.length; i++) {
        await tx.customer.update({
          where: { id: ids[i] },
          data: { routeId: id, stopOrder: i + 1 },
        });
      }
      await recordActivity(
        tx,
        actor,
        'Routes',
        'Updated Route Outlets',
        `${route.name}: ${ids.length} outlets`,
      );
      return { ok: true, message: `${route.name} now has ${ids.length} outlets.` };
    });
  }

  @RequirePermissions('trips:write')
  @Patch('outlets/:customerId/location')
  async setLocation(
    @Param('customerId') customerId: string,
    @Body({ schema: locationSchema }) body: z.infer<typeof locationSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customer.findUnique({ where: { id: customerId } });
      if (!c) throw new NotFoundException('Outlet not found');
      await tx.customer.update({
        where: { id: customerId },
        data: { latitude: body.latitude, longitude: body.longitude },
      });
      await recordActivity(tx, actor, 'Routes', 'Set Outlet Location', c.name);
      return { ok: true, message: `Location saved for ${c.name}.` };
    });
  }
}

@Module({ controllers: [RoutePlansController] })
export class RoutePlansModule {}
