import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';

describe('App & Security Auth/RBAC (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  async function cleanAuthAndLogs() {
    await prisma.$transaction([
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
    await cleanAuthAndLogs();
  });

  afterAll(async () => {
    await cleanAuthAndLogs();
    await app.close();
  });

  it('GET /api and /api/health are public', async () => {
    await request(app.getHttpServer())
      .get('/api')
      .expect(200)
      .expect({ service: 'DrinkFlow ERP API', status: 'running' });

    const healthRes = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.database).toBe('connected');
  });

  it('rejects unauthenticated access to protected ERP routes with 401', async () => {
    await request(app.getHttpServer()).get('/api/bootstrap').expect(401);
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
  });

  it('enforces initial Admin signup, refresh rotation & replay revocation, invites, RBAC (403), approval, and lockout', async () => {
    const server = app.getHttpServer();

    const setupBefore = await request(server)
      .get('/api/auth/setup-status')
      .expect(200);
    expect(setupBefore.body.needsInitialAdmin).toBe(true);

    // 1. First signup becomes Active Admin and issues HttpOnly cookies
    const adminSignup = await request(server)
      .post('/api/auth/signup')
      .send({
        name: 'Primary Admin',
        email: 'admin@e2e.local',
        password: 'AdminPass123!',
      })
      .expect(201);

    expect(adminSignup.body.authenticated).toBe(true);
    expect(adminSignup.body.user.role).toBe('Admin');
    const cookies1 = adminSignup.headers['set-cookie'] as unknown as string[];
    expect(Array.isArray(cookies1)).toBe(true);

    const setupAfter = await request(server)
      .get('/api/auth/setup-status')
      .expect(200);
    expect(setupAfter.body.needsInitialAdmin).toBe(false);

    // 2. Authenticated bootstrap succeeds and never exposes passwordHash
    const bootRes = await request(server)
      .get('/api/bootstrap')
      .set('Cookie', cookies1)
      .expect(200);
    expect(bootRes.body.settings).toBeDefined();
    expect(bootRes.body.users[0].passwordHash).toBeUndefined();

    // 3. Refresh token rotates and invalidates replayed old token
    const refreshRes = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', cookies1)
      .expect(200);
    const cookies2 = refreshRes.headers['set-cookie'] as unknown as string[];
    expect(Array.isArray(cookies2)).toBe(true);

    await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', cookies1)
      .expect(401);

    // Re-login Admin to continue with fresh agent cookies
    const adminAgent = request.agent(server);
    await adminAgent
      .post('/api/auth/login')
      .send({ email: 'admin@e2e.local', password: 'AdminPass123!' })
      .expect(200);

    // 4. Admin creates custom roles -> creates invite -> user signs up -> RBAC 403 check
    await adminAgent
      .post('/api/admin/roles')
      .send({
        name: 'Route Driver',
        description: 'Field delivery personnel',
        permissions: ['dashboard:view', 'deliveries:read', 'deliveries:write'],
      })
      .expect(201);

    await adminAgent
      .post('/api/admin/roles')
      .send({
        name: 'Finance Clerk',
        description: 'Accounting & expenses',
        permissions: ['dashboard:view', 'accounting:read', 'expenses:read'],
      })
      .expect(201);

    const inviteRes = await adminAgent
      .post('/api/admin/invites')
      .send({ email: 'driver@e2e.local', role: 'Route Driver' })
      .expect(201);
    const inviteCode = inviteRes.body.code as string;
    expect(inviteCode).toMatch(/^DF-/);

    const driverAgent = request.agent(server);
    const driverSignup = await driverAgent
      .post('/api/auth/signup')
      .send({
        name: 'Route Driver',
        email: 'driver@e2e.local',
        password: 'DriverPass123!',
        inviteCode,
      })
      .expect(201);
    expect(driverSignup.body.user.role).toBe('Route Driver');

    // Driver cannot update admin settings or record expenses -> 403
    await driverAgent
      .patch('/api/admin/settings')
      .send({
        companyName: 'Hacked',
        currency: 'LKR',
        warehouseName: 'W1',
        warehouseAddress: 'Addr',
        taxId: '',
        defaultCreditTermDays: 15,
        fefoEnabled: true,
        blockOverCreditLimit: true,
        lowStockAlertsEnabled: true,
        openingCashBalance: 0,
        openingBankBalance: 0,
      })
      .expect(403);

    await driverAgent
      .post('/api/expenses')
      .send({
        date: '2026-12-01',
        category: 'Fuel',
        description: 'Unauthorized expense',
        amount: 500,
        paidTo: 'Station',
        paymentMethod: 'Cash',
      })
      .expect(403);

    // 5. Account locks after 5 consecutive failed logins
    for (let i = 0; i < 5; i += 1) {
      await request(server)
        .post('/api/auth/login')
        .send({ email: 'driver@e2e.local', password: 'WrongPassword1!' })
        .expect(401);
    }
    await request(server)
      .post('/api/auth/login')
      .send({ email: 'driver@e2e.local', password: 'DriverPass123!' })
      .expect(403);

    // 6. Uninvited signup waits in Pending state until Admin approves
    const pendingSignup = await request(server)
      .post('/api/auth/signup')
      .send({
        name: 'Pending Clerk',
        email: 'clerk@e2e.local',
        password: 'ClerkPass123!',
      })
      .expect(201);
    expect(pendingSignup.body.authenticated).toBe(false);
    expect(pendingSignup.body.pendingApproval).toBe(true);

    await request(server)
      .post('/api/auth/login')
      .send({ email: 'clerk@e2e.local', password: 'ClerkPass123!' })
      .expect(403);

    const bootAfter = await adminAgent.get('/api/bootstrap').expect(200);
    const pendingUser = (
      bootAfter.body.users as { id: string; email: string; status: string }[]
    ).find((u) => u.email === 'clerk@e2e.local');
    expect(pendingUser?.status).toBe('Pending');

    await adminAgent
      .post(`/api/admin/users/${pendingUser!.id}/approve`)
      .send({ role: 'Finance Clerk' })
      .expect(200);

    const approvedLogin = await request(server)
      .post('/api/auth/login')
      .send({ email: 'clerk@e2e.local', password: 'ClerkPass123!' })
      .expect(200);
    expect(approvedLogin.body.user.role).toBe('Finance Clerk');

    // 7. Route Driver /api/bootstrap omits Accountant/AP/Payroll data
    const drv2Invite = await adminAgent
      .post('/api/admin/invites')
      .send({ email: 'driver2@e2e.local', role: 'Route Driver' })
      .expect(201);
    const drv2Agent = request.agent(server);
    await drv2Agent
      .post('/api/auth/signup')
      .send({
        name: 'Driver Two',
        email: 'driver2@e2e.local',
        password: 'DriverPass123!',
        inviteCode: drv2Invite.body.code as string,
      })
      .expect(201);
    const drv2Boot = await drv2Agent.get('/api/bootstrap').expect(200);
    expect(drv2Boot.body.expenses).toEqual([]);
    expect(drv2Boot.body.supplierInvoices).toEqual([]);
    expect(drv2Boot.body.invoices).toEqual([]);

    // 8. Sole Admin cannot self-demote or deactivate self (400)
    const adminMe = await adminAgent.get('/api/auth/me').expect(200);
    await adminAgent
      .patch(`/api/admin/users/${adminMe.body.id as string}`)
      .send({ role: 'Finance Clerk', status: 'Active' })
      .expect(400);

    // 9. Temp-password user is blocked (403) until changing password
    await adminAgent
      .post('/api/admin/users')
      .send({
        name: 'Counter Clerk',
        email: 'posclerk@e2e.local',
        password: 'TempPass123!',
        role: 'Route Driver',
        status: 'Active',
      })
      .expect(201);

    const tempAgent = request.agent(server);
    const tempLogin = await tempAgent
      .post('/api/auth/login')
      .send({ email: 'posclerk@e2e.local', password: 'TempPass123!' })
      .expect(200);
    expect(tempLogin.body.user.mustChangePassword).toBe(true);

    await tempAgent.get('/api/bootstrap').expect(403);
    const meBlocked = await tempAgent.get('/api/auth/me').expect(200);
    expect(meBlocked.body.mustChangePassword).toBe(true);

    await tempAgent
      .post('/api/auth/change-password')
      .send({
        currentPassword: 'TempPass123!',
        newPassword: 'UpdatedPos123!',
      })
      .expect(200);

    const bootUnlocked = await tempAgent.get('/api/bootstrap').expect(200);
    expect(bootUnlocked.body.settings).toBeDefined();
  }, 20_000);
});
