import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PacksController } from './packs.controller.js';
import { PacksService } from './packs.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PacksController],
  providers: [PacksService],
})
export class PacksModule {}
