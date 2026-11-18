import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClosingEmailService } from './closing-email.service.js';
import { MailService } from './mail.service.js';
import { NotificationsController } from './notifications.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [MailService, ClosingEmailService],
  exports: [ClosingEmailService],
})
export class NotificationsModule {}
