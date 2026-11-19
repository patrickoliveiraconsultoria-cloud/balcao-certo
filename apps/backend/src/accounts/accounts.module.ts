import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MoneyAccountsModule } from '../money-accounts/money-accounts.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';
import { AcquirersController } from './acquirers.controller.js';
import { AcquirersService } from './acquirers.service.js';
import { ChartOfAccountsController } from './chart-of-accounts.controller.js';
import { ChartOfAccountsService } from './chart-of-accounts.service.js';
import { RecurringExpensesController } from './recurring-expenses.controller.js';
import { RecurringExpensesService } from './recurring-expenses.service.js';

@Module({
  imports: [AuthModule, MoneyAccountsModule],
  controllers: [AccountsController, RecurringExpensesController, ChartOfAccountsController, AcquirersController],
  providers: [AccountsService, RecurringExpensesService, ChartOfAccountsService, AcquirersService],
  exports: [AccountsService],
})
export class AccountsModule {}
