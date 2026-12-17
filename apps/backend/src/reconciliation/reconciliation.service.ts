import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BankImportResult, CreateExpenseFromLineInput } from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';
import { BEFORE_START_NOTE, EXPECTED_DATE_SQL, improveAcquirerLinks, matchAcquirerReceipt, promotePixSaleLines, resolveBeforeStart } from './acquirer-receipts.js';
import { BankLedgerService } from './bank-ledger.service.js';
import { parseCsvText, parseOfx, parseXlsx, type ParsedBankLine } from './ofx-csv-parser.js';

const MATCH_WINDOW_DAYS = 5;

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
    private readonly ledger: BankLedgerService,
  ) {}

  async import(storeId: string, fileName: string, buffer: Buffer, userId?: string): Promise<BankImportResult> {
    const extension = fileName.split('.').pop()?.toLowerCase();
    // O OFX/CSV que o app da InfinitePay exporta é o relatório de VENDAS (valor
    // bruto de cada venda), não o extrato da conta — importado aqui, cada venda
    // "pagaria" a si mesma e a conferência ficaria falsa.
    if (extension !== 'xlsx' && extension !== 'xls' && /Tipo - Origem|Meio - Bandeira/i.test(buffer.toString('utf-8').slice(0, 20000))) {
      throw new BadRequestException(
        'Esse arquivo é o relatório de vendas da maquininha, não o extrato da conta. Importe-o em Cartão/Pix (adquirente). Aqui vai o extrato da conta onde o dinheiro cai (no app do banco/InfinitePay: Extrato > exportar).',
      );
    }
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
      let skippedCount = 0;

      // Reimportar o mesmo período (outro OFX, ou o CSV/Excel do mesmo extrato,
      // que não traz código da transação) não duplica: em cada dia, cada valor
      // que já está em outra importação conta uma vez e é pulado aqui.
      const dates = [...new Set(parsed.map((p) => p.postedAt))];
      const { rows: existing } = await client.query<{ d: string; amount: string; n: number }>(
        `SELECT b.posted_at::text AS d, b.amount, COUNT(*)::int AS n
         FROM bank_statement_line b JOIN bank_statement_import i ON i.id = b.import_id
         WHERE i.store_id = $1 AND i.id <> $2 AND b.posted_at = ANY($3::date[])
         GROUP BY 1, 2`,
        [storeId, importId, dates],
      );
      const already = new Map(existing.map((e) => [`${e.d}|${Number(e.amount).toFixed(2)}`, e.n]));

      for (const p of parsed) {
        const key = `${p.postedAt}|${p.amount.toFixed(2)}`;
        const left = already.get(key) ?? 0;
        if (left > 0) {
          already.set(key, left - 1);
          skippedCount++;
          continue;
        }
        const { rows: lineRows } = await client.query<{ id: string }>(
          `INSERT INTO bank_statement_line (import_id, posted_at, description, amount, fit_id, status)
           VALUES ($1, $2, $3, $4, $5, 'unmatched')
           RETURNING id`,
          [importId, p.postedAt, p.description, p.amount, p.fitId],
        );
        const lineId = lineRows[0].id;

        if (await this.matchLine(client, storeId, { id: lineId, postedAt: p.postedAt, amount: p.amount, description: p.description })) {
          matchedCount++;
        }
      }

      await client.query('COMMIT');

      await this.audit.log({
        storeId,
        userId,
        entityType: 'bank_statement_import',
        entityId: importId,
        action: 'create',
        after: { fileName, lineCount: parsed.length, matchedCount },
      });

      return { ...(await this.getImport(storeId, importId)), skippedCount };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Tenta conciliar uma linha do extrato sozinha: pagamento já lançado no
   * financeiro, recebimento da maquininha, conta a pagar/receber em aberto
   * (ex.: nota de compra a prazo) ou regra lembrada. Devolve true se casou.
   */
  /**
   * Venda Pix do caixa com o mesmo valor, no dia do extrato (ou no anterior,
   * venda perto da meia-noite), ainda sem entrada no banco e que não veio no
   * relatório da maquininha. A mais perto no tempo primeiro.
   */
  private async matchPixSale(client: PoolClient, storeId: string, lineId: string, postedAt: string, amount: number): Promise<boolean> {
    const { rows } = await client.query<{ id: string }>(
      `SELECT sp.id FROM sale_payment sp
       JOIN sale s ON s.id = sp.sale_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND sp.method = 'pix' AND sp.bank_line_id IS NULL
         AND ABS(COALESCE(sp.gross_amount, sp.amount) - $2) < 0.01
         AND (s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date BETWEEN $3::date - 1 AND $3::date
         AND NOT EXISTS (SELECT 1 FROM acquirer_settlement_line l WHERE l.matched_sale_payment_id = sp.id)
       ORDER BY ABS((s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date - $3::date), s.closed_at
       LIMIT 1
       FOR UPDATE OF sp`,
      [storeId, amount, postedAt],
    );
    if (!rows[0]) return false;
    await client.query(`UPDATE sale_payment SET bank_line_id = $2 WHERE id = $1`, [rows[0].id, lineId]);
    return true;
  }

  private async matchLine(
    client: PoolClient,
    storeId: string,
    l: { id: string; postedAt: string; amount: number; description: string | null },
  ): Promise<boolean> {
    const lineId = l.id;
    const p = l;
    if (p.amount < 0) {
      // Saída: casa com pagamento já registrado no financeiro.
      const absAmount = Math.abs(p.amount);
      const { rows: candidates } = await client.query<{ id: string }>(
        `SELECT ft.id FROM financial_transaction ft
         JOIN account_payable_receivable a ON a.id = ft.account_id
         WHERE a.store_id = $1 AND ft.reconciled_at IS NULL AND ft.reversed_at IS NULL AND ABS(ft.amount - $2) < 0.01
           -- pago pela gaveta/cofre/dono não sai do banco: não serve de par
           AND (ft.money_account_id IS NULL OR EXISTS (SELECT 1 FROM money_account m WHERE m.id = ft.money_account_id AND m.kind = 'bank'))
           AND ft.paid_at::date BETWEEN $3::date - ${MATCH_WINDOW_DAYS} AND $3::date + ${MATCH_WINDOW_DAYS}
         ORDER BY ABS(ft.paid_at::date - $3::date)
         LIMIT 1`,
        [storeId, absAmount, p.postedAt],
      );
      if (candidates[0]) {
        await client.query(`UPDATE financial_transaction SET reconciled_at = now() WHERE id = $1`, [candidates[0].id]);
        await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'payment', matched_transaction_id = $2 WHERE id = $1`, [
          lineId,
          candidates[0].id,
        ]);
        return true;
      }
    } else if (p.amount > 0) {
      // Entrada: confere com o líquido das vendas da maquininha (por venda ou o total do dia).
      const covered = await matchAcquirerReceipt(client, storeId, lineId, p.postedAt, p.amount, false, p.description);
      if (covered > 0) {
        await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'acquirer' WHERE id = $1`, [lineId]);
        return true;
      }
      // Pix pago direto na chave da conta (QR da loja, fora da maquininha):
      // não vem no relatório da maquininha. Confere com a venda Pix do caixa.
      if (await this.matchPixSale(client, storeId, lineId, p.postedAt, p.amount)) {
        await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'pix_sale' WHERE id = $1`, [lineId]);
        return true;
      }
    } else {
      return false;
    }

    // Conta a pagar/receber em aberto com esse valor e vencimento perto: dá baixa sozinha.
    const line = { id: lineId, postedAt: p.postedAt, amount: p.amount, description: p.description };
    const settledId = await this.ledger.settleOpenAccount(client, storeId, line);
    if (settledId) {
      await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'payment', matched_transaction_id = $2 WHERE id = $1`, [
        lineId,
        settledId,
      ]);
      return true;
    }

    // Regra lembrada ("Empréstimo Inteligente" -> Pagamento de empréstimo...).
    const rule = await this.ledger.findRule(client, storeId, p.description, p.amount);
    if (rule) {
      await this.ledger.applyRule(client, storeId, line, rule);
      return true;
    }
    return false;
  }

  /**
   * Procura de novo o par das linhas ainda pendentes (de todos os extratos):
   * a compra/conta pode ter sido lançada depois que o extrato foi importado.
   */
  async rematchPending(storeId: string, importId?: string): Promise<number> {
    const client = await this.pool.connect();
    let matched = 0;
    try {
      await client.query('BEGIN');
      await resolveBeforeStart(client, storeId);
      matched += await improveAcquirerLinks(client, storeId);
      matched += await promotePixSaleLines(client, storeId, importId ?? null);
      const { rows } = await client.query<{ id: string; posted_at: Date; amount: string; description: string | null }>(
        `SELECT b.id, b.posted_at, b.amount, b.description
         FROM bank_statement_line b JOIN bank_statement_import i ON i.id = b.import_id
         WHERE i.store_id = $1 AND b.status = 'unmatched' AND ($2::uuid IS NULL OR i.id = $2)
         ORDER BY b.posted_at
         FOR UPDATE OF b`,
        [storeId, importId ?? null],
      );
      for (const r of rows) {
        const ok = await this.matchLine(client, storeId, {
          id: r.id,
          postedAt: r.posted_at.toISOString().slice(0, 10),
          amount: Number(r.amount),
          description: r.description,
        });
        if (ok) matched++;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return matched;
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
      match_kind: 'payment' | 'acquirer' | 'created' | 'transfer' | 'pix_sale' | null;
      classification_label: string | null;
      acquirer_sales: string;
      acquirer_amount: string | null;
    }>(
      `SELECT b.id, b.posted_at, b.description, b.amount, b.status, b.matched_transaction_id, b.match_kind,
              COALESCE((SELECT COALESCE(
                        c.name,
                        (SELECT 'Compra · ' || sp.name FROM supplier sp WHERE a.counterparty_type = 'supplier' AND sp.id = a.counterparty_id),
                        a.description)
                 FROM financial_transaction ft
                 JOIN account_payable_receivable a ON a.id = ft.account_id
                 LEFT JOIN chart_of_account c ON c.id = a.chart_of_account_id
               WHERE ft.id = b.matched_transaction_id)
              , (SELECT 'Venda Pix no caixa · ' || to_char(s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}', 'DD/MM HH24:MI')
                 FROM sale_payment sp JOIN sale s ON s.id = sp.sale_id
                 WHERE sp.bank_line_id = b.id LIMIT 1)) AS classification_label,
              (SELECT COUNT(*) FROM acquirer_settlement_line l WHERE l.bank_line_id = b.id) AS acquirer_sales,
              (SELECT SUM(l.net_amount) FROM acquirer_settlement_line l WHERE l.bank_line_id = b.id) AS acquirer_amount
       FROM bank_statement_line b WHERE b.import_id = $1 ORDER BY b.posted_at`,
      [importId],
    );

    const lines = lineRows.map((r) => ({
      id: r.id,
      postedAt: r.posted_at.toISOString().slice(0, 10),
      description: r.description,
      amount: Number(r.amount),
      status: r.status as 'matched' | 'unmatched' | 'ignored',
      matchedTransactionId: r.matched_transaction_id,
      matchKind: r.match_kind,
      classificationLabel: r.classification_label,
      acquirerSaleCount: Number(r.acquirer_sales),
    }));

    const dates = lines.map((l) => l.postedAt);
    const unmatchedSystemPayments = await this.findUnmatchedSystemPayments(storeId, dates);
    const matchedCount = lines.filter((l) => l.status === 'matched').length;
    const acquirerRows = lineRows.filter((r) => r.match_kind === 'acquirer');
    const acquirerReceipts = {
      bankLines: acquirerRows.length,
      sales: acquirerRows.reduce((n, r) => n + Number(r.acquirer_sales), 0),
      amount: Math.round(acquirerRows.reduce((n, r) => n + Number(r.amount), 0) * 100) / 100,
    };
    const acquirerPending = await this.findAcquirerPending(storeId, dates, importId);

    return { importId, fileName: importRows[0].file_name, matchedCount, lines, unmatchedSystemPayments, acquirerReceipts, acquirerPending };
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

  /**
   * Vendas da maquininha que deviam ter caído dentro do período do extrato e
   * não apareceram. O extrato baixado no meio do dia termina naquela hora:
   * o que foi vendido depois (ou o depósito que só cai mais tarde) não está
   * no arquivo e não é cobrado — aparece no extrato seguinte.
   */
  private async findAcquirerPending(storeId: string, dates: string[], importId: string) {
    if (dates.length === 0) return [];
    const minDate = dates.reduce((a, b) => (a < b ? a : b));
    const maxDate = dates.reduce((a, b) => (a > b ? a : b));
    const { rows } = await this.pool.query<{
      id: string;
      sale_date: Date;
      sale_time: string | null;
      payment_type: string;
      card_brand: string | null;
      gross_amount: string;
      net_amount: string;
      expected: Date;
    }>(
      `SELECT l.id, l.sale_date, l.sale_time, l.payment_type, l.card_brand, l.gross_amount, l.net_amount, ${EXPECTED_DATE_SQL} AS expected
       FROM acquirer_settlement_line l
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       WHERE i.store_id = $1 AND l.bank_line_id IS NULL
         AND ${EXPECTED_DATE_SQL} BETWEEN $2::date AND $3::date
         AND l.resolution_note IS DISTINCT FROM $5
         AND NOT EXISTS (
           -- arquivo baixado no próprio dia: só vale o que foi vendido até 30 min antes de importar
           SELECT 1 FROM bank_statement_import bi
           WHERE bi.id = $4
             AND ${EXPECTED_DATE_SQL} >= (bi.imported_at AT TIME ZONE '${STORE_TIME_ZONE}')::date
             AND (l.payment_type <> 'pix'
                  OR l.sale_date + (CASE WHEN l.sale_time ~ '^\\d{1,2}[:h]\\d{2}' THEN replace(substring(l.sale_time from '^\\d{1,2}[:h]\\d{2}'), 'h', ':') ELSE '00:00' END)::time
                     > (bi.imported_at AT TIME ZONE '${STORE_TIME_ZONE}') - interval '30 minutes')
         )
       ORDER BY l.sale_date, l.sale_time`,
      [storeId, minDate, maxDate, importId, BEFORE_START_NOTE],
    );
    return rows.map((r) => ({
      lineId: r.id,
      saleDate: r.sale_date.toISOString().slice(0, 10),
      saleTime: r.sale_time,
      paymentType: r.payment_type,
      cardBrand: r.card_brand,
      grossAmount: Number(r.gross_amount),
      netAmount: Number(r.net_amount),
      expectedDate: r.expected.toISOString().slice(0, 10),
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

      await client.query(`UPDATE bank_statement_line SET matched_transaction_id = $1, status = 'matched', match_kind = 'payment' WHERE id = $2`, [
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
