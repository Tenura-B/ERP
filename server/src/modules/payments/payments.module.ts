import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { OrdersModule } from '../orders/orders.module.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  applyCustomerPaymentInTx,
  CUSTOMER_PAYMENT_METHODS,
  fromCents,
  nextDocNumber,
  recordActivity,
  toCents,
  todayIso,
  toNumber,
  type ActorInfo,
  type PrismaTx,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const customerPaymentSchema = z.object({
  customerId: z.string().min(1),
  method: z.enum(CUSTOMER_PAYMENT_METHODS),
  type: z.enum(['Payment', 'Refund']).optional().default('Payment'),
  amount: z.coerce.number().positive(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().min(1),
        amount: z.coerce.number().min(0),
      }),
    )
    .default([]),
  autoAllocate: z.boolean().optional().default(false),
  reference: z.string().optional(),
  idempotencyKey: z.string().trim().optional(),
});

const reversePaymentSchema = z
  .object({
    reason: z.string().trim().optional(),
  })
  .optional();

@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
  ) {}

  @RequirePermissions('payments:write')
  @Post('customer')
  async recordCustomerPayment(
    @Body({ schema: customerPaymentSchema })
    body: z.infer<typeof customerPaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const result = await applyCustomerPaymentInTx(tx, body, actor);
      await this.ordersService.completePaidOrdersInTx(
        tx,
        (body.allocations ?? []).map((a) => a.invoiceId),
        actor,
      );
      return result;
    });
  }

  @RequirePermissions('payments:write')
  @HttpCode(HttpStatus.OK)
  @Post('customer/:id/reverse')
  async reverseCustomerPayment(
    @Param('id') paymentId: string,
    @Body({ schema: reversePaymentSchema })
    body: z.infer<typeof reversePaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction((tx) =>
      reverseCustomerPaymentInTx(tx, paymentId, body?.reason, actor),
    );
  }
}


/**
 * Reverse a posted customer payment: un-allocate it from invoices and restore
 * the customer's balance. Used by the payments screen and by bounced cheques.
 */
export async function reverseCustomerPaymentInTx(
  tx: PrismaTx,
  paymentId: string,
  reason: string | undefined,
  actor: ActorInfo,
) {
  const payment = await tx.customerPayment.findUnique({
    where: { id: paymentId },
    include: { allocations: true, customer: true },
  });
  if (!payment) throw new NotFoundException('Payment not found');
  if (payment.status === 'Reversed' || payment.status === 'Voided') {
    throw new BadRequestException('Payment has already been reversed.');
  }

  const paymentCents = toCents(payment.amount);
  const isRefund = payment.type === 'Refund';

  for (const alloc of payment.allocations) {
    const inv = await tx.salesInvoice.findUnique({
      where: { id: alloc.invoiceId },
    });
    if (!inv) continue;
    const nextPaidCents = Math.max(
      0,
      toCents(inv.paidAmount) - toCents(alloc.amount),
    );
    const nextStatus =
      nextPaidCents <= 0
        ? inv.dueDate < todayIso()
          ? 'Overdue'
          : 'Unpaid'
        : 'Partially Paid';
    await tx.salesInvoice.update({
      where: { id: inv.id },
      data: { paidAmount: fromCents(nextPaidCents), status: nextStatus },
    });
  }

  await tx.customerPayment.update({
    where: { id: payment.id },
    data: {
      status: 'Reversed',
      reversalReason: reason || null,
      reversedBy: actor.name,
      reversedAt: new Date(),
    },
  });

  if (isRefund) {
    await tx.customer.update({
      where: { id: payment.customerId },
      data: {
        creditBalance: { increment: fromCents(paymentCents) },
      },
    });
  } else {
    const allocatedCents = payment.allocations.reduce(
      (sum, a) => sum + toCents(a.amount),
      0,
    );
    const unallocatedCents = Math.max(0, paymentCents - allocatedCents);
    const curCreditCents = toCents(payment.customer.creditBalance);
    const creditRevertCents = Math.min(curCreditCents, unallocatedCents);
    const arRestoreCents = paymentCents - creditRevertCents;

    await tx.customer.update({
      where: { id: payment.customerId },
      data: {
        ...(arRestoreCents > 0
          ? { outstandingBalance: { increment: fromCents(arRestoreCents) } }
          : {}),
        ...(creditRevertCents > 0
          ? {
              creditBalance: fromCents(
                Math.max(0, curCreditCents - creditRevertCents),
              ),
            }
          : {}),
        ...(payment.method === 'Customer Credit'
          ? { creditBalance: { increment: fromCents(paymentCents) } }
          : {}),
      },
    });
  }

  await recordActivity(
    tx,
    actor,
    'Payments',
    'Reversed Payment',
    `${payment.receiptNumber} reversed (LKR ${fromCents(paymentCents).toLocaleString()})${reason ? ` — ${reason}` : ''}`,
  );

  return {
    ok: true,
    message: `${payment.receiptNumber} reversed cleanly.`,
  };
}

@Module({
  imports: [OrdersModule],
  controllers: [PaymentsController],
})
export class PaymentsModule {}
