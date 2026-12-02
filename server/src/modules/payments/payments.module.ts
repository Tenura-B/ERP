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
import { PrismaService } from '../../database/prisma.service.js';
import {
  nextDocNumber,
  recordActivity,
  roundMoney,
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
  method: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Card']),
  amount: z.coerce.number().positive(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().min(1),
        amount: z.coerce.number().min(0),
      }),
    )
    .default([]),
  reference: z.string().optional(),
});

const supplierPaymentSchema = z.object({
  supplierId: z.string().min(1),
  supplierInvoiceId: z.string().min(1),
  method: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Card']),
  amount: z.coerce.number().positive(),
  reference: z.string().optional(),
});

@Controller('payments')
export class PaymentsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('payments:write')
  @Post('customer')
  async recordCustomerPayment(
    @Body({ schema: customerPaymentSchema })
    body: z.infer<typeof customerPaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const paymentAmount = roundMoney(body.amount);
    if (paymentAmount <= 0) {
      throw new BadRequestException('Payment amount must be greater than zero');
    }

    const validAllocs = body.allocations
      .filter((a) => a.amount > 0)
      .map((a) => ({ invoiceId: a.invoiceId, amount: roundMoney(a.amount) }));

    const totalAllocated = roundMoney(
      validAllocs.reduce((sum, a) => sum + a.amount, 0),
    );
    if (totalAllocated > paymentAmount) {
      throw new BadRequestException(
        `Total allocated amount (LKR ${totalAllocated.toLocaleString()}) cannot exceed payment received (LKR ${paymentAmount.toLocaleString()}).`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: body.customerId },
      });
      if (!customer) throw new NotFoundException('Customer not found');

      for (const alloc of validAllocs) {
        const inv = await tx.salesInvoice.findUnique({
          where: { id: alloc.invoiceId },
        });
        if (!inv || inv.customerId !== body.customerId) {
          throw new BadRequestException(
            'Allocated invoice does not exist for this customer.',
          );
        }
        if (inv.status === 'Voided' || inv.status === 'Paid') {
          throw new BadRequestException(
            `Cannot allocate payment to ${inv.invoiceNumber} (${inv.status}).`,
          );
        }
        const invDue = roundMoney(
          Math.max(0, toNumber(inv.totalAmount) - toNumber(inv.paidAmount)),
        );
        if (alloc.amount > invDue) {
          throw new BadRequestException(
            `Allocation (LKR ${alloc.amount.toLocaleString()}) exceeds balance due (LKR ${invDue.toLocaleString()}) on ${inv.invoiceNumber}.`,
          );
        }
      }

      const year = new Date().getFullYear();
      const receiptNumber = await nextDocNumber(
        tx,
        `PAY-${year}`,
        `PAY-${year}`,
        3,
      );

      for (const alloc of validAllocs) {
        const inv = await tx.salesInvoice.findUnique({
          where: { id: alloc.invoiceId },
        });
        if (!inv) continue;
        const nextPaid = roundMoney(
          Math.min(toNumber(inv.totalAmount), toNumber(inv.paidAmount) + alloc.amount),
        );
        const nextStatus =
          nextPaid >= toNumber(inv.totalAmount) ? 'Paid' : 'Partially Paid';
        await tx.salesInvoice.update({
          where: { id: inv.id },
          data: { paidAmount: nextPaid, status: nextStatus },
        });
      }

      const payment = await tx.customerPayment.create({
        data: {
          receiptNumber,
          customerId: body.customerId,
          date: todayIso(),
          method: body.method,
          amount: paymentAmount,
          status: 'Posted',
          collectedBy: actor.name,
          reference: body.reference,
          allocations: { create: validAllocs },
        },
        include: { allocations: true },
      });

      const currentAr = toNumber(customer.outstandingBalance);
      const nextAr = roundMoney(Math.max(0, currentAr - paymentAmount));
      const excessCredit = roundMoney(Math.max(0, paymentAmount - currentAr));

      await tx.customer.update({
        where: { id: customer.id },
        data: {
          outstandingBalance: nextAr,
          ...(excessCredit > 0
            ? { creditBalance: { increment: excessCredit } }
            : {}),
        },
      });

      await recordActivity(
        tx,
        actor,
        'Payments',
        'Recorded Collection',
        `${receiptNumber} — LKR ${paymentAmount.toLocaleString()} from ${customer.name}`,
      );

      return {
        ok: true,
        message: 'Payment recorded and allocated.',
        payment: {
          ...payment,
          amount: toNumber(payment.amount),
          allocations: payment.allocations.map((a) => ({
            ...a,
            amount: toNumber(a.amount),
          })),
        },
      };
    });
  }

  @RequirePermissions('payments:write')
  @HttpCode(HttpStatus.OK)
  @Post('customer/:id/reverse')
  async reverseCustomerPayment(
    @Param('id') paymentId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.customerPayment.findUnique({
        where: { id: paymentId },
        include: { allocations: true, customer: true },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status === 'Voided') {
        throw new BadRequestException('Payment has already been reversed.');
      }

      for (const alloc of payment.allocations) {
        const inv = await tx.salesInvoice.findUnique({
          where: { id: alloc.invoiceId },
        });
        if (!inv) continue;
        const nextPaid = roundMoney(
          Math.max(0, toNumber(inv.paidAmount) - toNumber(alloc.amount)),
        );
        const nextStatus =
          nextPaid <= 0
            ? inv.dueDate < todayIso()
              ? 'Overdue'
              : 'Unpaid'
            : 'Partially Paid';
        await tx.salesInvoice.update({
          where: { id: inv.id },
          data: { paidAmount: nextPaid, status: nextStatus },
        });
      }

      await tx.customerPayment.update({
        where: { id: payment.id },
        data: { status: 'Voided' },
      });

      await tx.customer.update({
        where: { id: payment.customerId },
        data: {
          outstandingBalance: { increment: toNumber(payment.amount) },
        },
      });

      await recordActivity(
        tx,
        actor,
        'Payments',
        'Reversed Payment',
        `${payment.receiptNumber} reversed (LKR ${toNumber(payment.amount).toLocaleString()})`,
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
    const payAmt = roundMoney(body.amount);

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

      const invDue = roundMoney(
        Math.max(0, toNumber(supInv.totalAmount) - toNumber(supInv.paidAmount)),
      );
      if (payAmt > invDue) {
        throw new BadRequestException(
          `Payment (LKR ${payAmt.toLocaleString()}) exceeds supplier invoice balance due (LKR ${invDue.toLocaleString()}).`,
        );
      }

      const year = new Date().getFullYear();
      const paymentNumber = await nextDocNumber(
        tx,
        `SPAY-${year}`,
        `SPAY-${year}`,
        3,
      );
      const nextPaid = roundMoney(toNumber(supInv.paidAmount) + payAmt);

      await tx.supplierInvoice.update({
        where: { id: supInv.id },
        data: {
          paidAmount: nextPaid,
          status:
            nextPaid >= toNumber(supInv.totalAmount)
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
          outstandingPayable: roundMoney(
            Math.max(0, toNumber(supplier.outstandingPayable) - payAmt),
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
  controllers: [PaymentsController],
})
export class PaymentsModule {}
