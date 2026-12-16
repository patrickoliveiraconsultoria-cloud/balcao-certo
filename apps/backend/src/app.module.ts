import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccountsModule } from './accounts/accounts.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BrandingModule } from './branding/branding.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { DatabaseModule } from './database/database.module.js';
import { InventoryCountsModule } from './inventory-counts/inventory-counts.module.js';
import { ProductsModule } from './products/products.module.js';
import { PurchasesModule } from './purchases/purchases.module.js';
import { ReconciliationModule } from './reconciliation/reconciliation.module.js';
import { MoneyAccountsModule } from './money-accounts/money-accounts.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SuppliersModule } from './suppliers/suppliers.module.js';
import { SyncModule } from './sync/sync.module.js';
import { TerminalsModule } from './terminals/terminals.module.js';
import { UsersModule } from './users/users.module.js';

import { PacksModule } from './packs/packs.module.js';
import { LossesModule } from './losses/losses.module.js';
import { AlertsModule } from './alerts/alerts.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AuditModule,
    AuthModule,
    ProductsModule,
    TerminalsModule,
    UsersModule,
    DashboardModule,
    BrandingModule,
    SyncModule,
    SuppliersModule,
    PurchasesModule,
    AccountsModule,
    ReportsModule,
    CustomersModule,
    InventoryCountsModule,
    ReconciliationModule,
    NotificationsModule,
    MoneyAccountsModule,
    PacksModule,
    LossesModule,
    AlertsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
