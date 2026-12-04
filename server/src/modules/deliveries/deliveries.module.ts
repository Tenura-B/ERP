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
  allocateFefoBatches,
  fromCents,
  getBottlesPerUnit,
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  toBottles,
  toCents,
  todayIso,
  toNumber,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';

const createDeliverySchema = z.object({
  routeName: z.string().trim().min(1),
  warehouseName: z.string().trim().optional(),
  dispatchDate: z.string().trim().min(1),
  expectedDeliveryDate: z.string().trim().optional(),
  vehicleId: z.string().min(1),
  driverId: z.string().min(1),
  orderIds: z.array(z.string().min(1)).min(1),
  notes: z.string().optional(),
});

const deliveryStatusSchema = z.object({
  status: z.enum(['Pending Dispatch', 'Loading', 'In Transit']),
});

const updateStopSchema = z.object({
  status: z.enum(['Delivered', 'Partial', 'Failed']),
  deliveredCases: z.coerce.number().int().min(0),
  deliveredItems: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        deliveredQty: z.coerce.number().int().min(0),
      }),
    )
    .optional(),
  cashCollected: z.coerce.number().min(0),
  cashReconciled: z.boolean(),
  podSignedBy: z.string().optional(),
  failureReason: z.string().optional(),
});

const DISPATCHABLE_ORDER_STATUSES = new Set([
  'Confirmed',
  'Partially Delivered',
]);

