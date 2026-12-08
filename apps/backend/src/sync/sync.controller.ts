import { Body, Controller, Get, Post, Query, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { SyncPullRequestSchema, SyncPushRequestSchema } from '@pata-beer/shared-types';
import type { Request } from 'express';
import { TerminalAuthGuard } from './terminal-auth.guard.js';
import { SyncService } from './sync.service.js';
import { UsersService } from '../users/users.service.js';
import { z } from 'zod';

const TerminalPasswordSchema = z.object({
  userId: z.string().uuid(),
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6),
});

@Controller('sync')
@UseGuards(TerminalAuthGuard)
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly users: UsersService,
  ) {}

  /** Primeiro acesso no caixa: troca a senha provisória (precisa de internet). */
  @Post('change-password')
  changePassword(@Req() req: Request, @Body() body: unknown) {
    const parsed = TerminalPasswordSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException('A senha nova precisa ter pelo menos 6 caracteres.');
    return this.users.changePasswordFromTerminal(req.terminalId!, parsed.data.userId, parsed.data.currentPassword, parsed.data.newPassword);
  }

  @Post('push')
  async push(@Req() req: Request, @Body() body: unknown) {
    const parsed = SyncPushRequestSchema.safeParse({ ...(body as object), terminalId: req.terminalId });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const count = Array.isArray((body as { events?: unknown[] })?.events) ? (body as { events: unknown[] }).events.length : 0;
      await this.sync.recordPush(req.terminalId!, count, `lote recusado: ${issue?.path.join('.')} ${issue?.message}`);
      throw new UnprocessableEntityException(parsed.error.flatten());
    }
    return this.sync.push(parsed.data);
  }

  @Get('pull')
  pull(@Req() req: Request, @Query('since') since: string | undefined) {
    const parsed = SyncPullRequestSchema.safeParse({ terminalId: req.terminalId, since: since || null });
    if (!parsed.success) {
      throw new UnprocessableEntityException(parsed.error.flatten());
    }
    return this.sync.pull(parsed.data);
  }
}
