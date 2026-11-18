import { Body, Controller, Get, Param, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { SetCountedItemSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { InventoryCountsService } from './inventory-counts.service.js';

@Controller('inventory-counts')
@UseGuards(JwtAuthGuard)
export class InventoryCountsController {
  constructor(private readonly counts: InventoryCountsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.counts.findAll(user.storeId);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.counts.findOne(user.storeId, id);
  }

  @Post()
  start(@CurrentUser() user: AuthenticatedUser) {
    return this.counts.start(user.storeId, user.sub);
  }

  @Post(':id/items')
  setCountedItem(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = SetCountedItemSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.counts.setCountedItem(user.storeId, id, parsed.data);
  }

  @Post(':id/finish')
  finish(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.counts.finish(user.storeId, id, user.sub);
  }
}