@Controller('deliveries')
export class DeliveriesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('deliveries:write')
  @Post()
  async create(
    @Body({ schema: createDeliverySchema })
    body: z.infer<typeof createDeliverySchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.findUnique({
        where: { id: body.vehicleId },
      });
      if (!vehicle) throw new NotFoundException('Vehicle not found');
      if (vehicle.status === 'In Maintenance') {
        throw new BadRequestException(
          `Vehicle ${vehicle.registrationNumber} is currently In Maintenance and cannot be dispatched.`,
        );
      }

      const driver = await tx.driver.findUnique({
        where: { id: body.driverId },
      });
      if (!driver) throw new NotFoundException('Driver not found');
      if (driver.status === 'Off Duty') {
        throw new BadRequestException(
          `Driver ${driver.name} is currently Off Duty.`,
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });

      const uniqueOrderIds = Array.from(new Set(body.orderIds));
      const orders = await tx.salesOrder.findMany({
        where: { id: { in: uniqueOrderIds } },
        include: {
          items: { include: { product: true } },
          invoice: true,
        },
      });
      if (orders.length !== uniqueOrderIds.length) {
        throw new BadRequestException(
          'One or more selected orders were not found.',
        );
      }

      const activeStops = await tx.deliveryStop.findMany({
        where: {
          orderId: { in: uniqueOrderIds },
          status: 'Pending',
        },
      });
      if (activeStops.length > 0) {
        throw new BadRequestException(
          'One or more selected orders are already assigned to an active pending delivery stop.',
        );
      }

      for (const order of orders) {
        if (!DISPATCHABLE_ORDER_STATUSES.has(order.status)) {
          throw new BadRequestException(
            `Order ${order.orderNumber} (${order.status}) is not eligible for delivery scheduling.`,
          );
        }
        const hasRemaining = order.items.some(
          (it) => it.quantity - it.deliveredQty > 0,
        );
        if (!hasRemaining) {
          throw new BadRequestException(
            `Order ${order.orderNumber} has no remaining undelivered quantities.`,
          );
        }
      }

      const year = new Date().getFullYear();
      const deliveryNumber = await nextDocNumber(
        tx,
        `DEL-${year}`,
        `DEL-${year}`,
        3,
      );

      let totalRouteCases = 0;

      const stopsCreate = orders.map((o) => {
        const remainingLines = o.items
          .map((it) => ({
            item: it,
            remainingQty: Math.max(0, it.quantity - it.deliveredQty),
          }))
          .filter((x) => x.remainingQty > 0);

        let plannedBottles = 0;
        for (const { item, remainingQty } of remainingLines) {
          plannedBottles += toBottles(item.product, item.unit, remainingQty);
        }

        const exactCaseLoad = remainingLines.reduce((sum, { item, remainingQty }) => {
          const perCase = Math.max(1, item.product.bottlesPerCase);
          const itemBottles = remainingQty * getBottlesPerUnit(item.product, item.unit);
          return sum + itemBottles / perCase;
        }, 0);
        const plannedCases = Math.max(1, Math.ceil(exactCaseLoad));
        totalRouteCases += plannedCases;

        const invPaidCents = o.invoice ? toCents(o.invoice.paidAmount) : 0;
        const cashExpected =
          o.paymentType === 'Cash'
            ? fromCents(Math.max(0, toCents(o.totalAmount) - invPaidCents))
            : 0;

        return {
          orderId: o.id,
          invoiceId: o.invoiceId ?? null,
          customerId: o.customerId,
          plannedCases,
          deliveredCases: 0,
          plannedBottles,
          deliveredBottles: 0,
          status: 'Pending',
          cashExpected,
          cashCollected: 0,
          cashReconciled: false,
          items: {
            create: remainingLines.map(({ item, remainingQty }) => ({
              orderItemId: item.id,
              productId: item.productId,
              unit: item.unit,
              plannedQty: remainingQty,
              deliveredQty: 0,
            })),
          },
        };
      });

      if (totalRouteCases > vehicle.capacityCases) {
        throw new BadRequestException(
          `Route load (~${totalRouteCases} cases) exceeds ${vehicle.registrationNumber} capacity (${vehicle.capacityCases} cases).`,
        );
      }

      const delivery = await tx.delivery.create({
        data: {
          deliveryNumber,
          routeName: body.routeName,
          warehouseName:
            body.warehouseName?.trim() ||
            settings?.warehouseName ||
            'Central Distribution Warehouse',
          dispatchDate: body.dispatchDate,
          expectedDeliveryDate:
            body.expectedDeliveryDate?.trim() || body.dispatchDate,
          vehicleId: body.vehicleId,
          driverId: body.driverId,
          status: 'Pending Dispatch',
          notes: body.notes,
          stops: { create: stopsCreate },
        },
        include: { stops: { include: { items: true } } },
      });

      await recordActivity(
        tx,
        actor,
        'Deliveries',
        'Scheduled Delivery',
        `${deliveryNumber} (${body.routeName}) with ${orders.length} stop(s)`,
      );

      return {
        ok: true,
        message: `${deliveryNumber} scheduled.`,
        delivery: {
          ...delivery,
          stops: delivery.stops.map((s) => ({
            ...s,
            cashExpected: toNumber(s.cashExpected),
            cashCollected: toNumber(s.cashCollected),
          })),
        },
      };
    });
  }

  @RequirePermissions('deliveries:write')
  @Patch(':deliveryId/status')
  async updateDeliveryStatus(
    @Param('deliveryId') deliveryId: string,
    @Body({ schema: deliveryStatusSchema })
    body: z.infer<typeof deliveryStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({
        where: { id: deliveryId },
      });
      if (!delivery) throw new NotFoundException('Delivery not found');

      await tx.delivery.update({
        where: { id: deliveryId },
        data: { status: body.status },
      });

      if (body.status === 'In Transit') {
        await tx.vehicle.update({
          where: { id: delivery.vehicleId },
          data: { status: 'On Route' },
        });
        await tx.driver.update({
          where: { id: delivery.driverId },
          data: { status: 'On Route' },
        });
      }

      await recordActivity(
        tx,
        actor,
        'Deliveries',
        'Updated Route Status',
        `${delivery.deliveryNumber} → ${body.status}`,
      );

      return { ok: true, message: `${delivery.deliveryNumber} → ${body.status}.` };
    });
  }

  @RequirePermissions('deliveries:write')
  @Patch(':deliveryId/stops/:stopId')
  async updateStop(
    @Param('deliveryId') deliveryId: string,
    @Param('stopId') stopId: string,
    @Body({ schema: updateStopSchema }) body: z.infer<typeof updateStopSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (body.status === 'Failed' && body.cashCollected > 0) {
      throw new BadRequestException(
        'Cash collection cannot exceed 0 on a Failed delivery stop.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const stop = await tx.deliveryStop.findUnique({
        where: { id: stopId },
        include: {
          delivery: { include: { driver: true } },
          items: { include: { product: true } },
        },
      });
      if (!stop || stop.deliveryId !== deliveryId) {
        throw new NotFoundException('Delivery stop not found');
      }
      if (stop.status !== 'Pending') {
        throw new BadRequestException(
          'Delivery stop has already been finalized.',
        );
      }

      const settings = await tx.systemSetting.findUnique({
        where: { id: 'default' },
      });
      const useFefo = settings?.fefoEnabled ?? true;

      const order = await tx.salesOrder.findUnique({
        where: { id: stop.orderId },
        include: { items: { include: { product: true } } },
      });
      if (!order) throw new NotFoundException('Order not found');

      const stopItemByOrderItemId = new Map(
        stop.items.map((si) => [si.orderItemId, si]),
      );
      const itemMap = new Map(
        (body.deliveredItems ?? []).map((x) => [x.orderItemId, x.deliveredQty]),
      );

      let totalDeliveredBottles = 0;
      let totalDeliveredCasesEq = 0;
      let allOrderItemsDelivered = true;
      let anyOrderItemDelivered = false;

      for (const line of order.items) {
        const perCase = Math.max(1, line.product.bottlesPerCase);
        const stopItem = stopItemByOrderItemId.get(line.id);
        const remainingQty = stopItem
          ? stopItem.plannedQty
          : Math.max(0, line.quantity - line.deliveredQty);

        let deliveredLineQty = remainingQty;

        if (body.status === 'Failed') {
          deliveredLineQty = 0;
        } else if (body.status === 'Partial') {
          if (itemMap.has(line.id)) {
            const requested = itemMap.get(line.id)!;
            if (requested > remainingQty) {
              throw new BadRequestException(
                `Delivered quantity (${requested}) for ${line.product.name} exceeds remaining fulfillment quantity (${remainingQty}).`,
              );
            }
            deliveredLineQty = Math.max(0, requested);
          } else {
            const ratio =
              stop.plannedCases > 0
                ? Math.min(1, Math.max(0, body.deliveredCases / stop.plannedCases))
                : 0;
            deliveredLineQty = Math.min(
              remainingQty,
              Math.round(remainingQty * ratio),
            );
          }
        }

        const plannedLineBottles = toBottles(
          line.product,
          line.unit,
          remainingQty,
        );
        const deliveredLineBottles = toBottles(
          line.product,
          line.unit,
          deliveredLineQty,
        );
        const undeliveredBottles = Math.max(
          0,
          plannedLineBottles - deliveredLineBottles,
        );

        totalDeliveredBottles += deliveredLineBottles;
        totalDeliveredCasesEq +=
          (deliveredLineQty * getBottlesPerUnit(line.product, line.unit)) /
          perCase;

        if (deliveredLineBottles > 0 && remainingQty > 0) {
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            deliveredLineBottles,
            order.stockReserved ? 'deduct_with_release' : 'deduct_direct',
            { strict: true, useFefo, warehouseZone: order.warehouseZone },
          );
          for (const alloc of allocations) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId: line.productId,
                batchId: alloc.batchId,
                type: 'DISPATCH_ISSUE',
                quantityBottles: -alloc.bottles,
                reference: order.orderNumber,
                note: `Delivered ${alloc.bottles} ea via ${stop.delivery.deliveryNumber} (${body.status})`,
                performedBy: actor.name,
              },
            });
          }
        }

        if (
          order.stockReserved &&
          body.status === 'Partial' &&
          undeliveredBottles > 0
        ) {
          const released = await allocateFefoBatches(
            tx,
            line.productId,
            undeliveredBottles,
            'release',
            { strict: false, useFefo },
          );
          for (const rel of released) {
            await tx.stockMovement.create({
              data: {
                timestamp: nowTimestamp(),
                productId: line.productId,
                batchId: rel.batchId,
                type: 'RESERVATION_RELEASE',
                quantityBottles: rel.bottles,
                reference: order.orderNumber,
                note: 'Released undelivered reservation on partial delivery',
                performedBy: actor.name,
              },
            });
          }
        }

        const newDeliveredTotal = Math.min(
          line.quantity,
          line.deliveredQty + deliveredLineQty,
        );
        if (newDeliveredTotal < line.quantity) {
          allOrderItemsDelivered = false;
        }
        if (newDeliveredTotal > 0) {
          anyOrderItemDelivered = true;
        }

        if (deliveredLineQty > 0) {
          await tx.salesOrderItem.update({
            where: { id: line.id },
            data: { deliveredQty: newDeliveredTotal },
          });
          await tx.deliveryStopItem.updateMany({
            where: { stopId: stop.id, orderItemId: line.id },
            data: { deliveredQty: deliveredLineQty },
          });
        }
      }

      const recordedCases =
        body.status === 'Failed'
          ? 0
          : body.deliveredItems
            ? Math.round(totalDeliveredCasesEq)
            : Math.min(stop.plannedCases, body.deliveredCases);

      const nowStr = nowTimestamp();
      await tx.deliveryStop.update({
        where: { id: stopId },
        data: {
          status: body.status,
          deliveredCases: recordedCases,
          deliveredBottles: totalDeliveredBottles,
          cashCollected:
            body.status === 'Failed' ? 0 : fromCents(toCents(body.cashCollected)),
          cashReconciled: body.cashReconciled,
          podSignedBy: body.podSignedBy || null,
          deliveredAt: body.status === 'Failed' ? null : nowStr,
          failureReason:
            body.status === 'Failed' ? body.failureReason || null : null,
        },
      });

      const nextOrderStatus =
        body.status === 'Failed'
          ? anyOrderItemDelivered
            ? 'Partially Delivered'
            : 'Confirmed'
          : allOrderItemsDelivered
            ? 'Delivered'
            : 'Partially Delivered';

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          stockReserved: body.status === 'Failed' ? order.stockReserved : false,
          stockDeducted:
            body.status === 'Failed'
              ? order.stockDeducted
              : allOrderItemsDelivered,
          ...(nextOrderStatus !== order.status
            ? {
                statusHistory: {
                  create: {
                    fromStatus: order.status,
                    toStatus: nextOrderStatus,
                    changedBy: actor.name,
                    reason: `Delivery ${stop.delivery.deliveryNumber} stop marked ${body.status}`,
                  },
                },
              }
            : {}),
        },
      });

      if (body.status !== 'Failed' && body.cashCollected > 0) {
        const cashCents = toCents(body.cashCollected);
        const cashAmt = fromCents(cashCents);
        const year = new Date().getFullYear();
        const receiptNumber = await nextDocNumber(
          tx,
          `PAY-${year}`,
          `PAY-${year}`,
          3,
        );

        const allocations: { invoiceId: string; amount: number }[] = [];
        if (stop.invoiceId) {
          const inv = await tx.salesInvoice.findUnique({
            where: { id: stop.invoiceId },
          });
          if (inv && inv.status !== 'Voided' && inv.status !== 'Paid') {
            const invDueCents = Math.max(
              0,
              toCents(inv.totalAmount) - toCents(inv.paidAmount),
            );
            const appliedCents = Math.min(cashCents, invDueCents);
            if (appliedCents > 0) {
              const applied = fromCents(appliedCents);
              allocations.push({ invoiceId: inv.id, amount: applied });
              const nextPaidCents = toCents(inv.paidAmount) + appliedCents;
              await tx.salesInvoice.update({
                where: { id: inv.id },
                data: {
                  paidAmount: fromCents(nextPaidCents),
                  status:
                    nextPaidCents >= toCents(inv.totalAmount)
                      ? 'Paid'
                      : 'Partially Paid',
                },
              });
            }
          }
        }

        await tx.customerPayment.create({
          data: {
            receiptNumber,
            customerId: stop.customerId,
            date: todayIso(),
            method: 'Cash',
            type: 'Payment',
            amount: cashAmt,
            status: 'Posted',
            collectedBy: stop.delivery.driver.name,
            reference: `${stop.delivery.deliveryNumber} COD`,
            allocations: { create: allocations },
          },
        });

        const cust = await tx.customer.findUnique({
          where: { id: stop.customerId },
        });
        if (cust) {
          const arCents = toCents(cust.outstandingBalance);
          const nextArCents = Math.max(0, arCents - cashCents);
          const excessCents = Math.max(0, cashCents - arCents);
          await tx.customer.update({
            where: { id: cust.id },
            data: {
              outstandingBalance: fromCents(nextArCents),
              ...(excessCents > 0
                ? { creditBalance: { increment: fromCents(excessCents) } }
                : {}),
            },
          });
        }
      }

      const allStops = await tx.deliveryStop.findMany({
        where: { deliveryId },
      });
      const allDone = allStops.every((s) => s.status !== 'Pending');
      const hasPartialOrFailed = allStops.some(
        (s) => s.status === 'Partial' || s.status === 'Failed',
      );
      const delStatus = allDone
        ? hasPartialOrFailed
          ? 'Partially Completed'
          : 'Completed'
        : 'In Transit';

      await tx.delivery.update({
        where: { id: deliveryId },
        data: {
          status: delStatus,
          ...(allDone ? { actualDeliveryDate: todayIso() } : {}),
        },
      });

      if (allDone) {
        await tx.vehicle.update({
          where: { id: stop.delivery.vehicleId },
          data: { status: 'Operational' },
        });
        await tx.driver.update({
          where: { id: stop.delivery.driverId },
          data: { status: 'Available' },
        });
      }

      await recordActivity(
        tx,
        actor,
        'Deliveries',
        `Stop ${body.status}`,
        `Updated stop on ${stop.delivery.deliveryNumber} (${totalDeliveredBottles} ea delivered, cash LKR ${body.cashCollected.toLocaleString()})`,
      );

      return { ok: true, message: 'Delivery stop updated cleanly.' };
    });
  }
}

@Module({
  controllers: [DeliveriesController],
})
export class DeliveriesModule {}
