import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

describe('Sales & Order Management Enterprise Lifecycle (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  async function cleanAll() {
    await prisma.$transaction([
      prisma.orderStatusHistory.deleteMany(),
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
  }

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
    await cleanAll();
  });

  afterAll(async () => {
    await cleanAll();
    await app.close();
  });

  it('validates packaging units, Draft->Confirmed->Multi-Delivery->Completed, invoice snapshots, payments/reversals/refunds, returns, idempotency, and RBAC', async () => {
    const agent = request.agent(app.getHttpServer());

    // 0. Create primary Admin & limited sales clerk
    await agent
      .post('/api/auth/signup')
      .send({
        name: 'Enterprise Admin',
        email: 'ent-admin@e2e.local',
        password: 'EntAdmin123!',
      })
      .expect(201);

    await agent
      .post('/api/admin/roles')
      .send({
        name: 'Viewer Only',
        description: 'Read only sales viewer',
        permissions: ['dashboard:view', 'orders:read', 'invoices:read'],
      })
      .expect(201);

    const inviteRes = await agent
      .post('/api/admin/invites')
      .send({ email: 'viewer@e2e.local', role: 'Viewer Only' })
      .expect(201);

    const viewerAgent = request.agent(app.getHttpServer());
    await viewerAgent
      .post('/api/auth/signup')
      .send({
        name: 'Read Only Viewer',
        email: 'viewer@e2e.local',
        password: 'ViewerPass123!',
        inviteCode: inviteRes.body.code as string,
      })
      .expect(201);

    // 1. Create product with Pack (6), Carton (12), Case (24) + opening stock (5 cases = 120 ea)
    const prodRes = await agent
      .post('/api/products')
      .send({
        name: 'DrinkFlow Sparkling Lime 500ml',
        brand: 'DrinkFlow',
        category: 'Carbonated Soft Drinks',
        variant: '500ml PET',
        bottlesPerPack: 6,
        bottlesPerCarton: 12,
        bottlesPerCase: 24,
        purchasePricePerBottle: 100,
        sellingPricePerBottle: 150,
        packPrice: 850,
        cartonPrice: 1650,
        wholesalePricePerCase: 3200,
        lowStockThresholdCases: 2,
        brandColor: '#10b981',
        active: true,
        openingCases: 5,
        openingZone: 'Chilled Beverage Bay',
        openingExpiryDate: '2027-12-31',
      })
      .expect(201);
    const productId = prodRes.body.id as string;

    // 2. Create Customer
    const custRes = await agent
      .post('/api/customers')
      .send({
        code: 'ENT-CUS-1',
        name: 'Metro Beverage Mart',
        category: 'Supermarket',
        contactPerson: 'Nimal',
        phone: '+94771112233',
        email: 'metro@e2e.lk',
        billingAddress: '100 High Level Rd',
        deliveryAddress: '100 High Level Rd',
        paymentTerms: 'Net 15',
        creditLimit: 500000,
        customDiscountPct: 0,
      })
      .expect(201);
    const customerId = custRes.body.id as string;

    // Unauthorized viewer cannot create orders (403)
    await viewerAgent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Credit',
        items: [{ productId, unit: 'Case', quantity: 1, discountPct: 0 }],
      })
      .expect(403);

    // 3. Create Draft order (1 Case = 24 ea + 1 Pack = 6 ea -> 30 ea) -> NO stock reserved
    const draftRes = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        initialStatus: 'Draft',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Credit',
        warehouseZone: 'Chilled Beverage Bay',
        deliveryCharge: 250,
        advancePaymentAmount: 500,
        idempotencyKey: 'ent-idem-order-1',
        items: [
          { productId, unit: 'Case', quantity: 1, discountPct: 0 },
          { productId, unit: 'Pack', quantity: 1, discountPct: 0 },
        ],
      })
      .expect(201);

    const orderId = draftRes.body.order.id as string;
    expect(draftRes.body.order.status).toBe('Draft');
    expect(draftRes.body.order.stockReserved).toBe(false);
    // 3200 + 850 + 250 delivery = 4300
    expect(draftRes.body.order.totalAmount).toBe(4300);

    // Idempotent retry returns same order without duplicating
    const idemRetry = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        initialStatus: 'Draft',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Credit',
        idempotencyKey: 'ent-idem-order-1',
        items: [{ productId, unit: 'Case', quantity: 1, discountPct: 0 }],
      })
      .expect(201);
    expect(idemRetry.body.order.id).toBe(orderId);

    // Draft did not reserve stock yet
    const bootDraft = await agent.get('/api/bootstrap').expect(200);
    expect(bootDraft.body.batches[0].reservedBottles).toBe(0);

    // 4. Confirm Draft -> Pending Confirmation -> Confirmed (reserves 30 ea!)
    await agent
      .patch(`/api/orders/${orderId}/status`)
      .send({ status: 'Pending Confirmation' })
      .expect(200);
    await agent
      .patch(`/api/orders/${orderId}/status`)
      .send({ status: 'Confirmed', reason: 'Credit approved' })
      .expect(200);

    const orderDetail = await agent.get(`/api/orders/${orderId}`).expect(200);
    expect(orderDetail.body.status).toBe('Confirmed');
    expect(orderDetail.body.stockReserved).toBe(true);
    expect(orderDetail.body.statusHistory).toHaveLength(3);

    const bootConfirmed = await agent.get('/api/bootstrap').expect(200);
    expect(bootConfirmed.body.batches[0].reservedBottles).toBe(30);

    // 5. Insufficient stock rejected (remaining unreserved = 90 ea; request 4 cases = 96 ea -> 400)
    await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Cash',
        items: [{ productId, unit: 'Case', quantity: 4, discountPct: 0 }],
      })
      .expect(400);

    // 6. Create & cancel order -> releases reservation cleanly
    const cancelOrderRes = await agent
      .post('/api/orders')
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Cash',
        items: [{ productId, unit: 'Carton', quantity: 2, discountPct: 0 }],
      })
      .expect(201);
    const cancelId = cancelOrderRes.body.order.id as string;
    await agent
      .patch(`/api/orders/${cancelId}/status`)
      .send({ status: 'Cancelled', reason: 'Customer changed mind' })
      .expect(200);

    const bootAfterCancel = await agent.get('/api/bootstrap').expect(200);
    expect(bootAfterCancel.body.batches[0].reservedBottles).toBe(30);

    // 7. Multi-delivery partial fulfillment on orderId (1 Case + 1 Pack)
    const drvRes = await agent
      .post('/api/vehicles/drivers')
      .send({
        name: 'Driver Ent',
        phone: '+94775556677',
        licenseNumber: 'ENT-LIC-1',
        status: 'Available',
      })
      .expect(201);
    const vehRes = await agent
      .post('/api/vehicles')
      .send({
        registrationNumber: 'WP ENT-202',
        model: 'Isuzu ELF',
        type: 'Box Truck',
        capacityCases: 100,
        driverId: drvRes.body.id,
        status: 'Operational',
        lastServiceDate: '2026-11-01',
        nextServiceDate: '2027-05-01',
      })
      .expect(201);

    // Delivery #1: schedule & deliver ONLY the 1 Case (24 ea), leaving 1 Pack (6 ea)
    const del1Res = await agent
      .post('/api/deliveries')
      .send({
        routeName: 'Route Drop 1',
        dispatchDate: '2026-12-03',
        vehicleId: vehRes.body.id,
        driverId: drvRes.body.id,
        orderIds: [orderId],
      })
      .expect(201);
    const del1Id = del1Res.body.delivery.id as string;
    const stop1Id = del1Res.body.delivery.stops[0].id as string;
    const caseItemId = orderDetail.body.items.find(
      (i: { unit: string }) => i.unit === 'Case',
    ).id as string;
    const packItemId = orderDetail.body.items.find(
      (i: { unit: string }) => i.unit === 'Pack',
    ).id as string;

    // Over-dispatching (> planned remaining) rejected with 400
    await agent
      .patch(`/api/deliveries/${del1Id}/stops/${stop1Id}`)
      .send({
        status: 'Partial',
        deliveredCases: 2,
        deliveredItems: [
          { orderItemId: caseItemId, deliveredQty: 2 },
          { orderItemId: packItemId, deliveredQty: 0 },
        ],
        cashCollected: 0,
        cashReconciled: true,
      })
      .expect(400);

    // Valid Partial delivery #1: 1 Case delivered, 0 Pack
    await agent
      .patch(`/api/deliveries/${del1Id}/stops/${stop1Id}`)
      .send({
        status: 'Partial',
        deliveredCases: 1,
        deliveredItems: [
          { orderItemId: caseItemId, deliveredQty: 1 },
          { orderItemId: packItemId, deliveredQty: 0 },
        ],
        cashCollected: 0,
        cashReconciled: true,
        podSignedBy: 'Nimal',
      })
      .expect(200);

    // Delivery #2 on same Partially Delivered order: delivers remaining 1 Pack (6 ea)!
    const del2Res = await agent
      .post('/api/deliveries')
      .send({
        routeName: 'Route Drop 2',
        dispatchDate: '2026-12-04',
        vehicleId: vehRes.body.id,
        driverId: drvRes.body.id,
        orderIds: [orderId],
      })
      .expect(201);
    expect(del2Res.body.delivery.stops[0].items).toHaveLength(1);
    expect(del2Res.body.delivery.stops[0].items[0].plannedQty).toBe(1);

    await agent
      .patch(
        `/api/deliveries/${del2Res.body.delivery.id as string}/stops/${del2Res.body.delivery.stops[0].id as string}`,
      )
      .send({
        status: 'Delivered',
        deliveredCases: 1,
        cashCollected: 0,
        cashReconciled: true,
        podSignedBy: 'Nimal',
      })
      .expect(200);

    // Verify 120 - 24 - 6 = 90 ea on hand, order Delivered, then Complete Order
    const bootDelivered = await agent.get('/api/bootstrap').expect(200);
    expect(bootDelivered.body.batches[0].onHandBottles).toBe(90);
    expect(bootDelivered.body.batches[0].reservedBottles).toBe(0);

    await agent
      .patch(`/api/orders/${orderId}/status`)
      .send({ status: 'Completed' })
      .expect(200);

    // Completed order cannot revert to Draft or be edited
    await agent
      .patch(`/api/orders/${orderId}/status`)
      .send({ status: 'Draft' })
      .expect(400);
    await agent
      .put(`/api/orders/${orderId}`)
      .send({
        orderType: 'Sales Order',
        customerId,
        deliveryDate: '2026-12-10',
        paymentType: 'Credit',
        items: [{ productId, unit: 'Case', quantity: 1, discountPct: 0 }],
      })
      .expect(400);

    // 8. Completing auto-generates the invoice; manual generation is now a no-op error.
    const completedOrder = await agent.get(`/api/orders/${orderId}`).expect(200);
    expect(completedOrder.body.invoiceId).toBeTruthy();
    await agent
      .post(`/api/orders/${orderId}/invoice`)
      .send({ idempotencyKey: 'ent-inv-1' })
      .expect(400);
    const autoInvoice = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: completedOrder.body.invoiceId as string },
    });
    const invoiceId = autoInvoice.id;
    const invoiceNumber = autoInvoice.invoiceNumber;
    // Historical snapshot must survive the customer & product rename below.
    expect(autoInvoice.customerNameSnapshot).toBe('Metro Beverage Mart');

    await agent
      .put(`/api/customers/${customerId}`)
      .send({
        code: 'ENT-CUS-1',
        name: 'Metro Beverage Mart RENAMED',
        category: 'Supermarket',
        contactPerson: 'Nimal',
        phone: '+94771112233',
        email: 'metro@e2e.lk',
        billingAddress: '999 New Rd',
        deliveryAddress: '999 New Rd',
        paymentTerms: 'Net 15',
        creditLimit: 500000,
        customDiscountPct: 0,
        active: true,
      })
      .expect(200);

    // 9. Partial Payment (Online Payment) + Reversal + Overpayment -> Credit Balance + Refund!
    const pay1 = await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Online Payment',
        amount: 2000,
        allocations: [{ invoiceId, amount: 2000 }],
        reference: 'ONLINE-TXN-1',
      })
      .expect(201);

    await agent
      .post(`/api/payments/customer/${pay1.body.payment.id as string}/reverse`)
      .send({ reason: 'Gateway chargeback' })
      .expect(200);

    // Pay 5000 against 4300 invoice -> 700 becomes creditBalance, then refund 200
    await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Bank Transfer',
        amount: 5000,
        allocations: [{ invoiceId, amount: 4300 }],
        reference: 'BANK-5000',
      })
      .expect(201);

    await agent
      .post('/api/payments/customer')
      .send({
        customerId,
        method: 'Bank Transfer',
        type: 'Refund',
        amount: 200,
        allocations: [],
        reference: 'REFUND-200',
      })
      .expect(201);

    // 10. Returns: excess return > sold rejected (400), Opened return cannot Restock (400), Sellable return restocks!
    await agent
      .post('/api/returns')
      .send({
        kind: 'Customer Return',
        partyId: customerId,
        referenceNumber: invoiceNumber,
        date: '2026-12-04',
        productId,
        unit: 'Case',
        quantity: 3,
        condition: 'Sellable',
        creditAmount: 9600,
      })
      .expect(400);

    const openedRet = await agent
      .post('/api/returns')
      .send({
        kind: 'Customer Return',
        partyId: customerId,
        referenceNumber: invoiceNumber,
        date: '2026-12-04',
        productId,
        unit: 'Bottle',
        quantity: 2,
        condition: 'Opened',
        reason: 'Opened seal',
        creditAmount: 300,
      })
      .expect(201);
    await agent
      .patch(`/api/returns/${openedRet.body.id as string}/resolve`)
      .send({ resolution: 'Restocked' })
      .expect(400);
    await agent
      .patch(`/api/returns/${openedRet.body.id as string}/resolve`)
      .send({ resolution: 'Written Off' })
      .expect(200);

    const sellableRet = await agent
      .post('/api/returns')
      .send({
        kind: 'Customer Return',
        partyId: customerId,
        referenceNumber: invoiceNumber,
        date: '2026-12-04',
        productId,
        unit: 'Pack',
        quantity: 1,
        condition: 'Sellable',
        reason: 'Unopened excess stock',
        creditAmount: 850,
      })
      .expect(201);
    await agent
      .patch(`/api/returns/${sellableRet.body.id as string}/resolve`)
      .send({ resolution: 'Restocked' })
      .expect(200);

    // Final verified state check
    const finalBoot = await agent.get('/api/bootstrap').expect(200);
    const inv = finalBoot.body.invoices.find(
      (i: { id: string }) => i.id === invoiceId,
    );
    expect(inv.customerNameSnapshot).toBe('Metro Beverage Mart');
    expect(inv.status).toBe('Paid');
    // 90 + 6 restocked = 96 ea
    expect(finalBoot.body.batches[0].onHandBottles).toBe(96);
    // Credit balance: 700 overpayment - 200 refund + 850 sellable return credit + 300 opened writeoff credit = 1650
    expect(finalBoot.body.customers[0].creditBalance).toBe(1650);
  }, 25_000);
});
