import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import {
  applyCustomerPaymentInTx,
  fromCents,
  recordActivity,
  toCents,
  todayIso,
  toNumber,
  type PrismaTx,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { OrdersModule } from '../orders/orders.module.js';
import { OrdersService } from '../orders/orders.service.js';
import { reverseCustomerPaymentInTx } from '../payments/payments.module.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');

const recordSchema = z.object({
  customerId: z.string().min(1, 'Select the outlet'),
  chequeNumber: z.string().trim().min(3, 'Enter the cheque number').max(30),
  bankName: z.string().trim().min(2, 'Enter the bank').max(80),
  branch: z.string().trim().max(80).optional().default(''),
  chequeDate: isoDate,
  receivedDate: isoDate.optional(),
  amount: z.coerce.number().positive('Amount must be more than zero'),
  /** Specific invoices to settle; empty = oldest unpaid invoices first. */
  allocations: z
    .array(z.object({ invoiceId: z.string().min(1), amount: z.coerce.number().min(0) }))
    .default([]),
  tripId: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

const dateSchema = z.object({ date: isoDate.optional() }).optional();

const returnSchema = z.object({
  date: isoDate.optional(),
  reason: z.string().trim().min(2, 'Enter why the cheque was returned').max(200),
});

@Controller('cheques')
export class ChequesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  /** Record a cheque from an outlet. Posts a payment against its invoices. */
  @RequirePermissions('payments:write')
  @Post()
  async record(
    @Body({ schema: recordSchema }) body: z.infer<typeof recordSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
      if (!customer) throw new NotFoundException('Outlet not found');

      const dup = await tx.cheque.findFirst({
        where: {
          chequeNumber: body.chequeNumber,
          bankName: body.bankName,
          status: { not: 'Returned' },
        },
      });
      if (dup) {
        throw new ConflictException(
          `Cheque ${body.chequeNumber} (${body.bankName}) is already recorded.`,
        );
      }

      const allocations = body.allocations.filter((a) => a.amount > 0);
      const res = await applyCustomerPaymentInTx(
        tx,
        {
          customerId: customer.id,
          method: 'Cheque',
          amount: body.amount,
          allocations,
          autoAllocate: allocations.length === 0,
          reference: `CHQ ${body.chequeNumber} · ${body.bankName}`,
          activityModule: 'Cheques',
        },
        actor,
      );
      await this.orders.completePaidOrdersInTx(
        tx,
        res.payment.allocations.map((a) => a.invoiceId),
        actor,
      );

      const cheque = await tx.cheque.create({
        data: {
          chequeNumber: body.chequeNumber,
          bankName: body.bankName,
          branch: body.branch ?? '',
          chequeDate: body.chequeDate,
          receivedDate: body.receivedDate ?? todayIso(),
          amount: fromCents(toCents(body.amount)),
          customerId: customer.id,
          paymentId: res.payment.id,
          routeId: customer.routeId,
          tripId: body.tripId || null,
          collectedBy: actor.name,
          notes: body.notes || null,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Cheques',
        'Received Cheque',
        `${cheque.chequeNumber} (${cheque.bankName}) from ${customer.name} — LKR ${toNumber(cheque.amount).toLocaleString()}, dated ${cheque.chequeDate}`,
      );
      return {
        ok: true,
        message: `Cheque ${cheque.chequeNumber} recorded (receipt ${res.payment.receiptNumber}).`,
        id: cheque.id,
      };
    });
  }

  @RequirePermissions('payments:write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/deposit')
  async deposit(
    @Param('id') id: string,
    @Body({ schema: dateSchema }) body: z.infer<typeof dateSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.get(tx, id);
      if (c.status !== 'In Hand') {
        throw new BadRequestException(`Cheque is ${c.status}; only cheques in hand can be deposited.`);
      }
      const date = body?.date ?? todayIso();
      await tx.cheque.update({ where: { id }, data: { status: 'Deposited', depositedDate: date } });
      await recordActivity(tx, actor, 'Cheques', 'Deposited Cheque', `${c.chequeNumber} (${c.bankName}) on ${date}`);
      return { ok: true, message: `Cheque ${c.chequeNumber} marked deposited.` };
    });
  }

  @RequirePermissions('payments:write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/clear')
  async clear(
    @Param('id') id: string,
    @Body({ schema: dateSchema }) body: z.infer<typeof dateSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.get(tx, id);
      if (!['In Hand', 'Deposited'].includes(c.status)) {
        throw new BadRequestException(`Cheque is already ${c.status}.`);
      }
      const date = body?.date ?? todayIso();
      await tx.cheque.update({
        where: { id },
        data: { status: 'Cleared', clearedDate: date, depositedDate: c.depositedDate ?? date },
      });
      await recordActivity(tx, actor, 'Cheques', 'Cleared Cheque', `${c.chequeNumber} (${c.bankName}) on ${date}`);
      return { ok: true, message: `Cheque ${c.chequeNumber} cleared.` };
    });
  }

  /** Bounced / returned cheque: reverse its payment so the outlet owes the money again. */
  @RequirePermissions('payments:write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/return')
  async returned(
    @Param('id') id: string,
    @Body({ schema: returnSchema }) body: z.infer<typeof returnSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.get(tx, id);
      if (!['In Hand', 'Deposited', 'Cleared'].includes(c.status)) {
        throw new BadRequestException(`Cheque is already ${c.status}.`);
      }
      if (c.paymentId) {
        const pay = await tx.customerPayment.findUnique({ where: { id: c.paymentId } });
        if (pay && pay.status !== 'Reversed' && pay.status !== 'Voided') {
          await reverseCustomerPaymentInTx(tx, c.paymentId, `Cheque returned: ${body.reason}`, actor);
        }
      }
      const date = body.date ?? todayIso();
      await tx.cheque.update({
        where: { id },
        data: { status: 'Returned', returnedDate: date, returnReason: body.reason },
      });
      await recordActivity(
        tx,
        actor,
        'Cheques',
        'Returned Cheque',
        `${c.chequeNumber} (${c.bankName}) — ${body.reason}. LKR ${toNumber(c.amount).toLocaleString()} added back to the outlet's balance.`,
      );
      return {
        ok: true,
        message: `Cheque ${c.chequeNumber} marked returned. LKR ${toNumber(c.amount).toLocaleString()} is owed again.`,
      };
    });
  }

  private async get(tx: PrismaTx, id: string) {
    const c = await tx.cheque.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Cheque not found');
    return c;
  }
}

@Module({
  imports: [OrdersModule],
  controllers: [ChequesController],
})
export class ChequesModule {}
