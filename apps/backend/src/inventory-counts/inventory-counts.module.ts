import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryCountsController } from './inventory-counts.controller.js';
import { InventoryCountsService } from './inventory-counts.service.js';

@Module({
  imports: [AuthModule],
  controllers: [InventoryCountsController],
  providers: [InventoryCountsService],
})
export class InventoryCountsModule {}
