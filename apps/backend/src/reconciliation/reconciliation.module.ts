import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MoneyAccountsModule } from '../money-accounts/money-accounts.module.js';
import { AcquirerReconciliationController } from './acquirer-reconciliation.controller.js';
import { AcquirerReconciliationService } from './acquirer-reconciliation.service.js';
import { ReconciliationController } from './reconciliation.controller.js';
import { BankLedgerService } from './bank-ledger.service.js';
import { ReconciliationService } from './reconciliation.service.js';

@Module({
  imports: [AuthModule, AccountsModule, MoneyAccountsModule],
  controllers: [ReconciliationController, AcquirerReconciliationController],
  providers: [ReconciliationService, AcquirerReconciliationService, BankLedgerService],
})
export class ReconciliationModule {}
