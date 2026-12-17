import { Body, Controller, Get, Param, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PacksService } from './packs.service.js';

const ApplySchema = z.object({
  packs: z
    .array(z.object({ productId: z.string().uuid(), childProductId: z.string().uuid().nullable(), qty: z.number().nullable() }))
    .optional(),
  doses: z
    .array(z.object({ doseId: z.string().uuid(), bottleId: z.string().uuid(), ml: z.number().positive(), volumeMl: z.number().positive() }))
    .optional(),
  bottles: z.array(z.object({ bottleId: z.string().uuid(), volumeMl: z.number().positive() })).optional(),
});

@Controller('packs')
@UseGuards(JwtAuthGuard)
export class PacksController {
  constructor(private readonly packs: PacksService) {}

  @Get('setup')
  setup(@CurrentUser() user: AuthenticatedUser) {
    return this.packs.setup(user.storeId);
  }

  @Post('apply')
  apply(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = ApplySchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.packs.apply(user.storeId, user.sub, parsed.data);
  }

  @Post(':productId/open')
  open(@CurrentUser() user: AuthenticatedUser, @Param('productId') productId: string) {
    return this.packs.open(user.storeId, user.sub, productId);
  }

  @Get('checks')
  checks(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    const d = Number(days);
    return this.packs.checks(user.storeId, Number.isFinite(d) && d > 0 ? Math.min(d, 365) : 30);
  }

  @Get('pack-report')
  packReport(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    const d = Number(days);
    return this.packs.packReport(user.storeId, Number.isFinite(d) && d > 0 ? Math.min(d, 365) : 30);
  }

  @Get('bottle-report')
  bottleReport(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.packs.bottleReport(user.storeId, from, to);
  }
}
