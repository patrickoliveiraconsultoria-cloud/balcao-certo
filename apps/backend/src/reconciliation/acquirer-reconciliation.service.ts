import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AcquirerMatchCandidate,
  AcquirerSettlementImportResult,
  AcquirerSettlementLine,
  ResolveAcquirerLineInput,
  UnmatchedSalePayment,
} from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';
import { matchAcquirerReceipt } from './acquirer-receipts.js';
import { parseAcquirerSettlementCsv, type ParsedSettlementLine } from './acquirer-settlement-parser.js';

const MATCH_WINDOW_DAYS = 1;
const CARD_METHODS = ['debit', 'credit', 'pix'];

interface SettlementLineRow {
  id: string;
  external_id: string | null;
  sale_date: Date;
  sale_time: string | null;
  card_brand: string | null;
  payment_type: 'debit' | 'credit' | 'pix';
  gross_amount: string;
  net_amount: string;
  deposit_date: Date | null;
  settlement_days: number | null;
  status: 'matched' | 'unmatched' | 'resolved';
  matched_sale_payment_id: string | null;
  resolution_note: string | null;
  received_on: Date | null;
  sp_method: string | null;
  sp_gross: string | null;
  sp_net: string | null;
  sp_amount: string | null;
}

/** Linhas com os dados da venda ligada, para comparar a taxa cobrada com a esperada. */
const LINE_SELECT = `
  SELECT l.*, sp.method AS sp_method, sp.gross_amount AS sp_gross, sp.net_amount AS sp_net, sp.amount AS sp_amount
  FROM acquirer_settlement_line l
  LEFT JOIN sale_payment sp ON sp.id = l.matched_sale_payment_id`;

const round2 = (n: number) => Math.round(n * 100) / 100;

function toLineDto(row: SettlementLineRow): AcquirerSettlementLine {
  const gross = Number(row.gross_amount);
  const net = Number(row.net_amount);
  let feeExpected: number | null = null;
  if (row.matched_sale_payment_id && row.sp_amount != null) {
    const spGross = Number(row.sp_gross ?? row.sp_amount);
    const spNet = Number(row.sp_net ?? row.sp_amount);
    feeExpected = round2(spGross - spNet);
  }
  return {
    id: row.id,
    externalId: row.external_id,
    saleDate: row.sale_date.toISOString().slice(0, 10),
    saleTime: row.sale_time,
    cardBrand: row.card_brand,
    paymentType: row.payment_type,
    grossAmount: gross,
    netAmount: net,
    depositDate: row.deposit_date?.toISOString().slice(0, 10) ?? null,
    settlementDays: row.settlement_days,
    status: row.status,
    matchedSalePaymentId: row.matched_sale_payment_id,
    feeCharged: round2(gross - net),
    feeExpected,
    systemMethod: row.sp_method,
    resolutionNote: row.resolution_note,
    receivedOn: row.received_on?.toISOString().slice(0, 10) ?? null,
  };
}

/** Pagamento do caixa com o que ajuda a reconhecer a venda (hora, quem vendeu, itens). */
const SALE_PAYMENT_SELECT = `
  SELECT sp.id AS sale_payment_id, s.id AS sale_id, s.closed_at, sp.method, sp.card_brand,
         COALESCE(sp.gross_amount, sp.amount) AS amount, u.name AS employee_name,
         (SELECT string_agg(trim(to_char(si.quantity, 'FM999990.##')) || 'x ' || p.name, ', ' ORDER BY si.total DESC)
            FROM sale_item si JOIN product p ON p.id = si.product_id WHERE si.sale_id = s.id) AS items_label
  FROM sale_payment sp
  JOIN sale s ON s.id = sp.sale_id
  LEFT JOIN app_user u ON u.id = s.employee_id`;

interface SalePaymentRow {
  sale_payment_id: string;
  sale_id: string;
  closed_at: Date;
  method: string;
  card_brand: string | null;
  amount: string;
  employee_name: string | null;
  items_label: string | null;
}

function toSalePaymentDto(r: SalePaymentRow): UnmatchedSalePayment {
  const label = r.items_label && r.items_label.length > 140 ? `${r.items_label.slice(0, 137)}...` : r.items_label;
  return {
    salePaymentId: r.sale_payment_id,
    saleId: r.sale_id,
    closedAt: r.closed_at.toISOString(),
    method: r.method,
    cardBrand: r.card_brand,
    amount: Number(r.amount),
    employeeName: r.employee_name,
    itemsLabel: label,
  };
}

