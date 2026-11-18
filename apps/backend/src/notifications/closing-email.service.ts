import { BadRequestException, Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import {
  type ClosingEmailData,
  closingEmailHtml,
  closingEmailSubject,
  closingEmailText,
} from './closing-email.template.js';
import { MailService } from './mail.service.js';

const POLL_MS = 60_000;
const MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Envio automático de cada fechamento de caixa por e-mail. Roda fora da
 * sincronização: a cada minuto pega os fechamentos ainda não enviados
 * (cash_closing.email_sent_at nulo), monta o e-mail e marca como enviado.
 * Falha de SMTP só incrementa email_attempts (até MAX_ATTEMPTS) e guarda o
 * erro — nunca trava o sync do PDV nem perde o fechamento.
 */
@Injectable()
export class ClosingEmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClosingEmailService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (!this.mail.isConfigured()) {
      this.logger.warn('SMTP não configurado — envio automático de fechamento por e-mail desligado.');
    }
    this.timer = setInterval(() => void this.processPending(), POLL_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async getSettings(storeId: string) {
    const { rows } = await this.pool.query<{ emails: string[] }>(
      `SELECT closing_report_emails AS emails FROM store WHERE id = $1`,
      [storeId],
    );
    const { rows: failed } = await this.pool.query<{ count: string; last_error: string | null }>(
      `SELECT count(*) AS count, (array_agg(email_error ORDER BY created_at DESC))[1] AS last_error
       FROM cash_closing WHERE store_id = $1 AND email_sent_at IS NULL AND email_attempts >= $2`,
      [storeId, MAX_ATTEMPTS],
    );
    return {
      recipients: rows[0]?.emails ?? [],
      smtpConfigured: this.mail.isConfigured(),
      failedCount: Number(failed[0]?.count ?? 0),
      lastError: failed[0]?.last_error ?? null,
    };
  }

  async updateRecipients(storeId: string, userId: string, recipients: unknown) {
    if (!Array.isArray(recipients)) throw new BadRequestException('Informe a lista de e-mails.');
    const clean = [...new Set(recipients.map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
    const invalid = clean.filter((r) => !EMAIL_RE.test(r));
    if (invalid.length) throw new BadRequestException(`E-mail inválido: ${invalid.join(', ')}`);
    if (clean.length > 10) throw new BadRequestException('No máximo 10 destinatários.');

    const before = await this.getSettings(storeId);
    await this.pool.query(`UPDATE store SET closing_report_emails = $2 WHERE id = $1`, [storeId, clean]);
    await this.audit.log({
      storeId,
      userId,
      entityType: 'store_closing_email',
      entityId: storeId,
      action: 'update',
      before: before.recipients,
      after: clean,
    });
    return this.getSettings(storeId);
  }

  /** E-mail de teste pros destinatários atuais — confirma SMTP + endereços antes do primeiro fechamento real. */
  async sendTest(storeId: string) {
    const { recipients } = await this.getSettings(storeId);
    if (recipients.length === 0) throw new BadRequestException('Cadastre pelo menos um destinatário antes do teste.');
    try {
      await this.mail.send({
        to: recipients,
        subject: 'Teste — e-mail de fechamento de caixa',
        text: 'Se você recebeu esta mensagem, o envio automático dos fechamentos de caixa está funcionando.',
        html: '<p>Se você recebeu esta mensagem, o envio automático dos fechamentos de caixa está funcionando.</p>',
      });
    } catch (err) {
      throw new BadRequestException(`Falha ao enviar: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { sentTo: recipients };
  }

  /** Reabre fechamentos que esgotaram as tentativas (ex.: depois de corrigir a senha SMTP). */
  async retryFailed(storeId: string) {
    const { rowCount } = await this.pool.query(
      `UPDATE cash_closing SET email_attempts = 0, email_error = NULL
       WHERE store_id = $1 AND email_sent_at IS NULL AND email_attempts >= $2`,
      [storeId, MAX_ATTEMPTS],
    );
    void this.processPending();
    return { requeued: rowCount ?? 0 };
  }

  async processPending() {
    if (this.running || !this.mail.isConfigured()) return;
    this.running = true;
    try {
      const { rows } = await this.pool.query<{ id: string; emails: string[] }>(
        `SELECT cc.id, s.closing_report_emails AS emails
         FROM cash_closing cc JOIN store s ON s.id = cc.store_id
         WHERE cc.email_sent_at IS NULL AND cc.email_attempts < $1 AND cardinality(s.closing_report_emails) > 0
         ORDER BY cc.created_at LIMIT 20`,
        [MAX_ATTEMPTS],
      );
      for (const row of rows) {
        try {
          const data = await this.load(row.id);
          await this.mail.send({
            to: row.emails,
            subject: closingEmailSubject(data),
            text: closingEmailText(data),
            html: closingEmailHtml(data),
          });
          await this.pool.query(`UPDATE cash_closing SET email_sent_at = now(), email_error = NULL WHERE id = $1`, [row.id]);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.error(`Falha ao enviar fechamento ${row.id}: ${message}`);
          await this.pool.query(
            `UPDATE cash_closing SET email_attempts = email_attempts + 1, email_error = $2 WHERE id = $1`,
            [row.id, message.slice(0, 500)],
          );
        }
      }
    } catch (err) {
      this.logger.error(`Fila de e-mail de fechamento: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.running = false;
    }
  }

  private async load(closingId: string): Promise<ClosingEmailData> {
    const { rows } = await this.pool.query<{
      store_id: string;
      terminal_id: string;
      store_name: string;
      terminal_label: string;
      closed_by: string | null;
      opened_by: string | null;
      opened_at: Date | null;
      opening_amount: string | null;
      period_start: Date;
      period_end: Date;
      created_at: Date;
      note: string | null;
    }>(
      `SELECT cc.store_id, cc.terminal_id, s.name AS store_name, t.label AS terminal_label,
              u.name AS closed_by, ou.name AS opened_by, co.opened_at,
              COALESCE(cc.opening_amount, co.amount) AS opening_amount,
              cc.period_start, cc.period_end, cc.created_at, cc.note
       FROM cash_closing cc
       JOIN store s ON s.id = cc.store_id
       JOIN terminal t ON t.id = cc.terminal_id
       LEFT JOIN app_user u ON u.id = cc.employee_id
       LEFT JOIN cash_opening co ON co.id = cc.opening_id
       LEFT JOIN app_user ou ON ou.id = co.employee_id
       WHERE cc.id = $1`,
      [closingId],
    );
    const c = rows[0];
    if (!c) throw new Error('Fechamento não encontrado');

    const { rows: lines } = await this.pool.query<{
      method: string;
      card_brand: string | null;
      expected_amount: string;
      counted_amount: string;
      difference: string;
    }>(
      `SELECT method, card_brand, expected_amount, counted_amount, difference
       FROM cash_closing_line WHERE cash_closing_id = $1 ORDER BY method, card_brand`,
      [closingId],
    );

    const { rows: movements } = await this.pool.query<{
      type: 'deposit' | 'withdrawal';
      amount: string;
      description: string | null;
      created_at: Date;
      employee_name: string | null;
    }>(
      `SELECT m.type, m.amount, m.description, m.created_at, u.name AS employee_name
       FROM cash_movement m LEFT JOIN app_user u ON u.id = m.employee_id
       WHERE m.terminal_id = $1 AND m.created_at > $2 AND m.created_at <= $3
       ORDER BY m.created_at`,
      [c.terminal_id, c.period_start, c.period_end],
    );

    return {
      storeName: c.store_name,
      terminalLabel: c.terminal_label,
      openedBy: c.opened_by,
      openedAt: c.opened_at,
      openingAmount: c.opening_amount != null ? Number(c.opening_amount) : null,
      closedBy: c.closed_by,
      periodStart: c.period_start,
      closedAt: c.created_at,
      note: c.note,
      lines: lines.map((l) => ({
        method: l.method,
        cardBrand: l.card_brand,
        expectedAmount: Number(l.expected_amount),
        countedAmount: Number(l.counted_amount),
        difference: Number(l.difference),
      })),
      movements: movements.map((m) => ({
        type: m.type,
        amount: Number(m.amount),
        description: m.description,
        createdAt: m.created_at,
        employeeName: m.employee_name,
      })),
    };
  }
}
