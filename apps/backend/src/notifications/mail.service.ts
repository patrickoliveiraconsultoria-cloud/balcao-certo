import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Envio de e-mail via SMTP. Credenciais só no .env do backend:
 *   SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER, SMTP_PASS
 *   MAIL_FROM (opcional; padrão = SMTP_USER)
 * Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=465 e uma "senha de app"
 * (Conta Google > Segurança > Senhas de app) — nunca a senha normal.
 * Sem essas variáveis o envio fica desligado, sem quebrar nada.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  isConfigured() {
    return Boolean(this.config.get('SMTP_HOST') && this.config.get('SMTP_USER') && this.config.get('SMTP_PASS'));
  }

  private getTransporter(): Transporter {
    if (!this.isConfigured()) {
      throw new Error('E-mail não configurado: defina SMTP_HOST, SMTP_USER e SMTP_PASS no .env do backend.');
    }
    if (!this.transporter) {
      const port = Number(this.config.get('SMTP_PORT') ?? 465);
      this.transporter = nodemailer.createTransport({
        host: this.config.get<string>('SMTP_HOST'),
        port,
        secure: port === 465,
        auth: { user: this.config.get<string>('SMTP_USER'), pass: this.config.get<string>('SMTP_PASS') },
      });
    }
    return this.transporter;
  }

  async send(params: { to: string[]; subject: string; text: string; html: string }) {
    const from = this.config.get<string>('MAIL_FROM') ?? this.config.get<string>('SMTP_USER');
    const info = await this.getTransporter().sendMail({ from, ...params });
    this.logger.log(`E-mail enviado (${info.messageId}) para ${params.to.length} destinatário(s)`);
    return info;
  }
}
