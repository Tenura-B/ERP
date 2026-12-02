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
  nextDocNumber,
  nowTimestamp,
  recordActivity,
  roundMoney,
  toBottles,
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
  dispatchDate: z.string().trim().min(1),
  vehicleId: z.string().min(1),
  driverId: z.string().min(1),
  orderIds: z.array(z.string().min(1)).min(1),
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

      const uniqueOrderIds = Array.from(new Set(body.orderIds));
      const orders = await tx.salesOrder.findMany({
        where: { id: { in: uniqueOrderIds } },
        include: {
          items: { include: { product: true } },
          invoice: true,
        },
      });
      if (orders.length !== uniqueOrderIds.length) {
        throw new BadRequestException('One or more selected orders were not found.');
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
        if (!['Confirmed', 'Picking & Packing'].includes(order.status)) {
          throw new BadRequestException(
            `Order ${order.orderNumber} (${order.status}) is not eligible for delivery scheduling.`,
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
        let plannedBottles = 0;
        for (const it of o.items) {
          plannedBottles += toBottles(
            it.product.bottlesPerCase,
            it.unit,
            it.quantity,
          );
        }
        // Compute case equivalents accurately using product conversion instead of mixing bottles + cases
        const exactCaseLoad = o.items.reduce((sum, it) => {
          const perCase = Math.max(1, it.product.bottlesPerCase);
          return (
            sum + (it.unit === 'Case' ? it.quantity : it.quantity / perCase)
          );
        }, 0);
        const plannedCases = Math.max(1, Math.ceil(exactCaseLoad));
        totalRouteCases += plannedCases;

        const invPaid = o.invoice ? toNumber(o.invoice.paidAmount) : 0;
        const cashExpected =
          o.paymentType === 'Cash'
            ? roundMoney(Math.max(0, toNumber(o.totalAmount) - invPaid))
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
            create: o.items.map((it) => ({
              orderItemId: it.id,
              productId: it.productId,
              unit: it.unit,
              plannedQty: it.quantity,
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
          dispatchDate: body.dispatchDate,
          vehicleId: body.vehicleId,
          driverId: body.driverId,
          status: 'Pending Dispatch',
          stops: { create: stopsCreate },
        },
        include: { stops: { include: { items: true } } },
      });

      await tx.salesOrder.updateMany({
        where: { id: { in: uniqueOrderIds }, status: 'Confirmed' },
        data: { status: 'Picking & Packing' },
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
        throw new BadRequestException('Delivery stop has already been finalized.');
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

      // Determine exact per-orderItem delivered quantity
      const itemMap = new Map(
        (body.deliveredItems ?? []).map((x) => [x.orderItemId, x.deliveredQty]),
      );

      let totalDeliveredBottles = 0;
      let totalDeliveredCasesEq = 0;

      for (const line of order.items) {
        const perCase = Math.max(1, line.product.bottlesPerCase);
        let deliveredLineQty = line.quantity;

        if (body.status === 'Failed') {
          deliveredLineQty = 0;
        } else if (body.status === 'Partial') {
          if (itemMap.has(line.id)) {
            deliveredLineQty = Math.min(
              line.quantity,
              Math.max(0, itemMap.get(line.id)!),
            );
          } else {
            // Fallback ratio when legacy clients pass only deliveredCases
            const ratio =
              stop.plannedCases > 0
                ? Math.min(1, Math.max(0, body.deliveredCases / stop.plannedCases))
                : 0;
            deliveredLineQty = Math.min(
              line.quantity,
              Math.round(line.quantity * ratio),
            );
          }
        }

        const plannedLineBottles = toBottles(perCase, line.unit, line.quantity);
        const deliveredLineBottles = toBottles(
          perCase,
          line.unit,
          deliveredLineQty,
        );
        const undeliveredBottles = Math.max(
          0,
          plannedLineBottles - deliveredLineBottles,
        );

        totalDeliveredBottles += deliveredLineBottles;
        totalDeliveredCasesEq +=
          line.unit === 'Case'
            ? deliveredLineQty
            : deliveredLineQty / perCase;

        if (!order.stockDeducted && deliveredLineBottles > 0) {
          const allocations = await allocateFefoBatches(
            tx,
            line.productId,
            deliveredLineBottles,
            order.stockReserved ? 'deduct_with_release' : 'deduct_direct',
            { strict: true, useFefo },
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
                note: `Delivered ${alloc.bottles} bottle(s) via ${stop.delivery.deliveryNumber} (${body.status})`,
                performedBy: actor.name,
              },
            });
          }
        }

        // Release un-delivered reserved stock on Partial deliveries cleanly
        if (
          !order.stockDeducted &&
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
                note: `Released undelivered reservation on partial delivery`,
                performedBy: actor.name,
              },
            });
          }
        }

        await tx.salesOrderItem.update({
          where: { id: line.id },
          data: { deliveredQty: deliveredLineQty },
        });

        await tx.deliveryStopItem.updateMany({
          where: { stopId: stop.id, orderItemId: line.id },
          data: { deliveredQty: deliveredLineQty },
        });
      }

      const recordedCases =
        body.status === 'Failed'
          ? 0
          : body.deliveredItems
            ? Math.round(totalDeliveredCasesEq)
            : Math.min(stop.plannedCases, body.deliveredCases);

      await tx.deliveryStop.update({
        where: { id: stopId },
        data: {
          status: body.status,
          deliveredCases: recordedCases,
          deliveredBottles: totalDeliveredBottles,
          cashCollected: body.status === 'Failed' ? 0 : roundMoney(body.cashCollected),
          cashReconciled: body.cashReconciled,
          podSignedBy: body.podSignedBy || null,
          failureReason:
            body.status === 'Failed' ? body.failureReason || null : null,
        },
      });

      const nextOrderStatus =
        body.status === 'Delivered'
          ? 'Delivered'
          : body.status === 'Partial'
            ? 'Partially Delivered'
            : 'Confirmed';

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          stockReserved:
            body.status === 'Failed' ? order.stockReserved : false,
          stockDeducted:
            body.status === 'Failed'
              ? order.stockDeducted
              : totalDeliveredBottles > 0,
        },
      });

      // Automatically post CustomerPayment for Driver COD Cash Collected
      if (body.status !== 'Failed' && body.cashCollected > 0) {
        const cashAmt = roundMoney(body.cashCollected);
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
            const invDue = roundMoney(
              Math.max(0, toNumber(inv.totalAmount) - toNumber(inv.paidAmount)),
            );
            const applied = roundMoney(Math.min(cashAmt, invDue));
            if (applied > 0) {
              allocations.push({ invoiceId: inv.id, amount: applied });
              const nextPaid = roundMoney(toNumber(inv.paidAmount) + applied);
              await tx.salesInvoice.update({
                where: { id: inv.id },
                data: {
                  paidAmount: nextPaid,
                  status:
                    nextPaid >= toNumber(inv.totalAmount)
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
          const ar = toNumber(cust.outstandingBalance);
          const nextAr = roundMoney(Math.max(0, ar - cashAmt));
          const excess = roundMoney(Math.max(0, cashAmt - ar));
          await tx.customer.update({
            where: { id: cust.id },
            data: {
              outstandingBalance: nextAr,
              ...(excess > 0 ? { creditBalance: { increment: excess } } : {}),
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
        data: { status: delStatus },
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
        `Updated stop on ${stop.delivery.deliveryNumber} (${totalDeliveredBottles} btl delivered, cash LKR ${body.cashCollected.toLocaleString()})`,
      );

      return { ok: true, message: 'Delivery stop updated cleanly.' };
    });
  }
}

@Module({
  controllers: [DeliveriesController],
})
export class DeliveriesModule {}
