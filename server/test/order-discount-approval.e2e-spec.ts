import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

describe('Sales order discount approval workflow (e2e)', () => {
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
      prisma.creditNote.deleteMany(),
      prisma.salesInvoiceItem.deleteMany(),
      prisma.salesInvoice.deleteMany(),
      prisma.salesOrderItem.deleteMany(),
      prisma.salesOrder.deleteMany(),
      prisma.returnRecord.deleteMany(),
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

  it('routes over-limit discounts to Pending Approval and only lets approvers confirm', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin
      .post('/api/auth/signup')
      .send({ name: 'Approver Admin', email: 'appr-admin@e2e.local', password: 'ApprAdmin123!' })
      .expect(201);

    await admin
      .post('/api/admin/roles')
      .send({
        name: 'Sales Rep',
        description: 'Order entry without discount approval',
        permissions: ['dashboard:view', 'orders:read', 'orders:write'],
      })
      .expect(201);
    const invite = await admin
      .post('/api/admin/invites')
      .send({ email: 'rep@e2e.local', role: 'Sales Rep' })
      .expect(201);
    const rep = request.agent(app.getHttpServer());
    await rep
      .post('/api/auth/signup')
      .send({
        name: 'Field Rep',
        email: 'rep@e2e.local',
        password: 'FieldRep123!',
        inviteCode: invite.body.code as string,
      })
      .expect(201);

    const prod = await admin
      .post('/api/products')
      .send({
        name: 'Approval Cola 330ml',
        brand: 'DrinkFlow',
        category: 'Carbonated Soft Drinks',
        variant: '330ml Can',
        bottlesPerPack: 6,
        bottlesPerCarton: 12,
        bottlesPerCase: 24,
        purchasePricePerBottle: 80,
        sellingPricePerBottle: 120,
        packPrice: 650,
        cartonPrice: 1250,
        wholesalePricePerCase: 2400,
        lowStockThresholdCases: 1,
        brandColor: '#ef4444',
        active: true,
        openingCases: 4,
        openingZone: 'Ambient High-Bay',
        openingExpiryDate: '2027-12-31',
      });
    expect(prod.status, JSON.stringify(prod.body)).toBe(201);
    const productId = prod.body.id as string;

    const cust = await admin
      .post('/api/customers')
      .send({
        code: 'APR-CUS-1',
        name: 'Approval Mart',
        category: 'Supermarket',
        contactPerson: 'Kamal',
        phone: '+94770000001',
        email: 'apr@e2e.lk',
        billingAddress: '1 Main St',
        deliveryAddress: '1 Main St',
        paymentTerms: 'Net 15',
        creditLimit: 500000,
        customDiscountPct: 0,
      })
      .expect(201);
    const customerId = cust.body.id as string;

    const orderBody = (discountPct: number, extra: Record<string, unknown> = {}) => ({
      orderType: 'Sales Order',
      customerId,
      deliveryDate: '2026-12-20',
      paymentType: 'Credit',
      items: [{ productId, unit: 'Case', quantity: 1, discountPct }],
      ...extra,
    });

    const reservedBottles = async () =>
      (await prisma.inventoryBatch.findMany({ where: { productId } })).reduce(
        (s, b) => s + b.reservedBottles,
        0,
      );

    // Hard ceiling still applies to everyone.
    await rep.post('/api/orders').send(orderBody(60)).expect(400);

    // Rep at 25% (> 15% default authority): accepted, but Pending Approval with no reservation.
    const pending = await rep
      .post('/api/orders')
      .send(orderBody(25, { advancePaymentAmount: 100 }))
      .expect(201);
    expect(pending.body.order.status).toBe('Pending Approval');
    expect(pending.body.requiresApproval).toBe(true);
    expect(pending.body.order.stockReserved).toBe(false);
    expect(await reservedBottles()).toBe(0);
    // Advance is deferred until the order is committed.
    expect(await prisma.customerPayment.count()).toBe(0);
    const pendingId = pending.body.order.id as string;

    // Rep cannot approve their own over-limit order.
    await rep
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'Confirmed' })
      .expect(403);

    // Hold → resume by the rep must still be gated (no prior approval / reservation).
    await rep
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'On Hold', reason: 'Awaiting manager' })
      .expect(200);
    await rep
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'Confirmed' })
      .expect(403);

    // Approver confirms from On Hold → stock is reserved (previously skipped).
    await admin
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'Confirmed', reason: 'Approved promo' })
      .expect(200);
    const approved = await admin.get(`/api/orders/${pendingId}`).expect(200);
    expect(approved.body.status).toBe('Confirmed');
    expect(approved.body.stockReserved).toBe(true);
    expect(await reservedBottles()).toBe(24);

    // Once approved, a rep may hold and resume without re-approval.
    await rep
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'On Hold', reason: 'Truck delayed' })
      .expect(200);
    await rep
      .patch(`/api/orders/${pendingId}/status`)
      .send({ status: 'Confirmed' })
      .expect(200);
    expect(await reservedBottles()).toBe(24);

    // A rep confirming an over-limit Draft is diverted to Pending Approval.
    const draft = await rep
      .post('/api/orders')
      .send(orderBody(20, { initialStatus: 'Draft' }))
      .expect(201);
    expect(draft.body.order.status).toBe('Draft');
    const routed = await rep
      .patch(`/api/orders/${draft.body.order.id as string}/status`)
      .send({ status: 'Confirmed' })
      .expect(200);
    expect(routed.body.requiresApproval).toBe(true);
    const routedOrder = await rep
      .get(`/api/orders/${draft.body.order.id as string}`)
      .expect(200);
    expect(routedOrder.body.status).toBe('Pending Approval');

    // Reject/Cancel require a reason.
    await admin
      .patch(`/api/orders/${draft.body.order.id as string}/status`)
      .send({ status: 'Rejected' })
      .expect(400);
    await admin
      .patch(`/api/orders/${draft.body.order.id as string}/status`)
      .send({ status: 'Rejected', reason: 'Margin too low' })
      .expect(200);

    // Within-authority order by a rep confirms directly.
    const normal = await rep.post('/api/orders').send(orderBody(10)).expect(201);
    expect(normal.body.order.status).toBe('Confirmed');
    expect(await reservedBottles()).toBe(48);
  });
});
