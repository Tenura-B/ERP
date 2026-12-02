import { Body, Controller, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { OrdersService } from './orders.service.js';

const orderLineSchema = z.object({
  productId: z.string().min(1),
  unit: z.enum(['Case', 'Bottle']),
  quantity: z.coerce.number().int().min(1),
  deliveredQty: z.coerce.number().int().min(0).default(0),
  unitPrice: z.coerce.number().min(0).optional(),
  discountPct: z.coerce.number().min(0).max(50).default(0),
});

const createOrderSchema = z.object({
  orderType: z.enum(['Quotation', 'Sales Order']),
  customerId: z.string().min(1),
  deliveryDate: z.string().min(1),
  paymentType: z.enum(['Cash', 'Credit']),
  notes: z.string().optional(),
  items: z.array(orderLineSchema).min(1),
});

const statusSchema = z.object({
  status: z.enum([
    'Quotation',
    'Pending Approval',
    'Confirmed',
    'Picking & Packing',
    'Partially Delivered',
    'Dispatched',
    'Delivered',
    'Cancelled',
  ]),
});

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @RequirePermissions('orders:write')
  @Post()
  create(
    @Body({ schema: createOrderSchema }) body: z.infer<typeof createOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.createOrder(body, actor);
  }

  @RequirePermissions('orders:write')
  @Put(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: createOrderSchema }) body: z.infer<typeof createOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.updateOrder(id, body, actor);
  }

  @RequirePermissions('orders:write')
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body({ schema: statusSchema }) body: z.infer<typeof statusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.advanceStatus(id, body.status, actor);
  }

  @RequirePermissions('invoices:write')
  @Post(':id/invoice')
  convertToInvoice(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.convertToInvoice(id, actor);
  }
}
