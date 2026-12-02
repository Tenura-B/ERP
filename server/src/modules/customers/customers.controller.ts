import {
  Body,
  ConflictException,
  Controller,
  NotFoundException,
  Param,
  Post,
  Put,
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

const customerSchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  contactPerson: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  email: z.string().trim().default(''),
  billingAddress: z.string().trim().min(1),
  deliveryAddress: z.string().trim().min(1),
  paymentTerms: z.enum(['Cash', 'Net 7', 'Net 15', 'Net 30']),
  creditLimit: z.coerce.number().min(0),
  customDiscountPct: z.coerce.number().min(0).max(50).default(0),
  active: z.boolean().default(true),
});

function serializeCustomer(c: {
  id: string;
  code: string;
  name: string;
  category: string;
  contactPerson: string;
  phone: string;
  email: string;
  billingAddress: string;
  deliveryAddress: string;
  paymentTerms: string;
  creditLimit: unknown;
  outstandingBalance: unknown;
  creditBalance: unknown;
  customDiscountPct: unknown;
  active: boolean;
}) {
  return {
    ...c,
    creditLimit: toNumber(c.creditLimit),
    outstandingBalance: toNumber(c.outstandingBalance),
    creditBalance: toNumber(c.creditBalance),
    customDiscountPct: toNumber(c.customDiscountPct),
  };
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('customers:write')
  @Post()
  async create(
    @Body({ schema: customerSchema }) body: z.infer<typeof customerSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const dup = await this.prisma.customer.findUnique({
      where: { code: body.code },
    });
    if (dup) {
      throw new ConflictException(
        `Customer code ${body.code} already exists.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          ...body,
          creditLimit: roundMoney(body.creditLimit),
          customDiscountPct: roundMoney(body.customDiscountPct),
          outstandingBalance: 0,
          creditBalance: 0,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Customers',
        'Registered Customer',
        `${body.code} — ${body.name}`,
      );
      return serializeCustomer(customer);
    });
  }

  @RequirePermissions('customers:write')
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: customerSchema }) body: z.infer<typeof customerSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.customer.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Customer not found');

    if (body.code !== existing.code) {
      const dup = await this.prisma.customer.findUnique({
        where: { code: body.code },
      });
      if (dup) {
        throw new ConflictException(
          `Customer code ${body.code} already exists.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.update({
        where: { id },
        data: {
          ...body,
          creditLimit: roundMoney(body.creditLimit),
          customDiscountPct: roundMoney(body.customDiscountPct),
        },
      });
      await recordActivity(
        tx,
        actor,
        'Customers',
        'Updated Customer',
        `${body.code} — ${body.name}`,
      );
      return {
        ok: true,
        message: `${customer.name} details updated.`,
        customer: serializeCustomer(customer),
      };
    });
  }
}
