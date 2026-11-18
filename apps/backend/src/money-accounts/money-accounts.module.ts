import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MoneyAccountsController } from './money-accounts.controller.js';
import { MoneyAccountsService } from './money-accounts.service.js';

@Module({
  imports: [AuthModule],
  controllers: [MoneyAccountsController],
  providers: [MoneyAccountsService],
  exports: [MoneyAccountsService],
})
export class MoneyAccountsModule {}
