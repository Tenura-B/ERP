import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { PosService } from './pos.service.js';

const checkoutSchema = z.object({
  customerId: z.string().optional(),
  paymentMethod: z.enum(['Cash', 'Card', 'Bank Transfer', 'Credit']),
  amountTendered: z.coerce.number().min(0).optional(),
  cartDiscountType: z.enum(['percent', 'amount']).optional(),
  cartDiscountValue: z.coerce.number().min(0).optional(),
  reference: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        unit: z.enum(['Case', 'Bottle']),
        quantity: z.coerce.number().int().min(1),
        discountPct: z.coerce.number().min(0).max(50).optional(),
      }),
    )
    .min(1),
});

const dispatchOrderSchema = z.object({
  paymentMethod: z.enum(['Cash', 'Card', 'Bank Transfer']).optional(),
  amountTendered: z.coerce.number().min(0).optional(),
  reference: z.string().optional(),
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
}
