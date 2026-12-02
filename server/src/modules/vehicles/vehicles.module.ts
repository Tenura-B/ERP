import {
  Body,
  ConflictException,
  Controller,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import { recordActivity, toNumber } from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const vehicleSchema = z.object({
  registrationNumber: z.string().trim().min(1),
  model: z.string().trim().min(1),
  type: z.enum(['Box Truck', 'Refrigerated Van', 'Distribution Lorry']),
  capacityCases: z.coerce.number().int().min(1),
  driverId: z.string().optional().nullable(),
  status: z
    .enum(['Operational', 'On Route', 'In Maintenance'])
    .default('Operational'),
  lastServiceDate: z.string().min(1),
  nextServiceDate: z.string().min(1),
  mileageKm: z.coerce.number().int().min(0).default(0),
  monthlyFuelCost: z.coerce.number().min(0).default(0),
  monthlyMaintenanceCost: z.coerce.number().min(0).default(0),
});

const driverSchema = z.object({
  name: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  licenseNumber: z.string().trim().min(1),
  status: z.enum(['Available', 'On Route', 'Off Duty']).default('Available'),
});

function serializeVehicle(v: {
  id: string;
  registrationNumber: string;
  model: string;
  type: string;
  capacityCases: number;
  driverId: string | null;
  status: string;
  lastServiceDate: string;
  nextServiceDate: string;
  mileageKm: number;
  monthlyFuelCost: unknown;
  monthlyMaintenanceCost: unknown;
}) {
  return {
    ...v,
    monthlyFuelCost: toNumber(v.monthlyFuelCost),
    monthlyMaintenanceCost: toNumber(v.monthlyMaintenanceCost),
  };
}

@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('vehicles:write')
  @Post()
  async createVehicle(
    @Body({ schema: vehicleSchema }) body: z.infer<typeof vehicleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const dup = await this.prisma.vehicle.findUnique({
      where: { registrationNumber: body.registrationNumber },
    });
    if (dup) {
      throw new ConflictException(
        `Vehicle registration ${body.registrationNumber} already exists.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.create({
        data: {
          ...body,
          driverId: body.driverId || null,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Vehicles',
        'Registered Vehicle',
        `${body.registrationNumber} — ${body.model}`,
      );
      return serializeVehicle(vehicle);
    });
  }

  @RequirePermissions('vehicles:write')
  @Put(':id')
  async updateVehicle(
    @Param('id') id: string,
    @Body({ schema: vehicleSchema }) body: z.infer<typeof vehicleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Vehicle not found');

    if (body.registrationNumber !== existing.registrationNumber) {
      const dup = await this.prisma.vehicle.findUnique({
        where: { registrationNumber: body.registrationNumber },
      });
      if (dup) {
        throw new ConflictException(
          `Vehicle registration ${body.registrationNumber} already exists.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.update({
        where: { id },
        data: {
          ...body,
          driverId: body.driverId || null,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Vehicles',
        'Updated Vehicle',
        `${vehicle.registrationNumber} (${vehicle.status})`,
      );
      return {
        ok: true,
        message: `${vehicle.registrationNumber} updated.`,
        vehicle: serializeVehicle(vehicle),
      };
    });
  }

  @RequirePermissions('vehicles:write')
  @Post('drivers')
  async createDriver(
    @Body({ schema: driverSchema }) body: z.infer<typeof driverSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const dup = await this.prisma.driver.findUnique({
      where: { licenseNumber: body.licenseNumber },
    });
    if (dup) {
      throw new ConflictException(
        `Driver license ${body.licenseNumber} already exists.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const driver = await tx.driver.create({
        data: body,
      });
      await recordActivity(
        tx,
        actor,
        'Vehicles',
        'Registered Driver',
        `${body.name} (${body.licenseNumber})`,
      );
      return driver;
    });
  }

  @RequirePermissions('vehicles:write')
  @Put('drivers/:id')
  async updateDriver(
    @Param('id') id: string,
    @Body({ schema: driverSchema }) body: z.infer<typeof driverSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.driver.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Driver not found');

    if (body.licenseNumber !== existing.licenseNumber) {
      const dup = await this.prisma.driver.findUnique({
        where: { licenseNumber: body.licenseNumber },
      });
      if (dup) {
        throw new ConflictException(
          `Driver license ${body.licenseNumber} already exists.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const driver = await tx.driver.update({
        where: { id },
        data: body,
      });
      await recordActivity(
        tx,
        actor,
        'Vehicles',
        'Updated Driver',
        `${driver.name} (${driver.status})`,
      );
      return {
        ok: true,
        message: `${driver.name} updated.`,
        driver,
      };
    });
  }
}

@Module({
  controllers: [VehiclesController],
})
export class VehiclesModule {}
