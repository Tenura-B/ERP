import { Body, Controller, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { PurchasesService } from './purchases.service.js';

const supplierSchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  contactName: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  email: z.string().trim().default(''),
  address: z.string().trim().default(''),
  paymentTerms: z.enum(['Cash', 'Net 15', 'Net 30']),
  active: z.boolean().default(true),
});

const poSchema = z.object({
  supplierId: z.string().min(1),
  expectedDate: z.string().min(1),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        casesOrdered: z.coerce.number().int().min(1),
        costPerCase: z.coerce.number().min(0),
      }),
    )
    .min(1),
});

const receiveSchema = z.object({
  warehouseZone: z.string().min(1),
  paymentStatus: z.enum(['Unpaid', 'Paid']).optional(),
  paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque']).optional(),
  paymentReference: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        casesReceived: z.coerce.number().int().min(0),
        batchNumber: z.string().trim().min(1),
        expiryDate: z.string().trim().min(1),
      }),
    )
    .min(1),
});

@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  @RequirePermissions('purchases:write')
  @Post('suppliers')
  createSupplier(
    @Body({ schema: supplierSchema }) body: z.infer<typeof supplierSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.purchasesService.createSupplier(body, actor);
  }

  @RequirePermissions('purchases:write')
  @Patch('suppliers/:id')
  updateSupplier(
    @Param('id') id: string,
    @Body({ schema: supplierSchema }) body: z.infer<typeof supplierSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.purchasesService.updateSupplier(id, body, actor);
  }

  @RequirePermissions('purchases:write')
  @Post('orders')
  createPo(
    @Body({ schema: poSchema }) body: z.infer<typeof poSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.purchasesService.createPurchaseOrder(body, actor);
  }

  @RequirePermissions('purchases:write')
  @Patch('orders/:id/cancel')
  cancelPo(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.purchasesService.cancelPurchaseOrder(id, actor);
  }

  @RequirePermissions('purchases:write')
  @Post('orders/:id/receive')
  receivePo(
    @Param('id') id: string,
    @Body({ schema: receiveSchema }) body: z.infer<typeof receiveSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.purchasesService.receivePurchaseOrder(id, body, actor);
  }
}
