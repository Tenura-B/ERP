import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { InventoryService } from './inventory.service.js';

const adjustSchema = z.object({
  productId: z.string().min(1),
  batchId: z.string().optional(),
  warehouseZone: z.string().min(1),
  type: z.enum([
    'ADJUSTMENT',
    'DAMAGED_WRITEOFF',
    'EXPIRED_WRITEOFF',
    'PURCHASE_RECEIPT',
  ]),
  deltaBottles: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, 'Adjustment quantity cannot be zero'),
  batchNumber: z.string().optional(),
  expiryDate: z.string().optional(),
  note: z.string().trim().min(1),
});

@RequirePermissions('inventory:write')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post('adjust')
  adjust(
    @Body({ schema: adjustSchema }) body: z.infer<typeof adjustSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventoryService.adjustStock(body, actor);
  }
}
