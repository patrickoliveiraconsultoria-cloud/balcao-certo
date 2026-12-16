import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { LossesService } from './losses.service.js';

const LossSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().positive(),
  reason: z.string().trim().min(1).max(60),
  note: z.string().max(300).optional(),
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;

@Controller('losses')
@UseGuards(JwtAuthGuard)
export class LossesController {
  constructor(private readonly losses: LossesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    const today = new Date().toISOString().slice(0, 10);
    const f = from && DAY.test(from) ? from : `${today.slice(0, 7)}-01`;
    const t = to && DAY.test(to) ? to : today;
    return this.losses.list(user.storeId, f, t);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = LossSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.losses.create(user.storeId, user.sub, parsed.data);
  }

  @Post(':id/undo')
  undo(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.losses.undo(user.storeId, user.sub, id);
  }
}
