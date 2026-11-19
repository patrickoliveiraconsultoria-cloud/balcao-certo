import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BarcodeLookupService } from './barcode-lookup.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { ImportService } from './import.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './promotions.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ProductsController, CategoriesController, PromotionsController],
  providers: [ProductsService, CategoriesService, ImportService, PromotionsService, BarcodeLookupService],
  exports: [ProductsService],
})
export class ProductsModule {}
