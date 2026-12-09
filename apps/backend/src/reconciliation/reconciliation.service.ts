import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BankImportResult, CreateExpenseFromLineInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { parseCsvText, parseOfx, parseXlsx, type ParsedBankLine } from './ofx-csv-parser.js';

const MATCH_WINDOW_DAYS = 3;

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async import(storeId: string, fileName: string, buffer: Buffer, userId?: string): Promise<BankImportResult> {
    const extension = fileName.split('.').pop()?.toLowerCase();
    const parsed: ParsedBankLine[] =
      extension === 'ofx' ? parseOfx(buffer.toString('utf-8')) : extension === 'csv' ? parseCsvText(buffer.toString('utf-8')) : parseXlsx(buffer);
    if (parsed.length === 0) {
      const head = buffer.toString('utf-8').slice(0, 300).toLowerCase();
      if (extension === 'csv' && head.includes('bandeira')) {
        throw new BadRequestException('Esse é o relatório da maquininha: importe no botão Cartão/Pix (adquirente), não no Extrato bancário.');
      }
      throw new BadRequestException('Não foi possível reconhecer nenhuma transação nesse arquivo. Envie o extrato do banco em OFX, CSV ou Excel.');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: importRows } = await client.query<{ id: string }>(
        `INSERT INTO bank_statement_import (store_id, file_name) VALUES ($1, $2) RETURNING id`,
        [storeId, fileName],
      );
      const importId = importRows[0].id;

      let matchedCount = 0;
      const lines: BankImportResult['lines'] = [];

      for (const p of parsed) {
        let matchedTransactionId: string | null = null;

        // Só casa saída (pagamento) — entrada no extrato não corresponde a conta a pagar.
        if (p.amount < 0) {
          const absAmount = Math.abs(p.amount);
          const { rows: candidates } = await client.query<{ id: string }>(
            `SELECT ft.id FROM financial_transaction ft
             JOIN account_payable_receivable a ON a.id = ft.account_id
             WHERE a.store_id = $1 AND ft.reconciled_at IS NULL AND ABS(ft.amount - $2) < 0.01
               AND ft.paid_at::date BETWEEN $3::date - ${MATCH_WINDOW_DAYS} AND $3::date + ${MATCH_WINDOW_DAYS}
             ORDER BY ABS(ft.paid_at::date - $3::date)
             LIMIT 1`,
            [storeId, absAmount, p.postedAt],
          );
          if (candidates[0]) {
            matchedTransactionId = candidates[0].id;
            await client.query(`UPDATE financial_transaction SET reconciled_at = now() WHERE id = $1`, [matchedTransactionId]);
            matchedCount++;
          }
        }

        const { rows: lineRows } = await client.query<{ id: string }>(
          `INSERT INTO bank_statement_line (import_id, posted_at, description, amount, fit_id, matched_transaction_id, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [importId, p.postedAt, p.description, p.amount, p.fitId, matchedTransactionId, matchedTransactionId ? 'matched' : 'unmatched'],
        );

        lines.push({
          id: lineRows[0].id,
          postedAt: p.postedAt,
          description: p.description,
          amount: p.amount,
          status: matchedTransactionId ? 'matched' : 'unmatched',
          matchedTransactionId,
        });
      }

      await client.query('COMMIT');

      const unmatchedSystemPayments = await this.findUnmatchedSystemPayments(
        storeId,
        parsed.map((p) => p.postedAt),
      );

      await this.audit.log({
        storeId,
        userId,
        entityType: 'bank_statement_import',
        entityId: importId,
        action: 'create',
        after: { fileName, lineCount: lines.length, matchedCount },
      });

      return { importId, fileName, matchedCount, lines, unmatchedSystemPayments };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getImport(storeId: string, importId: string): Promise<BankImportResult> {
    const { rows: importRows } = await this.pool.query<{ id: string; file_name: string | null }>(
      `SELECT id, file_name FROM bank_statement_import WHERE store_id = $1 AND id = $2`,
      [storeId, importId],
    );
    if (!importRows[0]) throw new NotFoundException('Importação não encontrada');

    const { rows: lineRows } = await this.pool.query<{
      id: string;
      posted_at: Date;
      description: string | null;
      amount: string;
      status: string;
      matched_transaction_id: string | null;
    }>(
      `SELECT id, posted_at, description, amount, status, matched_transaction_id
       FROM bank_statement_line WHERE import_id = $1 ORDER BY posted_at`,
      [importId],
    );

    const lines = lineRows.map((r) => ({
      id: r.id,
      postedAt: r.posted_at.toISOString().slice(0, 10),
      description: r.description,
      amount: Number(r.amount),
      status: r.status as 'matched' | 'unmatched' | 'ignored',
      matchedTransactionId: r.matched_transaction_id,
    }));

    const unmatchedSystemPayments = await this.findUnmatchedSystemPayments(storeId, lines.map((l) => l.postedAt));
    const matchedCount = lines.filter((l) => l.status === 'matched').length;

    return { importId, fileName: importRows[0].file_name, matchedCount, lines, unmatchedSystemPayments };
  }

  async listImports(storeId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      file_name: string | null;
      imported_at: Date;
      line_count: string;
      matched_count: string;
    }>(
      `SELECT bsi.id, bsi.file_name, bsi.imported_at,
              COUNT(bsl.id) AS line_count,
              COUNT(bsl.id) FILTER (WHERE bsl.status = 'matched') AS matched_count
       FROM bank_statement_import bsi
       LEFT JOIN bank_statement_line bsl ON bsl.import_id = bsi.id
       WHERE bsi.store_id = $1
       GROUP BY bsi.id
       ORDER BY bsi.imported_at DESC`,
      [storeId],
    );
    return rows.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      importedAt: r.imported_at.toISOString(),
      lineCount: Number(r.line_count),
      matchedCount: Number(r.matched_count),
    }));
  }

  private async findUnmatchedSystemPayments(storeId: string, dates: string[]) {
    if (dates.length === 0) return [];
    const minDate = dates.reduce((a, b) => (a < b ? a : b));
    const maxDate = dates.reduce((a, b) => (a > b ? a : b));

    const { rows } = await this.pool.query<{
      transaction_id: string;
      paid_at: Date;
      amount: string;
      method: string | null;
      dre_category: string;
      counterparty_name: string | null;
    }>(
      `SELECT ft.id AS transaction_id, ft.paid_at, ft.amount, ft.method, a.dre_category,
              CASE a.counterparty_type
                WHEN 'supplier' THEN (SELECT name FROM supplier WHERE id = a.counterparty_id)
                WHEN 'customer' THEN (SELECT name FROM customer WHERE id = a.counterparty_id)
                ELSE NULL
              END AS counterparty_name
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       WHERE a.store_id = $1 AND ft.reconciled_at IS NULL AND ft.paid_at::date BETWEEN $2::date AND $3::date
       ORDER BY ft.paid_at DESC`,
      [storeId, minDate, maxDate],
    );

    return rows.map((r) => ({
      transactionId: r.transaction_id,
      paidAt: r.paid_at.toISOString(),
      amount: Number(r.amount),
      method: r.method,
      counterpartyName: r.counterparty_name,
      dreCategory: r.dre_category,
    }));
  }

  /** Linha do extrato sem par no sistema — cria a despesa (já paga, já conciliada) direto a partir dela. */
  async createExpenseFromLine(storeId: string, lineId: string, dto: CreateExpenseFromLineInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: lineRows } = await client.query<{
        id: string;
        posted_at: Date;
        description: string | null;
        amount: string;
        status: string;
      }>(
        `SELECT bsl.id, bsl.posted_at, bsl.description, bsl.amount, bsl.status
         FROM bank_statement_line bsl
         JOIN bank_statement_import bsi ON bsi.id = bsl.import_id
         WHERE bsl.id = $1 AND bsi.store_id = $2
         FOR UPDATE`,
        [lineId, storeId],
      );
      if (!lineRows[0]) throw new NotFoundException('Linha do extrato não encontrada');
      if (lineRows[0].status === 'matched') throw new BadRequestException('Essa linha já está conciliada.');

      const amount = Math.abs(Number(lineRows[0].amount));
      const postedAt = lineRows[0].posted_at.toISOString().slice(0, 10);

      const { rows: accountRows } = await client.query<{ id: string }>(
        `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, paid_amount, status, dre_category, origin_reference)
         VALUES ($1, 'payable', $2, $3, $4, $5, $5, 'paid', $6, $7)
         RETURNING id`,
        [storeId, dto.counterpartyType, dto.counterpartyId ?? null, postedAt, amount, dto.dreCategory, `bank_line:${lineId}`],
      );

      const { rows: txRows } = await client.query<{ id: string }>(
        `INSERT INTO financial_transaction (account_id, amount, paid_at, method, reconciled_at)
         VALUES ($1, $2, $3, $4, now())
         RETURNING id`,
        [accountRows[0].id, amount, postedAt, dto.method ?? null],
      );

      await client.query(`UPDATE bank_statement_line SET matched_transaction_id = $1, status = 'matched' WHERE id = $2`, [
        txRows[0].id,
        lineId,
      ]);

      await client.query('COMMIT');

      await this.audit.log({
        storeId,
        userId,
        entityType: 'account_payable_receivable',
        entityId: accountRows[0].id,
        action: 'create',
        after: { amount, dueDate: postedAt, dreCategory: dto.dreCategory, originReference: `bank_line:${lineId}` },
      });

      return { accountId: accountRows[0].id, transactionId: txRows[0].id };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
