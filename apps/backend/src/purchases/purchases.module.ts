import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PurchaseImportService } from './purchase-import.service.js';
import { PurchasesController } from './purchases.controller.js';
import { PurchasesService } from './purchases.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PurchasesController],
  providers: [PurchasesService, PurchaseImportService],
})
export class PurchasesModule {}
