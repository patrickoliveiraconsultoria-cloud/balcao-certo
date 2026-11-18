import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AcquirerReconciliationController } from './acquirer-reconciliation.controller.js';
import { AcquirerReconciliationService } from './acquirer-reconciliation.service.js';
import { ReconciliationController } from './reconciliation.controller.js';
import { ReconciliationService } from './reconciliation.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ReconciliationController, AcquirerReconciliationController],
  providers: [ReconciliationService, AcquirerReconciliationService],
})
export class ReconciliationModule {}
