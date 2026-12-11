import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CUSTOMER_PAYMENT_METHODS } from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { PosService } from './pos.service.js';

const posCartItemSchema = z.object({
  productId: z.string().min(1),
  unit: z.enum(['Case', 'Carton', 'Pack', 'Bottle']),
  quantity: z.coerce.number().int().min(1),
  freeBottles: z.coerce.number().int().min(0).optional().default(0),
  discountPct: z.coerce.number().min(0).max(50).optional(),
});

const checkoutSchema = z.object({
  customerId: z.string().optional(),
  walkInName: z.string().trim().max(80).optional(),
  routeId: z.string().optional(),
  paymentMethod: z.enum([
    'Cash',
    'Card',
    'Bank Transfer',
    'Online Payment',
    'Credit',
  ]),
  amountTendered: z.coerce.number().min(0).optional(),
  cartDiscountType: z.enum(['percent', 'amount']).optional(),
  cartDiscountValue: z.coerce.number().min(0).optional(),
  reference: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(posCartItemSchema).min(1),
});

const holdOrderSchema = checkoutSchema.omit({ amountTendered: true });

const dispatchOrderSchema = z.object({
  paymentMethod: z
    .enum(['Cash', 'Card', 'Bank Transfer', 'Online Payment'])
    .optional(),
  amountTendered: z.coerce.number().min(0).optional(),
  reference: z.string().optional(),
});

const settleCreditSchema = z.object({
  customerId: z.string().min(1),
  method: z.enum(CUSTOMER_PAYMENT_METHODS),
  amount: z.coerce.number().positive(),
  amountTendered: z.coerce.number().min(0).optional(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().min(1),
        amount: z.coerce.number().min(0),
      }),
    )
    .optional()
    .default([]),
  autoAllocate: z.boolean().optional().default(true),
  reference: z.string().trim().optional(),
  idempotencyKey: z.string().trim().optional(),
});

@RequirePermissions('pos:access')
@Controller('pos')
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Post('checkout')
  checkout(
    @Body({ schema: checkoutSchema }) body: z.infer<typeof checkoutSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.checkout(body, actor);
  }

  @Post('hold')
  holdOrder(
    @Body({ schema: holdOrderSchema }) body: z.infer<typeof holdOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.holdOrder(body, actor);
  }

  @HttpCode(HttpStatus.OK)
  @Post('hold/:orderId/resume')
  resumeHoldOrder(
    @Param('orderId') orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.releaseHoldOrder(orderId, 'resume', actor);
  }

  @Delete('hold/:orderId')
  removeHoldOrder(
    @Param('orderId') orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.releaseHoldOrder(orderId, 'remove', actor);
  }

  @HttpCode(HttpStatus.OK)
  @Post('dispatch-order/:orderId')
  dispatchOrder(
    @Param('orderId') orderId: string,
    @Body({ schema: dispatchOrderSchema })
    body: z.infer<typeof dispatchOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.dispatchExistingOrder(orderId, body, actor);
  }

  @HttpCode(HttpStatus.OK)
  @Post('settle-credit')
  settleCredit(
    @Body({ schema: settleCreditSchema })
    body: z.infer<typeof settleCreditSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.posService.settleCredit(body, actor);
  }
}
