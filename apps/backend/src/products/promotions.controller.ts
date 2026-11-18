import { Body, Controller, Delete, Get, Param, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreatePromotionSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PromotionsService } from './promotions.service.js';

@Controller('promotions')
@UseGuards(JwtAuthGuard)
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('includeInactive') includeInactive?: string) {
    return this.promotions.findAll(user.storeId, includeInactive === 'true');
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreatePromotionSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.promotions.create(user.storeId, parsed.data);
  }

  @Delete(':id')
  deactivate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.promotions.deactivate(user.storeId, id);
  }
}
