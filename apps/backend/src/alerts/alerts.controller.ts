import { Body, Controller, Delete, Get, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AlertsService } from './alerts.service.js';

const KeySchema = z.object({ key: z.string().min(1).max(200) });

@Controller('alerts')
@UseGuards(JwtAuthGuard)
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get('dismissed')
  dismissed(@CurrentUser() user: AuthenticatedUser) {
    return this.alerts.dismissed(user.storeId);
  }

  @Post('dismiss')
  async dismiss(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = KeySchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    await this.alerts.dismiss(user.storeId, user.sub, parsed.data.key);
    return { ok: true };
  }

  @Delete('dismiss')
  async undismiss(@CurrentUser() user: AuthenticatedUser, @Query('key') key: string) {
    await this.alerts.undismiss(user.storeId, key ?? '');
    return { ok: true };
  }

  @Get('open-tabs')
  openTabs(@CurrentUser() user: AuthenticatedUser) {
    return this.alerts.openTabs(user.storeId);
  }
}
