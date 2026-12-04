import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { validateEnv } from './config/env.config.js';
import { PrismaModule } from './database/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JwtAuthGuard, PermissionsGuard } from './modules/auth/auth.guards.js';
import { BootstrapModule } from './modules/bootstrap/bootstrap.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { PurchasesModule } from './modules/purchases/purchases.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { InvoicesModule } from './modules/invoices/invoices.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { DeliveriesModule } from './modules/deliveries/deliveries.module.js';
import { VehiclesModule } from './modules/vehicles/vehicles.module.js';
import { ReturnsModule } from './modules/returns/returns.module.js';
import { ExpensesModule } from './modules/expenses/expenses.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { PosModule } from './modules/pos/pos.module.js';
import { RouteTripsModule } from './modules/route-trips/route-trips.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    HealthModule,
    BootstrapModule,
    ProductsModule,
    InventoryModule,
    PurchasesModule,
    CustomersModule,
    OrdersModule,
    InvoicesModule,
    PaymentsModule,
    DeliveriesModule,
    VehiclesModule,
    ReturnsModule,
    ExpensesModule,
    AdminModule,
    PosModule,
    RouteTripsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
