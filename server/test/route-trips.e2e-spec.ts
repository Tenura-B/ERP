import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';
import { addDaysIso, todayIso } from './../src/common/erp-helpers.js';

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
        items: [{ productId, bottles: 6, condition: 'Good' }],
        settlement: 'Credit Account',
      })
      .expect(201);
    await agent
      .post(`/api/route-trips/${tripId}/returns`)
      .send({
        customerId: customer.id,
        items: [{ productId, bottles: 2, condition: 'Damaged' }],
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

    // Nothing sold: a discount has no sale to come off
    await agent
      .post(`/api/route-trips/${trip2}/settle`)
      .send({ products: [{ productId, returnedBottles: 60 }], discounts: [{ amount: 100 }], carryOver: false })
      .expect(400);
    // 16 good + 2 broken on the lorry: the broken ones are a loss, not a sale
    const damagedBefore = (await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).damagedBottles;
    const end = await agent
      .post(`/api/route-trips/${trip2}/settle`)
      .send({ products: [{ productId, returnedBottles: 16, damagedBottles: 2 }], carryOver: false })
      .expect(201);
    // 60 − 18 = 42 bottles sold = 3 cases (11 700) + 6 bottles (2 040)
    expect(end.body.sale.totalAmount).toBe(13740);
    const t2 = await prisma.routeTrip.findUniqueOrThrow({ where: { id: trip2 } });
    expect(t2.status).toBe('Settled');
    expect(Number(t2.cashVariance)).toBe(0);
    const batchEnd = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(batchEnd.onHandBottles).toBe(stockBefore - 60 + 16);
    expect(batchEnd.damagedBottles).toBe(damagedBefore + 2);
    const vanRow = await prisma.vanStockItem.findFirstOrThrow({ where: { tripId: trip2 } });
    expect(vanRow.soldBottles).toBe(42);
    expect(vanRow.damagedOnVanBottles).toBe(2);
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

    // Credit and cheque bills are part of the day sale: counted once, split by how it was paid
    const bootSheet = await agent.get('/api/bootstrap').expect(200);
    const sheetRow = bootSheet.body.routeTrips.find((t: { id: string }) => t.id === tripId);
    expect(sheetRow.summary.sales).toBeCloseTo(sheet.saleNet, 2);
    expect(sheetRow.summary.creditSales).toBe(5000);
    expect(sheetRow.summary.chequeSales).toBe(2000);
    expect(sheetRow.summary.cashSales).toBeCloseTo(sheet.saleNet - 7000, 2);
    expect(sheetRow.summary.otherSales).toBe(0);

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
      .send({ customerId: ramya.id, items: [{ productId, bottles: 12, condition: 'Expired', paidPerBottle: 300 }], given: [{ productId, bottles: 12 }], priceDiffPaid: 'Cash' })
      .expect(201);
    await agent
      .post(`/api/route-trips/${t2Id}/returns`)
      .send({ customerId: benz.id, items: [{ productId, bottles: 6, condition: 'Damaged', paidPerBottle: 320 }], given: [{ productId, bottles: 6 }], priceDiffPaid: 'Credit' })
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

    // Several products come back at once, none of them on the lorry; the shop takes what is there
    const mkOther = async (sku: string, name: string, price: number) => {
      const p = await agent
        .post('/api/products')
        .send({
          sku, barcode: `${sku}-B`, name, brand: 'Van', category: 'Carbonated Soft Drinks', variant: '500ml',
          bottlesPerCase: 12, purchasePricePerBottle: 80, sellingPricePerBottle: price, wholesalePricePerCase: price * 12,
          lowStockThresholdCases: 1, brandColor: '#0ea5e9', active: true,
        })
        .expect(201);
      await prisma.inventoryBatch.create({
        data: { productId: p.body.id, batchNumber: `${sku}-1`, expiryDate: '2030-01-01', receivedDate: '2026-01-01', onHandBottles: 50, unitCostPerBottle: 80 },
      });
      return p.body.id as string;
    };
    const lime = await mkOther('VAN-E2E-X1', 'Lime', 100);
    const cola = await mkOther('VAN-E2E-X2', 'Cola', 150);
    // 12 kept from the day before + 24 loaded − 18 exchanged above = 18 left; asking for more, or for a product not on board, is refused
    const back = [
      { productId: lime, bottles: 4, condition: 'Expired' },
      { productId: cola, cases: 0, bottles: 2, condition: 'Good' },
    ];
    await agent.post(`/api/route-trips/${t2Id}/returns`).send({ items: back, given: [{ productId, bottles: 19 }] }).expect(400);
    await agent.post(`/api/route-trips/${t2Id}/returns`).send({ items: back, given: [{ productId: lime, bottles: 1 }] }).expect(400);
    await agent.post(`/api/route-trips/${t2Id}/returns`).send({ items: back }).expect(400);
    const n = await prisma.returnRecord.count({ where: { tripId: t2Id } });
    expect(n).toBe(2);
    // Back 4×100 + 2×150 = 700; given 3×340 = 1020 → shop pays 320
    await agent.post(`/api/route-trips/${t2Id}/returns`).send({ items: back, given: [{ productId, bottles: 3 }] }).expect(201);
    // Back 700; given 1 at a typed price of 350 → 350 paid back from the lorry cash
    await agent
      .post(`/api/route-trips/${t2Id}/returns`)
      .send({ items: back, given: [{ productId, bottles: 1, pricePerBottle: 350 }], refundShortfall: true })
      .expect(201);
    const multi = (await prisma.returnRecord.findMany({ where: { tripId: t2Id }, orderBy: { returnNumber: 'asc' } })).slice(2);
    expect(multi.map((r) => [r.productId, r.quantity, r.replacementBottles, Number(r.priceDifference), Number(r.refundAmount)])).toEqual([
      [lime, 4, 3, 320, 0],
      [cola, 2, 0, 0, 0],
      [lime, 4, 1, 0, 350],
      [cola, 2, 0, 0, 0],
    ]);
    expect(multi[0].replacementItems).toEqual([{ productId, bottles: 3 }]);
    // Return by value only: off the cash, or off what the shop owes. No product, no stock change.
    const byValue = (body: object) => agent.post(`/api/route-trips/${t2Id}/return-values`).send(body);
    await byValue({ amount: 0 }).expect(400);
    await byValue({ amount: 100, settlement: 'Credit Account' }).expect(400);
    const owed = Number((await prisma.customer.findUniqueOrThrow({ where: { id: ramya.id } })).outstandingBalance);
    await byValue({ amount: 250.5, note: 'Old stock' }).expect(201);
    // Belongs to the lorry only, not to a made-up customer
    expect(await prisma.returnRecord.findFirstOrThrow({ where: { tripId: t2Id, refundAmount: 250.5 } })).toMatchObject({ partyId: '', condition: 'Expired' });
    await byValue({ amount: 100, settlement: 'Credit Account', customerId: ramya.id }).expect(201);
    expect(Number((await prisma.customer.findUniqueOrThrow({ where: { id: ramya.id } })).outstandingBalance)).toBe(owed - 100);
    // Cancelling puts everything back: shop balance, fuel cost, expected cash. Product returns are refused.
    const entries = `/api/route-trips/${t2Id}`;
    const onAccount = await prisma.returnRecord.findFirstOrThrow({ where: { tripId: t2Id, creditAmount: 100, productId: null } });
    await agent.delete(`${entries}/return-values/${onAccount.id}`).expect(200);
    await agent.delete(`${entries}/return-values/${onAccount.id}`).expect(404);
    await agent.delete(`${entries}/return-values/${multi[0].id}`).expect(400);
    expect(Number((await prisma.customer.findUniqueOrThrow({ where: { id: ramya.id } })).outstandingBalance)).toBe(owed);
    const lorryId = (await prisma.routeTrip.findUniqueOrThrow({ where: { id: t2Id } })).vehicleId;
    const fuelCost = async () => Number((await prisma.vehicle.findUniqueOrThrow({ where: { id: lorryId } })).monthlyFuelCost);
    const fuelBefore = await fuelCost();
    await agent
      .post(`${entries}/expenses`)
      .send({ category: 'Fuel', amount: 900, description: 'Wrong', paidTo: 'Pump', paymentMethod: 'Cash' })
      .expect(201);
    expect(await fuelCost()).toBe(fuelBefore + 900);
    const wrongFuel = await prisma.expenseRecord.findFirstOrThrow({ where: { tripId: t2Id, amount: 900 } });
    await agent.delete(`${entries}/expenses/${wrongFuel.id}`).expect(200);
    expect(await fuelCost()).toBe(fuelBefore);
    // The Expenses page can delete a lorry expense while the day is open (paid by card: no effect on cash)
    const byCard = async (amount: number) => {
      await agent
        .post(`${entries}/expenses`)
        .send({ category: 'Tolls & Parking', amount, description: 'Toll', paidTo: 'Gate', paymentMethod: 'Card' })
        .expect(201);
      return (await prisma.expenseRecord.findFirstOrThrow({ where: { tripId: t2Id, amount } })).id;
    };
    await agent.delete(`/api/expenses/${await byCard(11)}`).expect(200);
    const keptToll = await byCard(12);
    const cashNow = 480 + 320 - 350 - 250.5;
    const boot3 = await agent.get('/api/bootstrap').expect(200);
    const row3 = boot3.body.routeTrips.find((t: { id: string }) => t.id === t2Id);
    expect(row3.summary.expectedCash).toBe(cashNow);

    // End Day: 18 − 4 = 14 bottles left, all sold (1 case 4 000 + 2 × 340). The 4 good colas are still on board.
    const end2 = await agent
      .post(`/api/route-trips/${t2Id}/settle`)
      .send({
        products: [
          { productId, returnedBottles: 0 },
          { productId: cola, returnedBottles: 4 },
        ],
        carryOver: false,
      })
      .expect(201);
    expect(end2.body.sale.totalAmount).toBe(4680);
    expect(end2.body.daySheet.expectedCash).toBe(cashNow + 4680);
    expect(end2.body.daySheet.returns.some((r: { productName: string; refund: number }) => r.productName === 'Expired return' && r.refund === 250.5)).toBe(true);
    expect(await prisma.returnRecord.count({ where: { tripId: t2Id, resolution: 'Pending Review' } })).toBe(0);
    // Closed day: nothing can be cancelled any more
    const kept = await prisma.returnRecord.findFirstOrThrow({ where: { tripId: t2Id, productId: null } });
    await agent.delete(`${entries}/return-values/${kept.id}`).expect(400);
    await agent.delete(`${entries}/expenses/${keptToll}`).expect(400);
    await agent.delete(`/api/expenses/${keptToll}`).expect(400);
    expect(await prisma.expenseRecord.count({ where: { id: keptToll } })).toBe(1);
    const colaBatch = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: cola } });
    expect(colaBatch.onHandBottles).toBe(54);
    const limeBatch = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: lime } });
    expect([limeBatch.onHandBottles, limeBatch.damagedBottles]).toEqual([50, 8]);
  });

  it('runs Trip 1 and Trip 2 in one day, cancels a wrong load, and settles once', async () => {
    const agent = request.agent(app.getHttpServer());
    await wipe(prisma);
    await prisma.routePlan.deleteMany({ where: { name: 'E2E Trip Route' } });
    await agent
      .post('/api/auth/signup')
      .send({ name: 'Trip Admin', email: 'trip-admin@e2e.local', password: 'TripAdminPass123!' })
      .expect(201);
    const product = await prisma.product.create({
      data: {
        sku: 'TRIP-E2E', barcode: '479999900123', name: 'Trip Soda', brand: 'Van', category: 'Soft', variant: '1L',
        bottlesPerCase: 12, purchasePricePerBottle: 280, sellingPricePerBottle: 340, wholesalePricePerCase: 4000,
      },
    });
    const productId = product.id;
    const batch = await prisma.inventoryBatch.create({
      data: { productId, batchNumber: 'T-1', expiryDate: '2030-01-01', receivedDate: '2026-01-01', onHandBottles: 240, unitCostPerBottle: 280 },
    });
    const vehicle = await agent
      .post('/api/vehicles')
      .send({ registrationNumber: 'WP TR-0001', model: 'Isuzu', type: 'Distribution Lorry', capacityCases: 5, status: 'Operational', lastServiceDate: '2026-01-01', nextServiceDate: '2027-01-01' })
      .expect(201);
    const driver = await agent
      .post('/api/vehicles/drivers')
      .send({ name: 'Driver T', phone: '0713333333', licenseNumber: 'LIC-TR-1' })
      .expect(201);
    await prisma.vehicle.update({ where: { id: vehicle.body.id }, data: { driverId: driver.body.id } });
    const onHand = async () => (await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).onHandBottles;
    const cases = (quantity: number) => ({ items: [{ productId, unit: 'Case', quantity }] });
    const activeLoads = (tripId: string) =>
      prisma.routeTripLoad.findMany({ where: { tripId, cancelledAt: null }, orderBy: { loadNumber: 'asc' } });
    const start = (tripDate: string, quantity: number) =>
      agent.post('/api/route-trips').send({ tripDate, vehicleId: vehicle.body.id, driverId: driver.body.id, ...cases(quantity) }).expect(201);

    // Wrong only load: cancelling frees the lorry and returns all stock
    const wrong = (await start(todayIso(), 3)).body.tripId as string;
    expect(await onHand()).toBe(204);
    await agent.post(`/api/route-trips/${wrong}/loads/${(await activeLoads(wrong))[0].id}/cancel`).expect(201);
    expect(await onHand()).toBe(240);
    expect((await prisma.routeTrip.findUniqueOrThrow({ where: { id: wrong } })).status).toBe('Cancelled');
    expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.body.id } })).status).toBe('Operational');

    // Trip 1 fills the lorry; Trip 2 still loads, but one trip can never exceed capacity
    const tripId = (await start(todayIso(), 5)).body.tripId as string;
    await agent.post(`/api/route-trips/${tripId}/load`).send(cases(6)).expect(400);
    await agent.post(`/api/route-trips/${tripId}/load`).send(cases(4)).expect(201);
    expect(await onHand()).toBe(240 - 108);

    // A loaded trip can no longer be edited
    await agent.post(`/api/route-trips/${tripId}/unload`).send(cases(1)).expect(404);

    // Only the latest load can be cancelled; reloading reuses number 2
    let loads = await activeLoads(tripId);
    expect(loads.map((l) => l.loadNumber)).toEqual([1, 2]);
    await agent.post(`/api/route-trips/${tripId}/loads/${loads[0].id}/cancel`).expect(400);
    await agent.post(`/api/route-trips/${tripId}/loads/${loads[1].id}/cancel`).expect(201);
    await agent.post(`/api/route-trips/${tripId}/loads/${loads[1].id}/cancel`).expect(404);
    expect(await onHand()).toBe(180);
    await agent.post(`/api/route-trips/${tripId}/load`).send(cases(2)).expect(201);
    loads = await activeLoads(tripId);
    expect(loads.map((l) => l.loadNumber)).toEqual([1, 2]);

    // After a sale the load is locked for good
    const shop = await prisma.customer.create({
      data: {
        code: 'TRIP-SHOP', name: 'Trip Shop', category: 'Retail', contactPerson: 'Owner', phone: '0770000009', email: '',
        billingAddress: 'Road', deliveryAddress: 'Road', paymentTerms: 'Net 15', creditLimit: 100000,
        outstandingBalance: 0, creditBalance: 0, customDiscountPct: 0, active: true,
      },
    });
    await agent
      .post(`/api/route-trips/${tripId}/sales`)
      .send({ customerId: shop.id, paymentMethod: 'Cash', items: [{ productId, unit: 'Case', quantity: 1 }] })
      .expect(201);
    await agent.post(`/api/route-trips/${tripId}/loads/${loads[1].id}/cancel`).expect(400);

    // One End Day covers both trips: 7 cases out, 1 sold already, 1 back, so 5 more are sold
    const end = await agent
      .post(`/api/route-trips/${tripId}/settle`)
      .send({ products: [{ productId, returnedBottles: 12, damagedBottles: 0 }], carryOver: true })
      .expect(201);
    expect(end.body.sale.totalAmount).toBe(20000);
    expect((await prisma.vanStockItem.findFirstOrThrow({ where: { tripId } })).soldBottles).toBe(72);
    expect(await onHand()).toBe(240 - 84);

    // Cancelling a load keeps yesterday's leftovers on the lorry
    const next = (await start(todayIso(), 1)).body.tripId as string;
    await agent.post(`/api/route-trips/${next}/loads/${(await activeLoads(next))[0].id}/cancel`).expect(201);
    expect((await prisma.routeTrip.findUniqueOrThrow({ where: { id: next } })).status).toBe('Loaded');
    expect((await prisma.vanStockItem.findFirstOrThrow({ where: { tripId: next } })).loadedBottles).toBe(12);
    expect(await onHand()).toBe(240 - 84);

    // Counter load list as the next trip; cancelling puts the list back to waiting
    const route = await prisma.routePlan.create({ data: { name: 'E2E Trip Route', vehicleId: vehicle.body.id } });
    const req = await agent
      .post('/api/pos/checkout')
      .send({ routeId: route.id, paymentMethod: 'Cash', items: [{ productId, unit: 'Case', quantity: 2 }] })
      .expect(201);
    await agent.post(`/api/route-trips/${next}/load`).send(cases(1)).expect(201);
    await agent.post('/api/route-trips/load-from-bills').send({ routeId: route.id }).expect(201);
    loads = await activeLoads(next);
    expect(loads.map((l) => l.loadNumber)).toEqual([1, 2]);
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: req.body.orderId } })).stockDeducted).toBe(true);
    await agent.post(`/api/route-trips/${next}/loads/${loads[1].id}/cancel`).expect(201);
    const waiting = await prisma.salesOrder.findUniqueOrThrow({ where: { id: req.body.orderId } });
    expect([waiting.status, waiting.stockDeducted]).toEqual(['Draft', false]);
    expect(await onHand()).toBe(240 - 96);

    // A waiting request can be cancelled without touching stock, and is then never loaded
    await agent
      .patch(`/api/orders/${req.body.orderId}/status`)
      .send({ status: 'Cancelled', reason: 'Not needed' })
      .expect(200);
    expect(await onHand()).toBe(240 - 96);
    await agent.post('/api/route-trips/load-from-bills').send({ routeId: route.id }).expect(400);

    const boot = await agent.get('/api/bootstrap').expect(200);
    const row = boot.body.routeTrips.find((t: { id: string }) => t.id === next);
    expect(row.loads.map((l: { loadNumber: number }) => l.loadNumber)).toEqual([1]);

    // A non-admin with trip rights still cannot cancel a load
    const admin = await prisma.systemUser.findFirstOrThrow({ where: { email: 'trip-admin@e2e.local' } });
    await prisma.systemUser.update({
      where: { id: admin.id },
      data: { role: 'Trip Clerk', permissionsJson: JSON.stringify(['trips:read', 'trips:write']) },
    });
    await agent.post(`/api/route-trips/${next}/loads/${loads[0].id}/cancel`).expect(403);
    await prisma.systemUser.update({ where: { id: admin.id }, data: { role: 'Admin', permissionsJson: admin.permissionsJson } });

    // An earlier day left open must be ended before the lorry is loaded again
    await prisma.routeTrip.update({ where: { id: next }, data: { tripDate: addDaysIso(todayIso(), -1) } });
    await agent.post(`/api/route-trips/${next}/load`).send(cases(1)).expect(400);
    await prisma.routePlan.delete({ where: { id: route.id } });
  });
});
