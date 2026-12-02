import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import * as argon2 from 'argon2';
import { PrismaClient } from '../generated/prisma/client.js';
import { addDaysIso, nowTimestamp, todayIso } from '../common/erp-helpers.js';
import { getPermissionsForRole, type ErpRole } from '../modules/auth/permissions.js';

const DEV_ACCOUNTS: { name: string; email: string; role: ErpRole }[] = [
  { name: 'Dev Admin', email: 'dev-admin@drinkflow.local', role: 'Admin' },
  { name: 'Dev Manager', email: 'dev-manager@drinkflow.local', role: 'Manager' },
  { name: 'Dev Sales Rep', email: 'dev-sales@drinkflow.local', role: 'Sales Staff' },
  {
    name: 'Dev Warehouse Lead',
    email: 'dev-warehouse@drinkflow.local',
    role: 'Warehouse Staff',
  },
  { name: 'Dev Accountant', email: 'dev-accountant@drinkflow.local', role: 'Accountant' },
  { name: 'Dev Route Driver', email: 'dev-driver@drinkflow.local', role: 'Driver' },
];

const DEV_PRODUCTS = [
  {
    sku: 'CC-1500',
    barcode: '4791001001501',
    name: 'Coca-Cola 1.5L PET',
    brand: 'Coca-Cola',
    category: 'Carbonated Soft Drinks',
    variant: '1.5L PET Bottle',
    bottlesPerCase: 12,
    purchasePricePerBottle: 260,
    sellingPricePerBottle: 340,
    wholesalePricePerCase: 3840,
    lowStockThresholdCases: 25,
    brandColor: '#dc2626',
    openingCases: 60,
    expiryDays: 210,
    zone: 'Ambient High-Bay',
  },
  {
    sku: 'CC-330',
    barcode: '4791001000330',
    name: 'Coca-Cola Zero 330ml Can',
    brand: 'Coca-Cola',
    category: 'Carbonated Soft Drinks',
    variant: '330ml Sleek Can',
    bottlesPerCase: 24,
    purchasePricePerBottle: 155,
    sellingPricePerBottle: 220,
    wholesalePricePerCase: 4920,
    lowStockThresholdCases: 20,
    brandColor: '#dc2626',
    openingCases: 45,
    expiryDays: 240,
    zone: 'Chilled Beverage Bay',
  },
  {
    sku: 'FAN-1500',
    barcode: '4791002001501',
    name: 'Fanta Orange 1.5L PET',
    brand: 'Fanta',
    category: 'Carbonated Soft Drinks',
    variant: '1.5L PET Bottle',
    bottlesPerCase: 12,
    purchasePricePerBottle: 255,
    sellingPricePerBottle: 330,
    wholesalePricePerCase: 3720,
    lowStockThresholdCases: 20,
    brandColor: '#ea580c',
    openingCases: 30,
    expiryDays: 14, // Triggers FEFO expiring-soon alert cleanly
    zone: 'Ambient High-Bay',
  },
  {
    sku: 'SPR-500',
    barcode: '4791003000500',
    name: 'Sprite Lemon Lime 500ml',
    brand: 'Sprite',
    category: 'Carbonated Soft Drinks',
    variant: '500ml PET Bottle',
    bottlesPerCase: 24,
    purchasePricePerBottle: 125,
    sellingPricePerBottle: 175,
    wholesalePricePerCase: 3960,
    lowStockThresholdCases: 30,
    brandColor: '#16a34a',
    openingCases: 50,
    expiryDays: 180,
    zone: 'Ambient High-Bay',
  },
  {
    sku: 'AQU-500',
    barcode: '4791004000500',
    name: 'Aquafina Still Water 500ml',
    brand: 'Aquafina',
    category: 'Bottled Water',
    variant: '500ml PET Bottle',
    bottlesPerCase: 24,
    purchasePricePerBottle: 65,
    sellingPricePerBottle: 100,
    wholesalePricePerCase: 2160,
    lowStockThresholdCases: 40,
    brandColor: '#0284c7',
    openingCases: 80,
    expiryDays: 365,
    zone: 'Water & Juice Rack',
  },
  {
    sku: 'EGB-400',
    barcode: '4791005000400',
    name: 'Elephant Ginger Beer 400ml',
    brand: 'Elephant House',
    category: 'Ginger & Craft Sodas',
    variant: '400ml PET Bottle',
    bottlesPerCase: 12,
    purchasePricePerBottle: 180,
    sellingPricePerBottle: 250,
    wholesalePricePerCase: 2820,
    lowStockThresholdCases: 15,
    brandColor: '#ca8a04',
    openingCases: 35,
    expiryDays: 160,
    zone: 'Ambient High-Bay',
  },
  {
    sku: 'RBL-250',
    barcode: '4791006000250',
    name: 'Red Bull Energy Drink 250ml',
    brand: 'Red Bull',
    category: 'Energy & Sports Drinks',
    variant: '250ml Slim Can',
    bottlesPerCase: 24,
    purchasePricePerBottle: 390,
    sellingPricePerBottle: 520,
    wholesalePricePerCase: 11760,
    lowStockThresholdCases: 15,
    brandColor: '#1d4ed8',
    openingCases: 8, // Intentionally below threshold (15) to test Low Stock alert
    expiryDays: 290,
    zone: 'Chilled Beverage Bay',
  },
  {
    sku: 'TWT-500',
    barcode: '4791007000500',
    name: 'Sparkling Lemon Green Tea 500ml',
    brand: 'Twisted Tea',
    category: 'Sparkling Tea',
    variant: '500ml Glass Bottle',
    bottlesPerCase: 12,
    purchasePricePerBottle: 210,
    sellingPricePerBottle: 290,
    wholesalePricePerCase: 3240,
    lowStockThresholdCases: 15,
    brandColor: '#0d9488',
    openingCases: 28,
    expiryDays: 150,
    zone: 'Water & Juice Rack',
  },
];

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run dev seed when NODE_ENV=production.');
  }
  if (process.env.ENABLE_DEV_SEED !== 'true') {
    throw new Error(
      'Set ENABLE_DEV_SEED=true in server/.env before running npm run seed:dev.',
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is missing in environment.');
  }

  const password = process.env.DEV_TEST_PASSWORD ?? 'DevPass123!';
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(databaseUrl),
  });

  try {
    await prisma.$connect();

    // 1. Ensure default system settings
    await prisma.systemSetting.upsert({
      where: { id: 'default' },
      update: {},
      create: {
        id: 'default',
        companyName: 'DrinkFlow Distributors',
        currency: 'LKR',
        warehouseName: 'Central Beverage Hub — Kelaniya',
        warehouseAddress: 'No. 48 Industrial Zone, Kelaniya, Sri Lanka',
        taxId: 'TIN-114982012',
        defaultCreditTermDays: 15,
        fefoEnabled: true,
        blockOverCreditLimit: true,
        lowStockAlertsEnabled: true,
        openingCashBalance: 250000,
        openingBankBalance: 1850000,
      },
    });

    // 2. Upsert 6 dev role users without touching existing production users
    for (const acc of DEV_ACCOUNTS) {
      const permissionsJson = JSON.stringify(getPermissionsForRole(acc.role));
      await prisma.systemUser.upsert({
        where: { email: acc.email },
        update: {
          name: acc.name,
          role: acc.role,
          status: 'Active',
          passwordHash,
          permissionsJson,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
        create: {
          name: acc.name,
          email: acc.email,
          role: acc.role,
          status: 'Active',
          passwordHash,
          lastLogin: 'Seeded dev account',
          permissionsJson,
        },
      });
    }

    // 3. Upsert sample beverage SKUs + initial FEFO batches
    const today = todayIso();
    for (const item of DEV_PRODUCTS) {
      const { openingCases, expiryDays, zone, ...productData } = item;
      const product = await prisma.product.upsert({
        where: { sku: productData.sku },
        update: productData,
        create: { ...productData, active: true },
      });

      const batchCount = await prisma.inventoryBatch.count({
        where: { productId: product.id },
      });
      if (batchCount === 0) {
        const bottles = openingCases * product.bottlesPerCase;
        const batch = await prisma.inventoryBatch.create({
          data: {
            productId: product.id,
            batchNumber: `${product.sku.replaceAll('-', '')}-LOT1`,
            expiryDate: addDaysIso(today, expiryDays),
            receivedDate: today,
            warehouseZone: zone,
            onHandBottles: bottles,
            reservedBottles: 0,
            damagedBottles: 0,
            unitCostPerBottle: product.purchasePricePerBottle,
          },
        });

        await prisma.stockMovement.create({
          data: {
            timestamp: nowTimestamp(),
            productId: product.id,
            batchId: batch.id,
            type: 'PURCHASE_RECEIPT',
            quantityBottles: bottles,
            reference: `DEV-INIT-${product.sku}`,
            note: `Initial dev stock (${openingCases} cases / ${bottles} bottles)`,
            performedBy: 'Dev Seed Script',
          },
        });
      }
    }

    // 4. Upsert Suppliers
    const suppliers = [
      {
        code: 'SUP-001',
        name: 'Ceylon Cold Beverages Ltd',
        category: 'Carbonated & Ginger Drinks',
        contactName: 'Nuwan Jayawardena',
        phone: '+94 11 245 8900',
        email: 'orders@ceyloncold.lk',
        address: 'Ranala Industrial Park, Kaduwela',
        paymentTerms: 'Net 30',
      },
      {
        code: 'SUP-002',
        name: 'Colombo Bottlers & Springs',
        category: 'Bottled Water & Energy',
        contactName: 'Dilani Fernando',
        phone: '+94 11 291 3340',
        email: 'supply@colombobottlers.lk',
        address: 'Biyagama FTZ, Block C',
        paymentTerms: 'Net 15',
      },
    ];
    for (const sup of suppliers) {
      await prisma.supplier.upsert({
        where: { code: sup.code },
        update: sup,
        create: { ...sup, outstandingPayable: 0 },
      });
    }

    // 5. Upsert Customers
    const customers = [
      {
        code: 'CUS-001',
        name: 'Cargills Food City - Galle Rd',
        category: 'Supermarket',
        contactPerson: 'Mahesh Silva',
        phone: '+94 77 451 2200',
        email: 'procurement@cargills-demo.lk',
        billingAddress: 'No. 210 Galle Road, Colombo 03',
        deliveryAddress: 'Receiving Dock B, Colombo 03',
        paymentTerms: 'Net 30',
        creditLimit: 600000,
        customDiscountPct: 2,
      },
      {
        code: 'CUS-002',
        name: 'Lanka Mart Superstore',
        category: 'Distributor',
        contactPerson: 'Tharindu Bandara',
        phone: '+94 77 882 9104',
        email: 'orders@lankamart-demo.lk',
        billingAddress: 'Kandy Road, Kadawatha',
        deliveryAddress: 'Kadawatha Depot',
        paymentTerms: 'Net 15',
        creditLimit: 250000,
        customDiscountPct: 0,
      },
      {
        code: 'CUS-003',
        name: 'Ruhunu Bakers & Cafe',
        category: 'Restaurant / Hotel',
        contactPerson: 'Asela Gunawardena',
        phone: '+94 71 330 4412',
        email: 'accounts@ruhunucafe-demo.lk',
        billingAddress: 'High Level Rd, Nugegoda',
        deliveryAddress: 'High Level Rd, Nugegoda',
        paymentTerms: 'Cash',
        creditLimit: 0,
        customDiscountPct: 0,
      },
    ];
    for (const cust of customers) {
      await prisma.customer.upsert({
        where: { code: cust.code },
        update: cust,
        create: { ...cust, outstandingBalance: 0 },
      });
    }

    // 6. Upsert Driver & Vehicle
    const driver = await prisma.driver.upsert({
      where: { licenseNumber: 'WP-DRV-8821' },
      update: {},
      create: {
        name: 'Saman Perera',
        phone: '+94 77 912 3400',
        licenseNumber: 'WP-DRV-8821',
        status: 'Available',
      },
    });

    await prisma.vehicle.upsert({
      where: { registrationNumber: 'WP LG-4420' },
      update: {},
      create: {
        registrationNumber: 'WP LG-4420',
        model: 'Isuzu Elf Refrigerated Van',
        type: 'Refrigerated Van',
        capacityCases: 250,
        driverId: driver.id,
        status: 'Operational',
        lastServiceDate: addDaysIso(today, -30),
        nextServiceDate: addDaysIso(today, 60),
        mileageKm: 42150,
        monthlyFuelCost: 0,
        monthlyMaintenanceCost: 0,
      },
    });

    console.log('\nDev seed completed successfully:');
    console.log(`- Created/updated ${DEV_ACCOUNTS.length} RBAC test accounts (password: ${password})`);
    for (const acc of DEV_ACCOUNTS) {
      console.log(`  • ${acc.role.padEnd(16)} ${acc.email}`);
    }
    console.log(`- Seeded ${DEV_PRODUCTS.length} beverage SKUs, opening batches, 2 suppliers, 3 customers, 1 driver & 1 vehicle.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
