import { Module } from '@nestjs/common';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';
import { TerminalAuthGuard } from './terminal-auth.guard.js';

@Module({
  controllers: [SyncController],
  providers: [SyncService, TerminalAuthGuard],
})
export class SyncModule {}
