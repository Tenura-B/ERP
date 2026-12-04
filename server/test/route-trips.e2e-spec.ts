import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

async function wipe(prisma: PrismaService) {
  await prisma.$transaction([
    prisma.vanStockItem.deleteMany(),
    prisma.routeTripRep.deleteMany(),
    prisma.orderStatusHistory.deleteMany(),
    prisma.paymentAllocation.deleteMany(),
    prisma.customerPayment.deleteMany(),
    prisma.creditNote.deleteMany(),
    prisma.salesInvoiceItem.deleteMany(),
    prisma.salesInvoice.deleteMany(),
    prisma.salesOrderItem.deleteMany(),
    prisma.salesOrder.deleteMany(),
    prisma.returnRecord.deleteMany(),
    prisma.expenseRecord.deleteMany(),
    prisma.routeTrip.deleteMany(),
    prisma.deliveryStopItem.deleteMany(),
    prisma.deliveryStop.deleteMany(),
    prisma.delivery.deleteMany(),
    prisma.vehicle.deleteMany(),
    prisma.driver.deleteMany(),
    prisma.stockMovement.deleteMany(),
    prisma.inventoryBatch.deleteMany(),
    prisma.customerProductPrice.deleteMany(),
    prisma.product.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.refreshSession.deleteMany(),
    prisma.userInvite.deleteMany(),
    prisma.systemUser.deleteMany(),
    prisma.role.deleteMany(),
    prisma.activityLog.deleteMany(),
    prisma.documentSequence.deleteMany(),
  ]);
}

