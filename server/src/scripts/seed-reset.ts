import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset database when NODE_ENV=production.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is missing in environment.');
  }

  const includeAllUsers = process.argv.includes('--all-users');
  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(databaseUrl),
  });

  try {
    await prisma.$connect();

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
      prisma.activityLog.deleteMany(),
      prisma.documentSequence.deleteMany(),
      prisma.userInvite.deleteMany(),
      ...(includeAllUsers
        ? [
            prisma.refreshSession.deleteMany(),
            prisma.systemUser.deleteMany(),
            prisma.role.deleteMany(),
          ]
        : [
            prisma.systemUser.deleteMany({
              where: { email: { endsWith: '@drinkflow.local' } },
            }),
          ]),
    ]);

    console.log(
      includeAllUsers
        ? 'Database reset complete: all ERP business records and all users cleared.'
        : 'Dev reset complete: cleared test business records and @drinkflow.local dev accounts (kept real accounts).',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('Reset failed:', err);
  process.exit(1);
});
