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

const supplierPaymentSchema = z.object({
  supplierId: z.string().min(1),
  supplierInvoiceId: z.string().min(1),
  method: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Card', 'Online Payment']),
  amount: z.coerce.number().positive(),
  reference: z.string().optional(),
});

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
    return this.prisma.$transaction(async (tx) => {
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
          reversalReason: body?.reason || null,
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
        `${payment.receiptNumber} reversed (LKR ${fromCents(paymentCents).toLocaleString()})${body?.reason ? ` — ${body.reason}` : ''}`,
      );

      return {
        ok: true,
        message: `${payment.receiptNumber} reversed cleanly.`,
      };
    });
  }

  @RequirePermissions('payments:write')
  @Post('supplier')
  async recordSupplierPayment(
    @Body({ schema: supplierPaymentSchema })
    body: z.infer<typeof supplierPaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const payCents = toCents(body.amount);
    const payAmt = fromCents(payCents);

    return this.prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({
        where: { id: body.supplierId },
      });
      const supInv = await tx.supplierInvoice.findUnique({
        where: { id: body.supplierInvoiceId },
      });
      if (!supplier || !supInv || supInv.supplierId !== supplier.id) {
        throw new NotFoundException(
          'Supplier or matching supplier invoice not found',
        );
      }
      if (supInv.status === 'Paid') {
        throw new BadRequestException(
          `${supInv.invoiceNumber} is already paid in full.`,
        );
      }

      const invDueCents = Math.max(
        0,
        toCents(supInv.totalAmount) - toCents(supInv.paidAmount),
      );
      if (payCents > invDueCents) {
        throw new BadRequestException(
          `Payment (LKR ${payAmt.toLocaleString()}) exceeds supplier invoice balance due (LKR ${fromCents(invDueCents).toLocaleString()}).`,
        );
      }

      const year = new Date().getFullYear();
      const paymentNumber = await nextDocNumber(
        tx,
        `SPAY-${year}`,
        `SPAY-${year}`,
        3,
      );
      const nextPaidCents = toCents(supInv.paidAmount) + payCents;

      await tx.supplierInvoice.update({
        where: { id: supInv.id },
        data: {
          paidAmount: fromCents(nextPaidCents),
          status:
            nextPaidCents >= toCents(supInv.totalAmount)
              ? 'Paid'
              : 'Partially Paid',
        },
      });

      const spay = await tx.supplierPayment.create({
        data: {
          paymentNumber,
          supplierId: body.supplierId,
          supplierInvoiceId: body.supplierInvoiceId,
          date: todayIso(),
          method: body.method,
          amount: payAmt,
          reference: body.reference,
        },
      });

      await tx.supplier.update({
        where: { id: supplier.id },
        data: {
          outstandingPayable: fromCents(
            Math.max(0, toCents(supplier.outstandingPayable) - payCents),
          ),
        },
      });

      await recordActivity(
        tx,
        actor,
        'Payments',
        'Paid Supplier',
        `${paymentNumber} — LKR ${payAmt.toLocaleString()} to ${supplier.name}`,
      );

      return {
        ok: true,
        message: 'Supplier payment recorded.',
        payment: { ...spay, amount: toNumber(spay.amount) },
      };
    });
  }
}

@Module({
  imports: [OrdersModule],
  controllers: [PaymentsController],
})
export class PaymentsModule {}
