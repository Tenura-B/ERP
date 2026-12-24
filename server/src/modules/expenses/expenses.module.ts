import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import {
  recordActivity,
  roundMoney,
  toNumber,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const expenseSchema = z.object({
  date: z.string().min(1),
  category: z.enum([
    'Fuel',
    'Vehicle Maintenance',
    'Driver & Rep Allowance',
    'Tolls & Parking',
    'Employee Salaries',
    'Warehouse',
    'Rent & Utilities',
    'General Operating',
  ]),
  description: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
  paidTo: z.string().trim().min(1),
  vehicleId: z.string().optional(),
  paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Card']),
});

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('expenses:write')
  @Post()
  async create(
    @Body({ schema: expenseSchema }) body: z.infer<typeof expenseSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const amount = roundMoney(body.amount);

    return this.prisma.$transaction(async (tx) => {
      if (body.vehicleId) {
        const vehicle = await tx.vehicle.findUnique({
          where: { id: body.vehicleId },
        });
        if (!vehicle) throw new NotFoundException('Selected vehicle not found');
      }

      const expense = await tx.expenseRecord.create({
        data: {
          ...body,
          amount,
          vehicleId: body.vehicleId || null,
        },
      });

      if (body.vehicleId) {
        if (body.category === 'Fuel') {
          await tx.vehicle.update({
            where: { id: body.vehicleId },
            data: { monthlyFuelCost: { increment: amount } },
          });
        } else if (body.category === 'Vehicle Maintenance') {
          await tx.vehicle.update({
            where: { id: body.vehicleId },
            data: { monthlyMaintenanceCost: { increment: amount } },
          });
        }
      }

      await recordActivity(
        tx,
        actor,
        'Expenses',
        'Recorded Expense',
        `${body.category}: LKR ${amount.toLocaleString()} (${body.description})`,
      );

      return { ...expense, amount: toNumber(expense.amount) };
    });
  }

  @RequirePermissions('expenses:write')
  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.expenseRecord.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Expense record not found');
      if (existing.tripId) {
        // Lock the lorry's day, so an End Day running now cannot close it with this expense half gone.
        const [trip] = await tx.$queryRaw<{ tripNumber: string; status: string }[]>`
          SELECT tripNumber, status FROM \`RouteTrip\` WHERE id = ${existing.tripId} FOR UPDATE
        `;
        if (trip?.status === 'Settled') {
          throw new BadRequestException(
            `This expense belongs to ${trip.tripNumber}, and that day is closed. It cannot be deleted.`,
          );
        }
      }

      const amt = toNumber(existing.amount);
      if (existing.vehicleId) {
        const vehicle = await tx.vehicle.findUnique({
          where: { id: existing.vehicleId },
        });
        if (vehicle) {
          if (existing.category === 'Fuel') {
            await tx.vehicle.update({
              where: { id: vehicle.id },
              data: {
                monthlyFuelCost: roundMoney(
                  Math.max(0, toNumber(vehicle.monthlyFuelCost) - amt),
                ),
              },
            });
          } else if (existing.category === 'Vehicle Maintenance') {
            await tx.vehicle.update({
              where: { id: vehicle.id },
              data: {
                monthlyMaintenanceCost: roundMoney(
                  Math.max(0, toNumber(vehicle.monthlyMaintenanceCost) - amt),
                ),
              },
            });
          }
        }
      }

      await tx.expenseRecord.delete({ where: { id } });
      await recordActivity(
        tx,
        actor,
        'Expenses',
        'Deleted Expense',
        `Removed ${existing.category} LKR ${amt.toLocaleString()} (${existing.description})`,
      );

      return { ok: true, message: 'Expense deleted.' };
    });
  }
}

@Module({
  controllers: [ExpensesController],
})
export class ExpensesModule {}
