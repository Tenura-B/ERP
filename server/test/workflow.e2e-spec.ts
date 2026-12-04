import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

describe('Beverage Distribution End-to-End Workflow (e2e)', () => {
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
    await prisma.$transaction([
      prisma.refreshSession.deleteMany(),
      prisma.userInvite.deleteMany(),
      prisma.systemUser.deleteMany(),
      prisma.role.deleteMany(),
      prisma.activityLog.deleteMany(),
      prisma.documentSequence.deleteMany(),
    ]);
  });

  afterAll(async () => {
    // Clean all test business & auth records so DB starts clean with zero dummy data
    await prisma.$transaction([
      prisma.deliveryStopItem.deleteMany(),
      prisma.deliveryStop.deleteMany(),
      prisma.delivery.deleteMany(),
      prisma.paymentAllocation.deleteMany(),
      prisma.customerPayment.deleteMany(),
      prisma.supplierPayment.deleteMany(),
      prisma.creditNote.deleteMany(),
      prisma.salesInvoiceItem.deleteMany(),
      prisma.salesInvoice.deleteMany(),
      prisma.salesOrderItem.deleteMany(),
      prisma.salesOrder.deleteMany(),
      prisma.returnRecord.deleteMany(),
      prisma.expenseRecord.deleteMany(),
      prisma.vehicle.deleteMany(),
      prisma.driver.deleteMany(),
      prisma.goodsReceivedNoteItem.deleteMany(),
      prisma.goodsReceivedNote.deleteMany(),
      prisma.supplierInvoice.deleteMany(),
      prisma.purchaseOrderItem.deleteMany(),
      prisma.purchaseOrder.deleteMany(),
      prisma.stockMovement.deleteMany(),
      prisma.inventoryBatch.deleteMany(),
      prisma.customerProductPrice.deleteMany(),
      prisma.product.deleteMany(),
      prisma.supplier.deleteMany(),
      prisma.customer.deleteMany(),
      prisma.refreshSession.deleteMany(),
      prisma.userInvite.deleteMany(),
      prisma.systemUser.deleteMany(),
      prisma.role.deleteMany(),
      prisma.activityLog.deleteMany(),
      prisma.documentSequence.deleteMany(),
    ]);
    await app.close();
  });

  it('executes full PO -> GRN -> Inventory -> Order -> Invoice -> Payment -> Delivery -> Return -> Expense flow', async () => {
    const agent = request.agent(app.getHttpServer());

    await agent
      .post('/api/auth/signup')
      .send({
        name: 'Workflow Admin',
        email: 'workflow-admin@e2e.local',
        password: 'WorkflowPass123!',
      })
      .expect(201);

    // 1. Create Product
    const prodRes = await agent
      .post('/api/products')
      .send({
        sku: 'E2E-CC-1500',
        barcode: '479999900001',
        name: 'Coca-Cola 1.5L E2E',
        brand: 'Coca-Cola',
        category: 'Carbonated Soft Drinks',
        variant: '1.5L PET',
        bottlesPerCase: 12,
        purchasePricePerBottle: 280,
        sellingPricePerBottle: 340,
        wholesalePricePerCase: 3900,
        lowStockThresholdCases: 5,
        brandColor: '#dc2626',
        active: true,
      })
      .expect(201);
    const productId = prodRes.body.id as string;

    // 2. Create Supplier & PO, then Post GRN
    const supRes = await agent
      .post('/api/purchases/suppliers')
      .send({
        code: 'E2E-SUP-1',
        name: 'E2E Beverage Bottlers',
        category: 'Soft Drinks',
        contactName: 'Rohan',
        phone: '+94112000000',
        email: 'orders@e2e.lk',
        address: 'Colombo',
        paymentTerms: 'Net 30',
      })
      .expect(201);
    const supplierId = supRes.body.id as string;

    const poRes = await agent
      .post('/api/purchases/orders')
      .send({
        supplierId,
        expectedDate: '2026-12-05',
        items: [{ productId, casesOrdered: 10, costPerCase: 3360 }],
      })
      .expect(201);
    const poId = poRes.body.id as string;

    await agent
      .post(`/api/purchases/orders/${poId}/receive`)
      .send({
        warehouseZone: 'Chilled Beverage Bay',
        items: [
          {
            productId,
            casesReceived: 10,
            batchNumber: 'E2E-LOT-1',
            expiryDate: '2027-06-30',
          },
        ],
      })
      .expect(201);

    // 3. Create Customer & Order (4 cases = 48 bottles reserved), Dispatch, Invoice, Pay
    const custRes = await agent
      .post('/api/customers')
      .send({
        code: 'E2E-CUS-1',
        name: 'E2E Supermarket',
        category: 'Supermarket',
        contactPerson: 'Ruwan',
        phone: '+94771234567',
        email: 'buy@e2e.lk',
        billingAddress: 'Galle Rd',
        deliveryAddress: 'Galle Rd',
        paymentTerms: 'Net 15',
        creditLimit: 500000,
        customDiscountPct: 0,
      })
      .expect(201);
    const customerId = custRes.body.id as string;

    const orderRes = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-01',
        paymentType: 'Credit',
        items: [
          {
            productId,
            unit: 'Case',
            quantity: 4,
            deliveredQty: 0,
            unitPrice: 3900,
            discountPct: 0,
          },
        ],
      })
      .expect(201);
    const orderId = orderRes.body.order.id as string;

    const invRes = await agent
      .post(`/api/orders/${orderId}/invoice`)
      .expect(201);
    const invoiceId = invRes.body.invoice.id as string;

    await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Cash',
        amount: 15000,
        allocations: [{ invoiceId, amount: 15000 }],
      })
      .expect(201);

    // 4. Register Driver, Vehicle, Delivery Stop, Return, and Fuel Expense
    const drvRes = await agent
      .post('/api/vehicles/drivers')
      .send({
        name: 'Kamal Driver',
        phone: '+94770001111',
        licenseNumber: 'E2E-LIC-01',
        status: 'Available',
      })
      .expect(201);

    const vehRes = await agent
      .post('/api/vehicles')
      .send({
        registrationNumber: 'WP E2E-101',
        model: 'Isuzu NPR',
        type: 'Distribution Lorry',
        capacityCases: 200,
        driverId: drvRes.body.id,
        status: 'Operational',
        lastServiceDate: '2026-11-01',
        nextServiceDate: '2027-02-01',
      })
      .expect(201);

    const delRes = await agent
      .post('/api/deliveries')
      .send({
        routeName: 'E2E Route',
        dispatchDate: '2026-12-01',
        vehicleId: vehRes.body.id,
        driverId: drvRes.body.id,
        orderIds: [orderId],
      })
      .expect(201);
    const deliveryId = delRes.body.delivery.id as string;
    const stopId = delRes.body.delivery.stops[0].id as string;

    await agent
      .patch(`/api/deliveries/${deliveryId}/stops/${stopId}`)
      .send({
        status: 'Delivered',
        deliveredCases: 4,
        cashCollected: 0,
        cashReconciled: true,
        podSignedBy: 'Ruwan',
      })
      .expect(200);

    // Settling the balance auto-completes the (already delivered) order.
    await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Cash',
        amount: 600,
        allocations: [{ invoiceId, amount: 600 }],
      })
      .expect(201);

    const retRes = await agent
      .post('/api/returns')
      .send({
        kind: 'Customer Return',
        partyId: customerId,
        referenceNumber: invRes.body.invoice.invoiceNumber,
        date: '2026-12-01',
        productId,
        unit: 'Case',
        quantity: 1,
        condition: 'Good',
        creditAmount: 3900,
      })
      .expect(201);

    await agent
      .patch(`/api/returns/${retRes.body.id}/resolve`)
      .send({ resolution: 'Restocked' })
      .expect(200);

    await agent
      .post('/api/expenses')
      .send({
        date: '2026-12-01',
        category: 'Fuel',
        description: 'Diesel E2E',
        amount: 12000,
        paidTo: 'Station',
        vehicleId: vehRes.body.id,
        paymentMethod: 'Cash',
      })
      .expect(201);

    // 5. Verify final consistent state from bootstrap
    const bootRes = await agent.get('/api/bootstrap').expect(200);
    expect(bootRes.body.products).toHaveLength(1);
    // 120 received - 48 dispatched + 12 restocked = 84 bottles on hand!
    expect(bootRes.body.batches[0].onHandBottles).toBe(84);
    expect(bootRes.body.batches[0].reservedBottles).toBe(0);
    expect(bootRes.body.invoices[0].status).toBe('Paid');
    expect(bootRes.body.customers[0].outstandingBalance).toBe(0);
    expect(bootRes.body.customers[0].creditBalance).toBe(3900);
    expect(bootRes.body.vehicles[0].monthlyFuelCost).toBe(12000);

    // 6. POS Counter Walk-In Checkout (1 Case + 2 Bottles = 14 bottles)
    const posWalkIn = await agent
      .post('/api/pos/checkout')
      .send({
        paymentMethod: 'Cash',
        amountTendered: 5000,
        items: [
          { productId, unit: 'Case', quantity: 1 },
          { productId, unit: 'Bottle', quantity: 2 },
        ],
      })
      .expect(201);
    expect(posWalkIn.body.ok).toBe(true);
    expect(posWalkIn.body.totalAmount).toBe(4580);
    expect(posWalkIn.body.changeDue).toBe(420);

    // 7. POS Dispatch Existing Confirmed Order (1 Case = 12 bottles)
    const pickupOrderRes = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-01',
        paymentType: 'Cash',
        items: [{ productId, unit: 'Case', quantity: 1, discountPct: 0 }],
      })
      .expect(201);
    const pickupOrderId = pickupOrderRes.body.order.id as string;

    const posPickup = await agent
      .post(`/api/pos/dispatch-order/${pickupOrderId}`)
      .send({ paymentMethod: 'Cash', amountTendered: 5000 })
      .expect(200);
    expect(posPickup.body.totalAmount).toBe(3900);
    expect(posPickup.body.changeDue).toBe(1100);

    // Stock after POS walk-in (14) and pickup dispatch (12): 84 - 14 - 12 = 58
    const bootAfterPos = await agent.get('/api/bootstrap').expect(200);
    const mainBatchAfterPos = (
      bootAfterPos.body.batches as { warehouseZone: string; onHandBottles: number; reservedBottles: number }[]
    ).find((b) => b.warehouseZone === 'Chilled Beverage Bay');
    expect(mainBatchAfterPos?.onHandBottles).toBe(58);
    expect(mainBatchAfterPos?.reservedBottles).toBe(0);

    // 8. Regression checks for ERP security & business invariants
    // 8a. Over-receive PO blocked (400) & PO cancel succeeds (200)
    const po2Res = await agent
      .post('/api/purchases/orders')
      .send({
        supplierId,
        expectedDate: '2026-12-10',
        items: [{ productId, casesOrdered: 2, costPerCase: 3360 }],
      })
      .expect(201);
    await agent
      .post(`/api/purchases/orders/${po2Res.body.id as string}/receive`)
      .send({
        warehouseZone: 'Chilled Beverage Bay',
        items: [
          {
            productId,
            casesReceived: 3,
            batchNumber: 'E2E-OVER',
            expiryDate: '2027-08-01',
          },
        ],
      })
      .expect(400);
    await agent
      .patch(`/api/purchases/orders/${po2Res.body.id as string}/cancel`)
      .expect(200);

    // 8b. Server-authoritative pricing ignores forged low client unitPrice
    const tamperedOrder = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-01',
        paymentType: 'Credit',
        items: [
          {
            productId,
            unit: 'Case',
            quantity: 2,
            unitPrice: 1,
            discountPct: 0,
          },
        ],
      })
      .expect(201);
    expect(tamperedOrder.body.order.totalAmount).toBe(7800);
    expect(tamperedOrder.body.order.items[0].unitPrice).toBe(3900);

    // 8c. Over-crediting invoice rejected (400) & Payment allocations > amount rejected (400)
    const inv2Res = await agent
      .post(`/api/orders/${tamperedOrder.body.order.id as string}/invoice`)
      .expect(201);
    const inv2Id = inv2Res.body.invoice.id as string;

    await agent
      .post(`/api/invoices/${inv2Id}/credit-notes`)
      .send({ reason: 'Excess credit test', amount: 10000 })
      .expect(400);

    await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Cash',
        amount: 1000,
        allocations: [{ invoiceId: inv2Id, amount: 2500 }],
      })
      .expect(400);

    // 8d. Damaged return cannot be Restocked (400), Quarantine moves out of sellable batch
    const dmgRetRes = await agent
      .post('/api/returns')
      .send({
        kind: 'Customer Return',
        partyId: customerId,
        referenceNumber: inv2Res.body.invoice.invoiceNumber,
        date: '2026-12-01',
        productId,
        unit: 'Bottle',
        quantity: 2,
        condition: 'Damaged',
        creditAmount: 680,
      })
      .expect(201);
    await agent
      .patch(`/api/returns/${dmgRetRes.body.id as string}/resolve`)
      .send({ resolution: 'Restocked' })
      .expect(400);
    await agent
      .patch(`/api/returns/${dmgRetRes.body.id as string}/resolve`)
      .send({ resolution: 'Quarantined' })
      .expect(200);

    // 8e. Partial delivery deducts delivered qty only, releases unused reservation, and logs COD Cash
    const partialDeliveryRes = await agent
      .post('/api/deliveries')
      .send({
        routeName: 'Partial Delivery Test Route',
        dispatchDate: '2026-12-01',
        vehicleId: vehRes.body.id,
        driverId: drvRes.body.id,
        orderIds: [tamperedOrder.body.order.id as string],
      })
      .expect(201);
    const partialDelId = partialDeliveryRes.body.delivery.id as string;
    const partialStopId = partialDeliveryRes.body.delivery.stops[0].id as string;

    await agent
      .patch(`/api/deliveries/${partialDelId}/stops/${partialStopId}`)
      .send({
        status: 'Partial',
        deliveredCases: 1,
        cashCollected: 3900,
        cashReconciled: true,
        podSignedBy: 'Ruwan Partial',
      })
      .expect(200);

    const bootAfterPartial = await agent.get('/api/bootstrap').expect(200);
    const partialOrderState = (
      bootAfterPartial.body.orders as { id: string; status: string }[]
    ).find((o) => o.id === tamperedOrder.body.order.id);
    expect(partialOrderState?.status).toBe('Partially Delivered');
    const chillBatchAfterPartial = (
      bootAfterPartial.body.batches as {
        warehouseZone: string;
        onHandBottles: number;
        reservedBottles: number;
      }[]
    ).find((b) => b.warehouseZone === 'Chilled Beverage Bay');
    // 58 - 12 delivered = 46 on hand, and remaining 12 reserved was released -> 0 reserved!
    expect(chillBatchAfterPartial?.onHandBottles).toBe(46);
    expect(chillBatchAfterPartial?.reservedBottles).toBe(0);

    // 8f. Concurrent scarcity race test: 46 bottles = 3 whole cases; 4 parallel orders of 2 cases each
    // Only 1 order (2 cases = 24 bottles) can succeed without breaching 46-bottle limit!
    const concurrentResults = await Promise.all(
      [1, 2, 3, 4].map(() =>
        agent
          .post('/api/orders')
          .send({
            orderType: 'Sales Order',
            customerId,
            deliveryDate: '2026-12-01',
            paymentType: 'Cash',
            items: [{ productId, unit: 'Case', quantity: 2, discountPct: 0 }],
          }),
      ),
    );
    const statuses = concurrentResults.map((r) => r.status);
    expect(statuses.every((s) => s === 201 || s === 400)).toBe(true);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 400)).toHaveLength(3);

    // 8g. GRN Paid Now marks SupplierInvoice Paid and records SupplierPayment immediately
    const bootBeforePaidGrn = await agent.get('/api/bootstrap').expect(200);
    const apBefore = (
      bootBeforePaidGrn.body.suppliers as { id: string; outstandingPayable: number }[]
    ).find((s) => s.id === supplierId)!.outstandingPayable;

    const po3Res = await agent
      .post('/api/purchases/orders')
      .send({
        supplierId,
        expectedDate: '2026-12-12',
        items: [{ productId, casesOrdered: 1, costPerCase: 3360 }],
      })
      .expect(201);

    await agent
      .post(`/api/purchases/orders/${po3Res.body.id as string}/receive`)
      .send({
        warehouseZone: 'Chilled Beverage Bay',
        paymentStatus: 'Paid',
        paymentMethod: 'Cash',
        paymentReference: 'GRN-CASH-1',
        items: [
          {
            productId,
            casesReceived: 1,
            batchNumber: 'E2E-PAID-GRN',
            expiryDate: '2027-09-01',
          },
        ],
      })
      .expect(201);

    const bootAfterPaidGrn = await agent.get('/api/bootstrap').expect(200);
    const apAfter = (
      bootAfterPaidGrn.body.suppliers as { id: string; outstandingPayable: number }[]
    ).find((s) => s.id === supplierId)!.outstandingPayable;
    expect(apAfter).toBe(apBefore);
    const paidGrnInv = (
      bootAfterPaidGrn.body.supplierInvoices as {
        poId: string;
        status: string;
        paidAmount: number;
        totalAmount: number;
      }[]
    ).find((inv) => inv.poId === po3Res.body.id);
    expect(paidGrnInv?.status).toBe('Paid');
    expect(paidGrnInv?.paidAmount).toBe(3360);
    expect(paidGrnInv?.totalAmount).toBe(3360);

    // 8h. Automatic Backend SKU (BEV-BRAND-VOLUME) & EAN-13 Barcode Generation + Permanent SKU on Update
    const autoProd1 = await agent
      .post('/api/products')
      .send({
        name: 'Coca-Cola 400ml',
        brand: 'Coca-Cola',
        category: 'Soft Drinks',
        variant: '400ml PET',
        bottlesPerCase: 24,
        purchasePricePerBottle: 120,
        sellingPricePerBottle: 160,
        wholesalePricePerCase: 3600,
        lowStockThresholdCases: 10,
        brandColor: '#dc2626',
        active: true,
      })
      .expect(201);

    expect(autoProd1.body.sku).toBe('BEV-COKE-400');
    expect(autoProd1.body.barcode).toMatch(/^200\d{10}$/);

    const autoProd2 = await agent
      .post('/api/products')
      .send({
        name: 'Sprite 1L',
        brand: 'Sprite',
        category: 'Soft Drinks',
        variant: '1L PET',
        bottlesPerCase: 12,
        purchasePricePerBottle: 240,
        sellingPricePerBottle: 300,
        wholesalePricePerCase: 3400,
        lowStockThresholdCases: 10,
        brandColor: '#16a34a',
        active: true,
      })
      .expect(201);

    expect(autoProd2.body.sku).toBe('BEV-SPRT-1000');
    expect(autoProd2.body.barcode).toMatch(/^200\d{10}$/);
    expect(autoProd2.body.barcode).not.toBe(autoProd1.body.barcode);

    // Duplicate base SKU (another Coca-Cola 400ml variant) auto-suffixes uniquely
    const autoProd3 = await agent
      .post('/api/products')
      .send({
        name: 'Coca-Cola 400ml Glass',
        brand: 'Coca-Cola',
        category: 'Soft Drinks',
        variant: '400ml Glass',
        bottlesPerCase: 24,
        purchasePricePerBottle: 130,
        sellingPricePerBottle: 170,
        wholesalePricePerCase: 3840,
        lowStockThresholdCases: 10,
        brandColor: '#dc2626',
        active: true,
      })
      .expect(201);

    expect(autoProd3.body.sku).toBe('BEV-COKE-400-02');
    expect(autoProd3.body.barcode).toMatch(/^200\d{10}$/);

    // Updating existing product retains its original permanent SKU even if client tries to change it
    const updatedAuto1 = await agent
      .put(`/api/products/${autoProd1.body.id as string}`)
      .send({
        sku: 'ATTEMPTED-CHANGE-SKU',
        barcode: '',
        name: 'DrinkFlow AutoCola 500ml Updated',
        brand: 'DrinkFlow',
        category: 'Soft Drinks',
        variant: '500ml PET',
        bottlesPerCase: 24,
        purchasePricePerBottle: 125,
        sellingPricePerBottle: 165,
        wholesalePricePerCase: 3720,
        lowStockThresholdCases: 10,
        brandColor: '#163b6b',
        active: true,
      })
      .expect(200);

    expect(updatedAuto1.body.sku).toBe(autoProd1.body.sku);
    expect(updatedAuto1.body.barcode).toBe(autoProd1.body.barcode);
  }, 20_000);
});
