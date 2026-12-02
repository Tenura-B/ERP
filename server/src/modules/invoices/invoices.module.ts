import {
  BadRequestException,
  Body,
  Controller,
  Module,
  NotFoundException,
  Param,
  Patch,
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

const creditNoteSchema = z.object({
  reason: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
});

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('invoices:write')
  @Post(':id/credit-notes')
  async createCreditNote(
    @Param('id') invoiceId: string,
    @Body({ schema: creditNoteSchema }) body: z.infer<typeof creditNoteSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'Voided') {
        throw new BadRequestException('Cannot issue credit note on voided invoice.');
      }

      const currentTotal = toNumber(invoice.totalAmount);
      const currentPaid = toNumber(invoice.paidAmount);
      const remainingDue = roundMoney(Math.max(0, currentTotal - currentPaid));
      const creditAmount = roundMoney(body.amount);

      if (creditAmount > remainingDue) {
        throw new BadRequestException(
          `Credit note amount (LKR ${creditAmount.toLocaleString()}) exceeds remaining unpaid invoice balance (LKR ${remainingDue.toLocaleString()}).`,
        );
      }

      const year = new Date().getFullYear();
      const cnNumber = await nextDocNumber(tx, `CN-${year}`, `CN-${year}`, 3);

      const nextTotal = roundMoney(currentTotal - creditAmount);
      const nextStatus =
        currentPaid >= nextTotal
          ? 'Paid'
          : currentPaid > 0
            ? 'Partially Paid'
            : invoice.status;

      const cn = await tx.creditNote.create({
        data: {
          creditNoteNumber: cnNumber,
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          date: todayIso(),
          reason: body.reason,
          amount: creditAmount,
        },
      });

      await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: {
          creditNoteAmount: roundMoney(
            toNumber(invoice.creditNoteAmount) + creditAmount,
          ),
          totalAmount: nextTotal,
          status: nextStatus,
        },
      });

      const cust = await tx.customer.findUnique({
        where: { id: invoice.customerId },
      });
      if (cust) {
        await tx.customer.update({
          where: { id: cust.id },
          data: {
            outstandingBalance: roundMoney(
              Math.max(0, toNumber(cust.outstandingBalance) - creditAmount),
            ),
          },
        });
      }

      await recordActivity(
        tx,
        actor,
        'Invoices',
        'Issued Credit Note',
        `${cnNumber} for ${invoice.invoiceNumber} (LKR ${creditAmount.toLocaleString()})`,
      );

      return {
        ok: true,
        message: 'Credit note issued and balance adjusted.',
        creditNote: { ...cn, amount: toNumber(cn.amount) },
      };
    });
  }

  @RequirePermissions('invoices:write')
  @Patch(':id/void')
  async voidInvoice(
    @Param('id') invoiceId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'Voided') {
        throw new BadRequestException('Invoice is already voided.');
      }
      if (toNumber(invoice.paidAmount) > 0 || toNumber(invoice.creditNoteAmount) > 0) {
        throw new BadRequestException(
          'Cannot void an invoice that already has payments or credit notes applied.',
        );
      }

      const invoiceTotal = toNumber(invoice.totalAmount);

      await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: { status: 'Voided', totalAmount: 0 },
      });

      const cust = await tx.customer.findUnique({
        where: { id: invoice.customerId },
      });
      if (cust) {
        await tx.customer.update({
          where: { id: cust.id },
          data: {
            outstandingBalance: roundMoney(
              Math.max(0, toNumber(cust.outstandingBalance) - invoiceTotal),
            ),
          },
        });
      }

      await tx.salesOrder.update({
        where: { id: invoice.orderId },
        data: { invoiceId: null },
      });

      await recordActivity(
        tx,
        actor,
        'Invoices',
        'Voided Invoice',
        `${invoice.invoiceNumber} voided (LKR ${invoiceTotal.toLocaleString()})`,
      );

      return { ok: true, message: `${invoice.invoiceNumber} voided.` };
    });
  }
}

@Module({
  controllers: [InvoicesController],
})
export class InvoicesModule {}