@Injectable()
export class AcquirerReconciliationService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async import(storeId: string, fileName: string, buffer: Buffer, userId?: string): Promise<AcquirerSettlementImportResult> {
    const extension = fileName.split('.').pop()?.toLowerCase();
    const text = buffer.toString('utf-8');
    if (extension === 'ofx' || /^\s*OFXHEADER|<OFX>/i.test(text.slice(0, 500))) {
      throw new BadRequestException(
        'Aqui use o arquivo CSV da maquininha: o OFX não traz a bandeira nem se foi débito, crédito ou Pix. (O OFX serve na Conciliação bancária.)',
      );
    }
    if (extension === 'xlsx' || extension === 'xls' || extension === 'pdf') {
      throw new BadRequestException('Envie o relatório da maquininha em CSV (no app da InfinitePay: exportar relatório > CSV).');
    }
    const parsed: ParsedSettlementLine[] = parseAcquirerSettlementCsv(text);
    if (parsed.length === 0) {
      throw new BadRequestException(
        'Não encontrei vendas nesse arquivo. Confira se é o relatório de vendas da maquininha em CSV, com as colunas de data, forma (Pix/Débito/Crédito) e valor.',
      );
    }

    const client = await this.pool.connect();
    let importId: string;
    let matchedCount = 0;
    let skippedCount = 0;
    try {
      await client.query('BEGIN');

      const { rows: importRows } = await client.query<{ id: string }>(
        `INSERT INTO acquirer_settlement_import (store_id, file_name) VALUES ($1, $2) RETURNING id`,
        [storeId, fileName],
      );
      importId = importRows[0].id;

      for (const p of parsed) {
        let carriedReceipt: { bank_line_id: string | null; received_on: Date | null } | null = null;
        // Reimportar o mesmo período não duplica: venda já conferida antes é
        // pulada; a que ficou sem par antes é tentada de novo (pode ter sido
        // corrigida no caixa) e sai da importação antiga.
        if (p.externalId) {
          const { rows: existing } = await client.query<{ id: string; status: string; bank_line_id: string | null; received_on: Date | null }>(
            `SELECT l.id, l.status, l.bank_line_id, l.received_on FROM acquirer_settlement_line l
             JOIN acquirer_settlement_import i ON i.id = l.import_id
             WHERE i.store_id = $1 AND l.external_id = $2 AND i.id <> $3`,
            [storeId, p.externalId, importId],
          );
          if (existing.some((e) => e.status !== 'unmatched')) {
            skippedCount++;
            continue;
          }
          if (existing.length > 0) {
            // Já conferida no extrato do banco: o recebimento continua valendo na linha nova.
            carriedReceipt = existing.find((e) => e.bank_line_id) ?? null;
            await client.query(`DELETE FROM acquirer_settlement_line WHERE id = ANY($1::uuid[])`, [existing.map((e) => e.id)]);
          }
        }

        // Casa contra sale_payment ainda não conciliado, na mesma data (ou
        // ±1 dia, pro caso de a venda ter sido feita perto da meia-noite e o
        // relógio da maquininha registrar no dia seguinte), mesma forma,
        // mesma bandeira e valor bruto batendo com o que o sistema snapshotou.
        const { rows: candidates } = await client.query<{ id: string }>(
          `SELECT sp.id FROM sale_payment sp
           JOIN sale s ON s.id = sp.sale_id
           WHERE s.store_id = $1 AND s.status = 'closed' AND sp.method = $2 AND sp.reconciled_at IS NULL
             AND ($3::text IS NULL OR LOWER(sp.card_brand) = $3)
             AND ABS(COALESCE(sp.gross_amount, sp.amount) - $4) < 0.01
             AND (s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date BETWEEN $5::date - ${MATCH_WINDOW_DAYS} AND $5::date + ${MATCH_WINDOW_DAYS}
           ORDER BY ABS((s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date - $5::date),
                    ABS(EXTRACT(EPOCH FROM ((s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}') - ($5::date + COALESCE($6::time, '12:00'::time)))))
           LIMIT 1`,
          [storeId, p.paymentType, p.cardBrand, p.grossAmount, p.saleDate, p.saleTime],
        );

        let matchedSalePaymentId: string | null = null;
        if (candidates[0]) {
          matchedSalePaymentId = candidates[0].id;
          await client.query(`UPDATE sale_payment SET reconciled_at = now() WHERE id = $1`, [matchedSalePaymentId]);
          matchedCount++;
        }

        await client.query(
          `INSERT INTO acquirer_settlement_line
             (import_id, external_id, sale_date, sale_time, card_brand, payment_type, gross_amount, net_amount, deposit_date, settlement_days, matched_sale_payment_id, status, bank_line_id, received_on)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            importId,
            p.externalId,
            p.saleDate,
            p.saleTime,
            p.cardBrand,
            p.paymentType,
            p.grossAmount,
            p.netAmount,
            p.depositDate,
            p.settlementDays,
            matchedSalePaymentId,
            matchedSalePaymentId ? 'matched' : 'unmatched',
            carriedReceipt?.bank_line_id ?? null,
            carriedReceipt?.received_on ?? null,
          ],
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    await this.rematchBankReceipts(storeId, parsed);

    await this.audit.log({
      storeId,
      userId,
      entityType: 'acquirer_settlement_import',
      entityId: importId,
      action: 'create',
      after: { fileName, lineCount: parsed.length - skippedCount, matchedCount, skippedCount },
    });

    const result = await this.getImport(storeId, importId, parsed);
    return { ...result, skippedCount };
  }

  /**
   * Extrato do banco importado antes do relatório da maquininha: as entradas
   * que ficaram sem origem são conferidas de novo agora que as vendas existem.
   */
  private async rematchBankReceipts(storeId: string, parsed: ParsedSettlementLine[]) {
    const dates = parsed.map((p) => p.depositDate ?? p.saleDate).sort();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string; posted_at: Date; amount: string }>(
        `SELECT b.id, b.posted_at, b.amount FROM bank_statement_line b
         JOIN bank_statement_import i ON i.id = b.import_id
         WHERE i.store_id = $1 AND b.status = 'unmatched' AND b.amount > 0
           AND b.posted_at BETWEEN $2::date - 1 AND $3::date + 6
         ORDER BY b.posted_at, b.amount DESC
         FOR UPDATE OF b`,
        [storeId, dates[0], dates[dates.length - 1]],
      );
      for (const r of rows) {
        const covered = await matchAcquirerReceipt(client, storeId, r.id, r.posted_at.toISOString().slice(0, 10), Number(r.amount));
        if (covered > 0) await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'acquirer' WHERE id = $1`, [r.id]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listImports(storeId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      file_name: string | null;
      imported_at: Date;
      line_count: string;
      matched_count: string;
    }>(
      `SELECT i.id, i.file_name, i.imported_at,
              COUNT(l.id) AS line_count,
              COUNT(l.id) FILTER (WHERE l.status <> 'unmatched') AS matched_count
       FROM acquirer_settlement_import i
       LEFT JOIN acquirer_settlement_line l ON l.import_id = i.id
       WHERE i.store_id = $1
       GROUP BY i.id
       ORDER BY i.imported_at DESC`,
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

  async getImport(storeId: string, importId: string, parsedForRange?: ParsedSettlementLine[]): Promise<AcquirerSettlementImportResult> {
    const { rows: importRows } = await this.pool.query<{ file_name: string | null }>(
      `SELECT i.file_name FROM acquirer_settlement_import i WHERE i.store_id = $1 AND i.id = $2`,
      [storeId, importId],
    );
    if (!importRows[0]) throw new NotFoundException('Importação não encontrada');

    const { rows } = await this.pool.query<SettlementLineRow>(`${LINE_SELECT} WHERE l.import_id = $1 ORDER BY l.sale_date, l.sale_time`, [importId]);
    const lines = rows.map(toLineDto);
    const matchedCount = lines.filter((l) => l.status !== 'unmatched').length;

    // Período coberto pelo arquivo (data/hora local da maquininha). Ao reabrir
    // uma importação antiga, usa as próprias linhas.
    const stamps = (parsedForRange ?? lines).map((l) => `${l.saleDate} ${l.saleTime ?? '12:00'}`).sort();
    const unmatchedSalePayments = stamps.length ? await this.unmatchedSalePayments(storeId, stamps[0], stamps[stamps.length - 1]) : [];

    return { importId, fileName: importRows[0].file_name, matchedCount, skippedCount: 0, lines, unmatchedSalePayments };
  }

  /** Cartão/Pix lançado no caixa dentro do período do arquivo, sem par na maquininha. */
  private async unmatchedSalePayments(storeId: string, from: string, to: string): Promise<UnmatchedSalePayment[]> {
    const { rows } = await this.pool.query<SalePaymentRow>(
      `${SALE_PAYMENT_SELECT}
       WHERE s.store_id = $1 AND s.status = 'closed' AND sp.method = ANY($2::text[]) AND sp.reconciled_at IS NULL
         AND (s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}') BETWEEN $3::timestamp - interval '2 minutes' AND $4::timestamp + interval '2 minutes'
       ORDER BY s.closed_at`,
      [storeId, CARD_METHODS, from, to],
    );
    return rows.map(toSalePaymentDto);
  }

  private async loadLine(client: Pool | PoolClient, storeId: string, lineId: string, lock = false) {
    const { rows } = await client.query<SettlementLineRow>(
      `${LINE_SELECT}
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       WHERE l.id = $1 AND i.store_id = $2${lock ? ' FOR UPDATE OF l' : ''}`,
      [lineId, storeId],
    );
    if (!rows[0]) throw new NotFoundException('Linha da maquininha não encontrada');
    return rows[0];
  }

  /**
   * Vendas do caixa que podem ser essa linha: ainda não conferidas, no dia
   * (±1), de QUALQUER forma de pagamento — o erro mais comum é a atendente
   * ter marcado dinheiro/Pix em vez de cartão. Valor igual primeiro, depois
   * a hora mais próxima.
   */
  async candidates(storeId: string, lineId: string): Promise<AcquirerMatchCandidate[]> {
    const line = await this.loadLine(this.pool, storeId, lineId);
    const saleDate = line.sale_date.toISOString().slice(0, 10);
    const gross = Number(line.gross_amount);
    const { rows } = await this.pool.query<SalePaymentRow & { same_amount: boolean }>(
      `${SALE_PAYMENT_SELECT}
       WHERE s.store_id = $1 AND s.status = 'closed' AND sp.reconciled_at IS NULL AND sp.method <> 'on_account'
         AND (s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date BETWEEN $2::date - 1 AND $2::date + 1
       ORDER BY (ABS(COALESCE(sp.gross_amount, sp.amount) - $3) < 0.01) DESC,
                ABS(EXTRACT(EPOCH FROM ((s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}') - ($2::date + COALESCE($4::time, '12:00'::time))))),
                ABS(COALESCE(sp.gross_amount, sp.amount) - $3)
       LIMIT 15`,
      [storeId, saleDate, gross, line.sale_time],
    );
    return rows.map((r) => ({ ...toSalePaymentDto(r), sameAmount: Math.abs(Number(r.amount) - gross) < 0.01 }));
  }

  /** Liga a linha a uma venda do caixa, ou marca como conferida sem venda (com motivo). */
  async resolve(storeId: string, lineId: string, input: ResolveAcquirerLineInput, userId?: string): Promise<AcquirerSettlementLine> {
    const note = input.note?.trim() || null;
    if (!input.salePaymentId && !note) {
      throw new BadRequestException('Escreva o motivo para marcar como conferida sem venda no caixa.');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const line = await this.loadLine(client, storeId, lineId, true);
      if (line.status !== 'unmatched') throw new BadRequestException('Essa linha já foi conferida. Desfaça antes de mudar.');

      if (input.salePaymentId) {
        const { rows } = await client.query<{ id: string }>(
          `SELECT sp.id FROM sale_payment sp JOIN sale s ON s.id = sp.sale_id
           WHERE sp.id = $1 AND s.store_id = $2 AND sp.reconciled_at IS NULL
           FOR UPDATE OF sp`,
          [input.salePaymentId, storeId],
        );
        if (!rows[0]) throw new BadRequestException('Essa venda não existe ou já foi conferida com outra linha.');
        await client.query(`UPDATE sale_payment SET reconciled_at = now() WHERE id = $1`, [input.salePaymentId]);
        await client.query(
          `UPDATE acquirer_settlement_line
           SET status = 'matched', matched_sale_payment_id = $2, resolution_note = $3, resolved_by = $4, resolved_at = now()
           WHERE id = $1`,
          [lineId, input.salePaymentId, note, userId ?? null],
        );
      } else {
        await client.query(
          `UPDATE acquirer_settlement_line
           SET status = 'resolved', resolution_note = $2, resolved_by = $3, resolved_at = now()
           WHERE id = $1`,
          [lineId, note, userId ?? null],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    await this.audit.log({
      storeId,
      userId,
      entityType: 'acquirer_settlement_line',
      entityId: lineId,
      action: 'update',
      after: { salePaymentId: input.salePaymentId ?? null, note },
    });
    return toLineDto(await this.loadLine(this.pool, storeId, lineId));
  }

  /** Volta a linha para "não encontrada" (ligou à venda errada, por exemplo). */
  async undo(storeId: string, lineId: string, userId?: string): Promise<AcquirerSettlementLine> {
    const client = await this.pool.connect();
    let before: SettlementLineRow;
    try {
      await client.query('BEGIN');
      before = await this.loadLine(client, storeId, lineId, true);
      if (before.status === 'unmatched') throw new BadRequestException('Essa linha já está como não encontrada.');
      if (before.matched_sale_payment_id) {
        await client.query(`UPDATE sale_payment SET reconciled_at = NULL WHERE id = $1`, [before.matched_sale_payment_id]);
      }
      await client.query(
        `UPDATE acquirer_settlement_line
         SET status = 'unmatched', matched_sale_payment_id = NULL, resolution_note = NULL, resolved_by = NULL, resolved_at = NULL
         WHERE id = $1`,
        [lineId],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log({
      storeId,
      userId,
      entityType: 'acquirer_settlement_line',
      entityId: lineId,
      action: 'update',
      before: { status: before.status, salePaymentId: before.matched_sale_payment_id, note: before.resolution_note },
      after: { status: 'unmatched' },
    });
    return toLineDto(await this.loadLine(this.pool, storeId, lineId));
  }
}
