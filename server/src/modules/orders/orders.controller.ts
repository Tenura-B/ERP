import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { CUSTOMER_PAYMENT_METHODS } from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { OrdersService } from './orders.service.js';

const orderLineSchema = z.object({
  productId: z.string().min(1),
  unit: z.enum(['Case', 'Carton', 'Pack', 'Bottle']),
  quantity: z.coerce.number().int().min(1),
  deliveredQty: z.coerce.number().int().min(0).default(0),
  unitPrice: z.coerce.number().min(0).optional(),
  discountPct: z.coerce.number().min(0).max(50).default(0),
});

const createOrderSchema = z.object({
  orderType: z.enum(['Quotation', 'Sales Order']),
  initialStatus: z
    .enum(['Draft', 'Quotation', 'Pending Confirmation', 'Confirmed'])
    .optional(),
  customerId: z.string().min(1),
  orderDate: z.string().optional(),
  deliveryDate: z.string().min(1),
  paymentType: z.enum(['Cash', 'Credit']),
  warehouseName: z.string().trim().optional(),
  warehouseZone: z.string().trim().optional(),
  salesRepId: z.string().trim().optional(),
  salesRepName: z.string().trim().optional(),
  orderDiscountType: z.enum(['percent', 'amount']).nullable().optional(),
  orderDiscountValue: z.coerce.number().min(0).optional().default(0),
  deliveryCharge: z.coerce.number().min(0).optional().default(0),
  advancePaymentAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().optional(),
  internalNotes: z.string().optional(),
  billingAddressSnapshot: z.string().optional(),
  deliveryAddressSnapshot: z.string().optional(),
  idempotencyKey: z.string().trim().optional(),
  items: z.array(orderLineSchema).min(1),
});

const statusSchema = z.object({
  status: z.enum([
    'Draft',
    'Quotation',
    'Pending Approval',
    'Pending Confirmation',
    'Confirmed',
    'Partially Delivered',
    'Dispatched',
    'Delivered',
    'Completed',
    'On Hold',
    'Cancelled',
    'Rejected',
  ]),
  reason: z.string().trim().optional(),
});

const convertInvoiceSchema = z
  .object({
    idempotencyKey: z.string().trim().optional(),
  })
  .optional();

const collectOrderPaymentSchema = z.object({
  method: z.enum(CUSTOMER_PAYMENT_METHODS),
  amount: z.coerce.number().positive(),
  amountTendered: z.coerce.number().min(0).optional(),
  reference: z.string().trim().optional(),
  markStatus: z.enum(['Delivered', 'Completed']).optional(),
  reason: z.string().trim().optional(),
  idempotencyKey: z.string().trim().optional(),
});

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @RequirePermissions('orders:read')
  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.ordersService.getOrderById(id);
  }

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
    return this.ordersService.advanceStatus(id, body.status, actor, body.reason);
  }

  @RequirePermissions('invoices:write')
  @Post(':id/invoice')
  convertToInvoice(
    @Param('id') id: string,
    @Body({ schema: convertInvoiceSchema })
    body: z.infer<typeof convertInvoiceSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.convertToInvoice(id, actor, body?.idempotencyKey);
  }

  @RequirePermissions('payments:write')
  @Post(':id/collect-payment')
  collectPayment(
    @Param('id') id: string,
    @Body({ schema: collectOrderPaymentSchema })
    body: z.infer<typeof collectOrderPaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ordersService.collectPayment(id, body, actor);
  }
}
