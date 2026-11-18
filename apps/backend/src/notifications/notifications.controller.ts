import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ClosingEmailService } from './closing-email.service.js';

/** Configuração do e-mail automático de fechamento de caixa (destinatários, teste, reenvio). */
@Controller('settings/closing-email')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly closingEmail: ClosingEmailService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.closingEmail.getSettings(user.storeId);
  }

  @Put()
  update(@CurrentUser() user: AuthenticatedUser, @Body() body: { recipients?: unknown }) {
    return this.closingEmail.updateRecipients(user.storeId, user.sub, body?.recipients);
  }

  @Post('test')
  test(@CurrentUser() user: AuthenticatedUser) {
    return this.closingEmail.sendTest(user.storeId);
  }

  @Post('retry')
  retry(@CurrentUser() user: AuthenticatedUser) {
    return this.closingEmail.retryFailed(user.storeId);
  }
}
