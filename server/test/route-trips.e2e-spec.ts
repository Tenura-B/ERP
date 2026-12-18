import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

async function wipe(prisma: PrismaService) {
  await prisma.$transaction([
    prisma.cheque.deleteMany(),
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
    // Shortage above tolerance without a reason is refused (and nothing is saved)
    await agent
      .post(`/api/route-trips/${tripId}/settle`)
      .send({ cashHandedIn: 1000, carryOver: false, items: [{ vanStockItemId: row.id, countedGoodBottles: 28, damagedOnVanBottles: 0 }] })
      .expect(400);
    await agent
      .post(`/api/route-trips/${tripId}/settle`)
      .send({
        cashHandedIn: 6000,
        carryOver: false,
        varianceReason: 'Driver shortage',
        shortageChargedTo: 'Driver',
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
      .send({ products: [{ productId, returnedBottles: 18, damagedBottles: 0 }], carryOver: false })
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

  it('settles with a day sheet: discounts, outlet credit, cheque sale, part collection, note count', async () => {
    const agent = request.agent(app.getHttpServer());
    await wipe(prisma);
    await agent
      .post('/api/auth/signup')
      .send({ name: 'Sheet Admin', email: 'sheet-admin@e2e.local', password: 'SheetAdminPass123!' })
      .expect(201);

    const prod = await agent
      .post('/api/products')
      .send({
        sku: 'VAN-E2E-DS',
        barcode: '479999900099',
        name: 'Sheet Soda 1L',
        brand: 'Van',
        category: 'Carbonated Soft Drinks',
        variant: '1L PET',
        bottlesPerCase: 12,
        purchasePricePerBottle: 280,
        sellingPricePerBottle: 340,
        wholesalePricePerCase: 4000,
        lowStockThresholdCases: 1,
        brandColor: '#0ea5e9',
        active: true,
      })
      .expect(201);
    const productId = prod.body.id as string;
    await prisma.inventoryBatch.create({
      data: { productId, batchNumber: 'DS-1', expiryDate: '2030-01-01', receivedDate: '2026-01-01', onHandBottles: 120, unitCostPerBottle: 280 },
    });
    const mk = (code: string, name: string) =>
      prisma.customer.create({
        data: {
          code, name, category: 'Retail', contactPerson: 'Owner', phone: '0770000001', email: '',
          billingAddress: 'Road', deliveryAddress: 'Road', paymentTerms: 'Net 15', creditLimit: 100000,
          outstandingBalance: 0, creditBalance: 0, customDiscountPct: 0, active: true,
        },
      });
    const ramya = await mk('DS-SHOP-1', 'Ramya Stores');
    const benz = await mk('DS-SHOP-2', 'Benz Mart');

    const vehicle = await agent
      .post('/api/vehicles')
      .send({ registrationNumber: 'WP DS-0001', model: 'Isuzu', type: 'Distribution Lorry', capacityCases: 10, status: 'Operational', lastServiceDate: '2026-01-01', nextServiceDate: '2027-01-01' })
      .expect(201);
    const driver = await agent
      .post('/api/vehicles/drivers')
      .send({ name: 'Driver S', phone: '0712222222', licenseNumber: 'LIC-DS-1' })
      .expect(201);
    const boot = await agent.get('/api/bootstrap').expect(200);
    const created = await agent
      .post('/api/route-trips')
      .send({ tripDate: '2026-12-18', routeName: 'Sheet Route', vehicleId: vehicle.body.id, driverId: driver.body.id, repIds: [boot.body.activeUserId], openingCash: 0 })
      .expect(201);
    const tripId = created.body.tripId as string;
    await agent.post(`/api/route-trips/${tripId}/load`).send({ items: [{ productId, unit: 'Case', quantity: 5 }] }).expect(201);

    // 1 case comes back → 4 cases sold = 16,000 gross
    const res = await agent
      .post(`/api/route-trips/${tripId}/settle`)
      .send({
        products: [{ productId, returnedBottles: 12, damagedBottles: 0 }],
        discounts: [{ customerId: ramya.id, outletName: 'Ramya Stores', amount: 600 }],
        outletSales: [
          { customerId: ramya.id, method: 'Credit', amount: 5000 },
          { customerId: benz.id, method: 'Cheque', amount: 2000, chequeNumber: '025736', bankName: 'BOC', chequeDate: '2026-12-28' },
        ],
        collections: [{ customerId: ramya.id, method: 'Cash', amount: 1500 }],
        denominations: { '5000': 1, '1000': 4, '500': 1, coins: 0 },
        varianceReason: 'Counting error',
        shortageChargedTo: 'Company',
      })
      .expect(201);

    const sheet = res.body.daySheet;
    expect(sheet.discountTotal).toBe(600);
    expect(sheet.saleGross).toBeCloseTo(sheet.saleNet + 600, 2);
    expect(sheet.creditGiven).toBe(5000);
    expect(sheet.saleCheques).toBe(2000);
    expect(sheet.collectedCash).toBe(1500);
    // expected = net sale − credit − cheque + collection
    expect(sheet.expectedCash).toBeCloseTo(sheet.saleNet - 7000 + 1500, 2);
    expect(sheet.countedCash).toBe(9500);
    expect(sheet.variance).toBeCloseTo(9500 - sheet.expectedCash, 2);

    // Ramya owes the credit minus the instalment; Benz's cheque settled its part
    const ramyaAfter = await prisma.customer.findUniqueOrThrow({ where: { id: ramya.id } });
    expect(Number(ramyaAfter.outstandingBalance)).toBe(3500);
    const ramyaInv = await prisma.salesInvoice.findFirstOrThrow({ where: { customerId: ramya.id } });
    expect(Number(ramyaInv.totalAmount)).toBe(5000);
    expect(Number(ramyaInv.paidAmount)).toBe(1500);
    const benzInv = await prisma.salesInvoice.findFirstOrThrow({ where: { customerId: benz.id } });
    expect(benzInv.status).toBe('Paid');
    expect(await prisma.cheque.count({ where: { tripId, customerId: benz.id } })).toBe(1);

    // Day invoice stays fully paid: cash part + outlet transfer
    const dayInv = await prisma.salesInvoice.findFirstOrThrow({ where: { invoiceNumber: sheet.saleInvoiceNumber } });
    expect(Number(dayInv.paidAmount)).toBeCloseTo(Number(dayInv.totalAmount), 2);

    // Credit beyond the sale is rejected
    const t2 = await agent
      .post('/api/route-trips')
      .send({ tripDate: '2026-12-19', routeName: 'Sheet Route', vehicleId: vehicle.body.id, driverId: driver.body.id, repIds: [boot.body.activeUserId] })
      .expect(201);
    await agent
      .post(`/api/route-trips/${t2.body.tripId}/settle`)
      .send({ products: [], outletSales: [{ customerId: ramya.id, method: 'Credit', amount: 100 }] })
      .expect(400);

    // Exchanges: expired stock swapped one-for-one; price rose 300/320 → 340 per bottle
    const t2Id = t2.body.tripId as string;
    await agent.post(`/api/route-trips/${t2Id}/load`).send({ items: [{ productId, unit: 'Case', quantity: 2 }] }).expect(201);
    const bal = async (id: string) =>
      Number((await prisma.customer.findUniqueOrThrow({ where: { id } })).outstandingBalance);
    const ramyaBefore = await bal(ramya.id);
    const benzBefore = await bal(benz.id);
    await agent
      .post(`/api/route-trips/${t2Id}/returns`)
      .send({ customerId: ramya.id, productId, unit: 'Bottle', quantity: 12, condition: 'Expired', settlement: 'Free Replacement', originalUnitPrice: 300, priceDiffPaid: 'Cash' })
      .expect(201);
    await agent
      .post(`/api/route-trips/${t2Id}/returns`)
      .send({ customerId: benz.id, productId, unit: 'Bottle', quantity: 6, condition: 'Damaged', settlement: 'Free Replacement', originalUnitPrice: 320, priceDiffPaid: 'Credit' })
      .expect(201);
    // Cash difference is billed and paid at once; credit difference stays owing
    expect(await bal(ramya.id)).toBeCloseTo(ramyaBefore, 2);
    expect(await bal(benz.id)).toBeCloseTo(benzBefore + 120, 2);
    const exch = await prisma.returnRecord.findMany({ where: { tripId: t2Id }, orderBy: { createdAt: 'asc' } });
    expect(exch.map((r) => [Number(r.priceDifference), r.priceDiffPaid, r.replacementBottles])).toEqual([
      [480, 'Cash', 12],
      [120, 'Credit', 6],
    ]);
    const benzBill = await prisma.salesInvoice.findFirstOrThrow({
      where: { customerId: benz.id, notes: { contains: 'Exchange price difference' } },
    });
    expect(benzBill.status).toBe('Unpaid');
    const boot2 = await agent.get('/api/bootstrap').expect(200);
    const t2Row = boot2.body.routeTrips.find((t: { id: string }) => t.id === t2Id);
    expect(t2Row.summary.expectedCash).toBe(480);
  });
});
