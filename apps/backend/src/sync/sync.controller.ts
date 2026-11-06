import { Body, Controller, Get, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { SyncPullRequestSchema, SyncPushRequestSchema } from '@pata-beer/shared-types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { SyncService } from './sync.service.js';

@Controller('sync')
@UseGuards(JwtAuthGuard)
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('push')
  push(@Body() body: unknown) {
    const parsed = SyncPushRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new UnprocessableEntityException(parsed.error.flatten());
    }
    return this.sync.push(parsed.data);
  }

  @Get('pull')
  pull(@Query('terminalId') terminalId: string, @Query('since') since: string | null) {
    const parsed = SyncPullRequestSchema.safeParse({ terminalId, since: since ?? null });
    if (!parsed.success) {
      throw new UnprocessableEntityException(parsed.error.flatten());
    }
    return this.sync.pull(parsed.data);
  }
}
