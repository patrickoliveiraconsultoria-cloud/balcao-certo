import { Module } from '@nestjs/common';
import { MoneyAccountsModule } from '../money-accounts/money-accounts.module.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';
import { TerminalAuthGuard } from './terminal-auth.guard.js';

@Module({
  imports: [MoneyAccountsModule],
  controllers: [SyncController],
  providers: [SyncService, TerminalAuthGuard],
})
export class SyncModule {}
