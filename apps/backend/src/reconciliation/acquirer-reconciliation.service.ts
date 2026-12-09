import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AcquirerSettlementImportResult, AcquirerSettlementLine } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { parseAcquirerSettlementCsv, type ParsedSettlementLine } from './acquirer-settlement-parser.js';

const MATCH_WINDOW_DAYS = 1;

interface SettlementLineRow {
  id: string;
  external_id: string | null;
  sale_date: Date;
  sale_time: string | null;
  card_brand: string | null;
  payment_type: 'debit' | 'credit';
  gross_amount: string;
  net_amount: string;
  deposit_date: Date | null;
  settlement_days: number | null;
  status: 'matched' | 'unmatched';
  matched_sale_payment_id: string | null;
}

function toLineDto(row: SettlementLineRow): AcquirerSettlementLine {
  return {
    id: row.id,
    externalId: row.external_id,
    saleDate: row.sale_date.toISOString().slice(0, 10),
    saleTime: row.sale_time,
    cardBrand: row.card_brand,
    paymentType: row.payment_type,
    grossAmount: Number(row.gross_amount),
    netAmount: Number(row.net_amount),
    depositDate: row.deposit_date?.toISOString().slice(0, 10) ?? null,
    settlementDays: row.settlement_days,
    status: row.status,
    matchedSalePaymentId: row.matched_sale_payment_id,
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
    try {
      await client.query('BEGIN');

      const { rows: importRows } = await client.query<{ id: string }>(
        `INSERT INTO acquirer_settlement_import (store_id, file_name) VALUES ($1, $2) RETURNING id`,
        [storeId, fileName],
      );
      const importId = importRows[0].id;

      let matchedCount = 0;
      const lines: AcquirerSettlementLine[] = [];

      for (const p of parsed) {
        // Casa contra sale_payment ainda não conciliado, na mesma data (ou
        // ±1 dia, pro caso de a venda ter sido feita perto da meia-noite e o
        // relógio da maquininha registrar no dia seguinte), mesma forma,
        // mesma bandeira e valor bruto batendo com o que o sistema snapshotou.
        const { rows: candidates } = await client.query<{ id: string }>(
          `SELECT sp.id FROM sale_payment sp
           JOIN sale s ON s.id = sp.sale_id
           WHERE s.store_id = $1 AND sp.method = $2 AND sp.reconciled_at IS NULL
             AND ($3::text IS NULL OR LOWER(sp.card_brand) = $3)
             AND ABS(COALESCE(sp.gross_amount, sp.amount) - $4) < 0.01
             AND s.closed_at::date BETWEEN $5::date - ${MATCH_WINDOW_DAYS} AND $5::date + ${MATCH_WINDOW_DAYS}
           ORDER BY ABS(s.closed_at::date - $5::date)
           LIMIT 1`,
          [storeId, p.paymentType, p.cardBrand, p.grossAmount, p.saleDate],
        );

        let matchedSalePaymentId: string | null = null;
        if (candidates[0]) {
          matchedSalePaymentId = candidates[0].id;
          await client.query(`UPDATE sale_payment SET reconciled_at = now() WHERE id = $1`, [matchedSalePaymentId]);
          matchedCount++;
        }

        const { rows: lineRows } = await client.query<SettlementLineRow>(
          `INSERT INTO acquirer_settlement_line
             (import_id, external_id, sale_date, sale_time, card_brand, payment_type, gross_amount, net_amount, deposit_date, settlement_days, matched_sale_payment_id, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING *`,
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
          ],
        );
        lines.push(toLineDto(lineRows[0]));
      }

      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'acquirer_settlement_import',
        entityId: importId,
        action: 'create',
        after: { fileName, lineCount: lines.length, matchedCount },
      });

      return { importId, fileName, matchedCount, lines };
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
              COUNT(l.id) FILTER (WHERE l.status = 'matched') AS matched_count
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

  async getImport(storeId: string, importId: string): Promise<AcquirerSettlementImportResult> {
    const { rows: importRows } = await this.pool.query<{ file_name: string | null }>(
      `SELECT i.file_name FROM acquirer_settlement_import i WHERE i.store_id = $1 AND i.id = $2`,
      [storeId, importId],
    );
    if (!importRows[0]) throw new NotFoundException('Importação não encontrada');

    const { rows } = await this.pool.query<SettlementLineRow>(
      `SELECT * FROM acquirer_settlement_line WHERE import_id = $1 ORDER BY sale_date, sale_time`,
      [importId],
    );
    const lines = rows.map(toLineDto);
    const matchedCount = lines.filter((l) => l.status === 'matched').length;

    return { importId, fileName: importRows[0].file_name, matchedCount, lines };
  }
}
