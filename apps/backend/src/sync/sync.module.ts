import { Module } from '@nestjs/common';
import { MoneyAccountsModule } from '../money-accounts/money-accounts.module.js';
import { UsersModule } from '../users/users.module.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';
import { TerminalAuthGuard } from './terminal-auth.guard.js';

@Module({
  imports: [MoneyAccountsModule, UsersModule],
  controllers: [SyncController],
  providers: [SyncService, TerminalAuthGuard],
})
export class SyncModule {}