describe('Van sales route trips (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    await wipe(prisma);
  });

  afterAll(async () => {
    await wipe(prisma);
    await app.close();
  });

  it('loads a lorry, sells, takes returns, records fuel, then settles and restocks', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/auth/signup')
      .send({ name: 'Van Admin', email: 'van-admin@e2e.local', password: 'VanAdminPass123!' })
      .expect(201);

    const prod = await agent
      .post('/api/products')
      .send({
        sku: 'VAN-E2E-1',
        barcode: '479999900077',
        name: 'Van Cola 1L',
        brand: 'Van',
        category: 'Carbonated Soft Drinks',
        variant: '1L PET',
        bottlesPerCase: 12,
        purchasePricePerBottle: 280,
        sellingPricePerBottle: 340,
        wholesalePricePerCase: 3900,
        lowStockThresholdCases: 1,
        brandColor: '#dc2626',
        active: true,
      })
      .expect(201);
    const productId = prod.body.id as string;

    const batch = await prisma.inventoryBatch.create({
      data: {
        productId,
        batchNumber: 'VB-1',
        expiryDate: '2030-01-01',
        receivedDate: '2026-01-01',
        warehouseZone: 'A',
        onHandBottles: 120,
        unitCostPerBottle: 280,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        code: 'VAN-SHOP-1',
        name: 'Corner Shop',
        category: 'Retail',
        contactPerson: 'Owner',
        phone: '0770000000',
        email: '',
        billingAddress: 'Main St',
        deliveryAddress: 'Main St',
        paymentTerms: 'Net 15',
        creditLimit: 100000,
        outstandingBalance: 0,
        creditBalance: 0,
        customDiscountPct: 0,
        active: true,
      },
    });

    const vehicle = await agent
      .post('/api/vehicles')
      .send({
        registrationNumber: 'WP VAN-0001',
        model: 'Isuzu',
        type: 'Distribution Lorry',
        capacityCases: 5,
        status: 'Operational',
        lastServiceDate: '2026-01-01',
        nextServiceDate: '2027-01-01',
      })
      .expect(201);
    const driver = await agent
      .post('/api/vehicles/drivers')
      .send({ name: 'Driver D', phone: '0711111111', licenseNumber: 'LIC-VAN-1' })
      .expect(201);

    const boot = await agent.get('/api/bootstrap').expect(200);
    const adminId = boot.body.activeUserId as string;

    const created = await agent
      .post('/api/route-trips')
      .send({
        tripDate: '2026-12-04',
        routeName: 'Kadawatha',
        vehicleId: vehicle.body.id,
        driverId: driver.body.id,
        repIds: [adminId],
        openingCash: 0,
      })
      .expect(201);
    const tripId = created.body.tripId as string;

    // A second open trip for the same lorry is rejected
    await agent
      .post('/api/route-trips')
      .send({
        tripDate: '2026-12-04',
        routeName: 'Dup',
        vehicleId: vehicle.body.id,
        driverId: driver.body.id,
        repIds: [adminId],
      })
      .expect(409);

    // Capacity is 5 cases
    await agent
      .post(`/api/route-trips/${tripId}/load`)
      .send({ items: [{ productId, unit: 'Case', quantity: 6 }] })
      .expect(400);
    await agent
      .post(`/api/route-trips/${tripId}/load`)
      .send({ items: [{ productId, unit: 'Case', quantity: 4 }] })
      .expect(201);
    expect(
      (await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } }))
        .onHandBottles,
    ).toBe(72);

    const sale = await agent
      .post(`/api/route-trips/${tripId}/sales`)
      .send({
        customerId: customer.id,
        paymentMethod: 'Cash',
        items: [{ productId, unit: 'Case', quantity: 2 }],
      })
      .expect(201);
    expect(sale.body.totalAmount).toBe(7800);
    const order = await prisma.salesOrder.findUniqueOrThrow({
      where: { id: sale.body.orderId },
    });
    expect(order.tripId).toBe(tripId);
    expect(order.channel).toBe('Van');
    // Warehouse untouched by van sale
    expect(
      (await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } }))
        .onHandBottles,
    ).toBe(72);

    // Cannot sell more than is left on the lorry (24 ea)
    await agent
      .post(`/api/route-trips/${tripId}/sales`)
      .send({
        customerId: customer.id,
        paymentMethod: 'Cash',
        items: [{ productId, unit: 'Case', quantity: 3 }],
      })
      .expect(400);

    await agent
      .post(`/api/route-trips/${tripId}/returns`)
      .send({
        customerId: customer.id,
        productId,
        unit: 'Bottle',
        quantity: 6,
        condition: 'Good',
        settlement: 'Credit Account',
      })
      .expect(201);
    await agent
      .post(`/api/route-trips/${tripId}/returns`)
      .send({
        customerId: customer.id,
        productId,
        unit: 'Bottle',
        quantity: 2,
        condition: 'Damaged',
        settlement: 'Cash Refund',
      })
      .expect(201);
    expect(
      Number(
        (await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } }))
          .creditBalance,
      ),
    ).toBe(2040);

    await agent
      .post(`/api/route-trips/${tripId}/expenses`)
      .send({
        category: 'Fuel',
        amount: 1000,
        description: 'Diesel',
        paidTo: 'Shed',
        paymentMethod: 'Cash',
      })
      .expect(201);


    const row = await prisma.vanStockItem.findFirstOrThrow({ where: { tripId } });
    // loaded 48 − sold 24 + good return 6 = 30 expected; 28 counted → 2 short
    await agent
      .post(`/api/route-trips/${tripId}/settle`)
      .send({
        cashHandedIn: 6000,
        items: [{ vanStockItemId: row.id, countedGoodBottles: 28, damagedOnVanBottles: 0 }],
      })
      .expect(201);

    const after = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(after.onHandBottles).toBe(100);
    expect(after.damagedBottles).toBe(2);

    const trip = await prisma.routeTrip.findUniqueOrThrow({ where: { id: tripId } });
    expect(trip.status).toBe('Settled');
    expect(
      (await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.body.id } })).status,
    ).toBe('Operational');
    // expected cash = 7800 − 680 refund − 1000 fuel = 6120
    expect(Number(trip.cashVariance)).toBe(-120);

    const finalBoot = await agent.get('/api/bootstrap').expect(200);
    const t = (finalBoot.body.routeTrips as { id: string; summary: Record<string, number> }[]).find(
      (x) => x.id === tripId,
    )!;
    expect(t.summary.netSales).toBe(5080);
    expect(t.summary.cogs).toBe(5040);
    expect(t.summary.expenses).toBe(1000);
    expect(t.summary.stockLoss).toBe(560);
    expect(t.summary.netProfit).toBe(5080 - 5040 - 1000 - 560);

    // Settled trips are locked
    await agent
      .post(`/api/route-trips/${tripId}/sales`)
      .send({ customerId: customer.id, paymentMethod: 'Cash', items: [{ productId, unit: 'Case', quantity: 1 }] })
      .expect(400);

    // ── Simple day: load 5 cases in one step, 1 case + 6 btl come back → rest is sold ──
    await prisma.vehicle.update({ where: { id: vehicle.body.id }, data: { capacityCases: 50 } });
    const stockBefore = (await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).onHandBottles; // 100
    const day2 = await agent
      .post('/api/route-trips')
      .send({
        tripDate: '2026-12-05',
        vehicleId: vehicle.body.id,
        driverId: driver.body.id,
        items: [{ productId, unit: 'Case', quantity: 5 }],
      })
      .expect(201);
    const trip2 = day2.body.tripId as string;
    expect((await prisma.routeTrip.findUniqueOrThrow({ where: { id: trip2 } })).status).toBe('On Route');
    expect((await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).onHandBottles).toBe(stockBefore - 60);

    const end = await agent
      .post(`/api/route-trips/${trip2}/settle`)
      .send({ products: [{ productId, returnedBottles: 18, damagedBottles: 0 }] })
      .expect(201);
    // 60 − 18 = 42 bottles sold = 3 cases (11 700) + 6 bottles (2 040)
    expect(end.body.sale.totalAmount).toBe(13740);
    const t2 = await prisma.routeTrip.findUniqueOrThrow({ where: { id: trip2 } });
    expect(t2.status).toBe('Settled');
    expect(Number(t2.cashVariance)).toBe(0);
    expect((await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).onHandBottles).toBe(stockBefore - 60 + 18);
    const vanRow = await prisma.vanStockItem.findFirstOrThrow({ where: { tripId: trip2 } });
    expect(vanRow.soldBottles).toBe(42);
    expect(vanRow.shortageBottles).toBe(0);
  });
});
