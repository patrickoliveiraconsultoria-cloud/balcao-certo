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
import { improveAcquirerLinks, matchAcquirerReceipt, promotePixSaleLines, resolveBeforeStart } from './acquirer-receipts.js';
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
  installments: number | null;
}

/** Taxa vigente hoje por forma+bandeira ("credit_1x|visa", "pix|"). */
export type FeeRules = Map<string, number>;

/** Bandeira do relatório ("MasterCard", "Master", "VISA") no padrão do cadastro (mastercard, visa...). */
export function normalizeBrand(raw: string | null): string | null {
  if (!raw) return null;
  const b = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (const known of ['visa', 'master', 'elo', 'amex', 'hiper']) {
    if (b.includes(known)) return known === 'master' ? 'mastercard' : known === 'hiper' ? 'hipercard' : known;
  }
  if (b.includes('american')) return 'amex';
  return 'outra';
}

/** % cadastrado para essa venda do relatório: forma, parcelas e bandeira. Null = nada cadastrado. */
export function rulePercent(rules: FeeRules, paymentType: string, brandRaw: string | null, installments: number | null): number | null {
  if (paymentType === 'pix') return rules.get('pix|') ?? null;
  const brand = normalizeBrand(brandRaw);
  const methods = paymentType === 'debit' ? ['debit'] : (installments ?? 1) > 1 ? ['credit_installments', 'credit_1x'] : ['credit_1x'];
  for (const m of methods) {
    const v = rules.get(`${m}|${brand ?? ''}`) ?? rules.get(`${m}|outra`);
    if (v != null) return v;
  }
  return null;
}

/** Linhas com os dados da venda ligada, para comparar a taxa cobrada com a esperada. */
const LINE_SELECT = `
  SELECT l.*, sp.method AS sp_method, sp.gross_amount AS sp_gross, sp.net_amount AS sp_net, sp.amount AS sp_amount
  FROM acquirer_settlement_line l
  LEFT JOIN sale_payment sp ON sp.id = l.matched_sale_payment_id`;

const round2 = (n: number) => Math.round(n * 100) / 100;

function toLineDto(row: SettlementLineRow, rules?: FeeRules): AcquirerSettlementLine {
  const gross = Number(row.gross_amount);
  const net = Number(row.net_amount);
  // O que o caixa guardou na venda (taxa vigente no caixa NA HORA da venda).
  let feeSystem: number | null = null;
  if (row.matched_sale_payment_id && row.sp_amount != null) {
    const spGross = Number(row.sp_gross ?? row.sp_amount);
    const spNet = Number(row.sp_net ?? row.sp_amount);
    feeSystem = round2(spGross - spNet);
  }
  // O que está cadastrado HOJE para essa forma/bandeira/parcelas do relatório.
  const pct = rules ? rulePercent(rules, row.payment_type, row.card_brand, row.installments) : null;
  const feeExpected = rules ? (pct == null ? null : round2((gross * pct) / 100)) : feeSystem;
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
    feeSystem,
    installments: row.installments ?? null,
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
             (import_id, external_id, sale_date, sale_time, card_brand, payment_type, gross_amount, net_amount, deposit_date, settlement_days, matched_sale_payment_id, status, bank_line_id, received_on, installments)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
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
            p.installments ?? null,
          ],
        );
      }

      // Venda Pix que a conciliação bancária já ligou direto à entrada do
      // banco (antes deste relatório chegar): já está recebida.
      await client.query(
        `UPDATE acquirer_settlement_line l SET bank_line_id = sp.bank_line_id, received_on = b.posted_at::date
         FROM sale_payment sp JOIN bank_statement_line b ON b.id = sp.bank_line_id
         WHERE l.import_id = $1 AND l.matched_sale_payment_id = sp.id AND l.bank_line_id IS NULL`,
        [importId],
      );
      await resolveBeforeStart(client, storeId);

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
      await improveAcquirerLinks(client, storeId);
      await promotePixSaleLines(client, storeId, null);
      const { rows } = await client.query<{ id: string; posted_at: Date; amount: string; description: string | null }>(
        `SELECT b.id, b.posted_at, b.amount, b.description FROM bank_statement_line b
         JOIN bank_statement_import i ON i.id = b.import_id
         WHERE i.store_id = $1 AND b.status = 'unmatched' AND b.amount > 0
           AND b.posted_at BETWEEN $2::date - 1 AND $3::date + 6
         ORDER BY b.posted_at, b.amount DESC
         FOR UPDATE OF b`,
        [storeId, dates[0], dates[dates.length - 1]],
      );
      for (const r of rows) {
        const covered = await matchAcquirerReceipt(client, storeId, r.id, r.posted_at.toISOString().slice(0, 10), Number(r.amount), false, r.description);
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
    const rules = await this.feeRules(storeId);
    const lines = rows.map((r) => toLineDto(r, rules));
    const matchedCount = lines.filter((l) => l.status !== 'unmatched').length;

    // Período coberto pelo arquivo (data/hora local da maquininha). Ao reabrir
    // uma importação antiga, usa as próprias linhas.
    const stamps = (parsedForRange ?? lines).map((l) => `${l.saleDate} ${l.saleTime ?? '12:00'}`).sort();
    const unmatchedSalePayments = stamps.length ? await this.unmatchedSalePayments(storeId, stamps[0], stamps[stamps.length - 1]) : [];

    return { importId, fileName: importRows[0].file_name, matchedCount, skippedCount: 0, lines, unmatchedSalePayments };
  }

  /** Taxas vigentes hoje (a mais recente por forma+bandeira, de qualquer adquirente da loja). */
  async feeRules(storeId: string): Promise<FeeRules> {
    const { rows } = await this.pool.query<{ payment_method: string; card_brand: string | null; fee_percent: string }>(
      `SELECT DISTINCT ON (fr.payment_method, COALESCE(fr.card_brand, ''))
              fr.payment_method, fr.card_brand, fr.fee_percent
       FROM acquirer_fee_rule fr JOIN acquirer a ON a.id = fr.acquirer_id
       WHERE a.store_id = $1 AND fr.valid_from <= now()
       ORDER BY fr.payment_method, COALESCE(fr.card_brand, ''), fr.valid_from DESC`,
      [storeId],
    );
    return new Map(rows.map((r) => [`${r.payment_method}|${r.card_brand ?? ''}`, Number(r.fee_percent)]));
  }

  /**
   * Vendas conferidas cuja taxa guardada no caixa difere da cobrada (venda
   * feita antes de cadastrar a taxa, parcelado, bandeira trocada): grava na
   * venda o líquido real da maquininha, para o DRE mostrar o desconto certo.
   */
  async fixSaleFees(storeId: string, importId: string, userId?: string): Promise<{ fixed: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ sp_id: string; before_net: string | null; gross: string; fee: string }>(
        `SELECT sp.id AS sp_id, sp.net_amount AS before_net, COALESCE(sp.gross_amount, sp.amount) AS gross,
                (l.gross_amount - l.net_amount) AS fee
         FROM acquirer_settlement_line l
         JOIN acquirer_settlement_import i ON i.id = l.import_id
         JOIN sale_payment sp ON sp.id = l.matched_sale_payment_id
         WHERE i.store_id = $1 AND l.import_id = $2 AND sp.method = l.payment_type
           AND ABS(COALESCE(sp.gross_amount, sp.amount) - l.gross_amount) < 0.01
           AND ABS((COALESCE(sp.gross_amount, sp.amount) - COALESCE(sp.net_amount, sp.amount)) - (l.gross_amount - l.net_amount)) >= 0.01
         FOR UPDATE OF sp`,
        [storeId, importId],
      );
      for (const r of rows) {
        const gross = Number(r.gross);
        const fee = Number(r.fee);
        await client.query(
          `UPDATE sale_payment SET gross_amount = $2, net_amount = $3, fee_percent_snapshot = $4 WHERE id = $1`,
          [r.sp_id, gross, round2(gross - fee), gross > 0 ? Math.round((fee / gross) * 1e6) / 1e4 : 0],
        );
      }
      await client.query('COMMIT');
      if (rows.length > 0) {
        await this.audit.log({
          storeId,
          userId,
          entityType: 'acquirer_settlement_import',
          entityId: importId,
          action: 'update',
          after: { fixedSaleFees: rows.length },
        });
      }
      return { fixed: rows.length };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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
    return toLineDto(await this.loadLine(this.pool, storeId, lineId), await this.feeRules(storeId));
  }

  /**
   * Relatório da conciliação para conversar com a equipe: onde estão os erros
   * entre o caixa e a maquininha, por tipo e por funcionário, e o fechamento
   * do turno (sobra/falta de dinheiro) que ajuda a explicar cada um:
   * - forma errada: passou na máquina como cartão/Pix e no caixa foi outra forma;
   * - só na máquina: passou na máquina e não tem venda no caixa;
   * - só no caixa: lançado como cartão/Pix no caixa e não está na máquina —
   *   se o turno teve sobra de dinheiro desse tamanho, provavelmente foi pago em dinheiro.
   * Considera só os dias que têm extrato da maquininha importado.
   */
  async errorReport(storeId: string, from: string, to: string) {
    const { rows: lines } = await this.pool.query<{
      id: string;
      sale_date: Date;
      sale_time: string | null;
      payment_type: string;
      card_brand: string | null;
      gross_amount: string;
      status: string;
      resolution_note: string | null;
      sp_method: string | null;
      sp_brand: string | null;
      sp_amount: string | null;
      sale_id: string | null;
      closed_at: Date | null;
      terminal_id: string | null;
      employee: string | null;
      manual: boolean;
    }>(
      `SELECT l.id, l.sale_date, l.sale_time, l.payment_type, l.card_brand, l.gross_amount, l.status, l.resolution_note,
              sp.method AS sp_method, sp.card_brand AS sp_brand, COALESCE(sp.gross_amount, sp.amount) AS sp_amount,
              s.id AS sale_id, s.closed_at, s.terminal_id, u.name AS employee, (l.resolved_at IS NOT NULL) AS manual
       FROM acquirer_settlement_line l
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       LEFT JOIN sale_payment sp ON sp.id = l.matched_sale_payment_id
       LEFT JOIN sale s ON s.id = sp.sale_id
       LEFT JOIN app_user u ON u.id = s.employee_id
       WHERE i.store_id = $1 AND l.sale_date BETWEEN $2::date AND $3::date
       ORDER BY l.sale_date, l.sale_time`,
      [storeId, from, to],
    );
    const days = [...new Set(lines.map((l) => l.sale_date.toISOString().slice(0, 10)))];

    const { rows: systemOnly } = await this.pool.query<SalePaymentRow & { terminal_id: string }>(
      `${SALE_PAYMENT_SELECT.replace('SELECT sp.id AS sale_payment_id', 'SELECT s.terminal_id, sp.id AS sale_payment_id')}
       WHERE s.store_id = $1 AND s.status = 'closed' AND sp.method = ANY($2::text[]) AND sp.reconciled_at IS NULL
         AND (s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}')::date = ANY($3::date[])
       ORDER BY s.closed_at`,
      [storeId, CARD_METHODS, days],
    );

    // Fechamentos dos dias (±1, turno da noite passa da meia-noite) com a diferença do dinheiro.
    const { rows: closings } = await this.pool.query<{
      id: string;
      terminal_id: string;
      terminal: string;
      employee: string | null;
      period_start: Date;
      period_end: Date;
      cash_diff: string | null;
    }>(
      `SELECT c.id, c.terminal_id, t.label AS terminal, u.name AS employee, c.period_start, c.period_end,
              (SELECT l.difference FROM cash_closing_line l WHERE l.cash_closing_id = c.id AND l.method = 'cash' AND l.card_brand IS NULL LIMIT 1) AS cash_diff
       FROM cash_closing c
       JOIN terminal t ON t.id = c.terminal_id
       LEFT JOIN app_user u ON u.id = c.employee_id
       WHERE c.store_id = $1 AND (c.period_end AT TIME ZONE '${STORE_TIME_ZONE}')::date BETWEEN $2::date AND $3::date + 1
       ORDER BY c.period_end`,
      [storeId, from, to],
    );
    const closingAt = (at: Date | null, terminalId: string | null) => {
      if (!at) return null;
      const c =
        closings.find((c) => (!terminalId || c.terminal_id === terminalId) && c.period_start < at && at <= c.period_end) ?? null;
      return c;
    };
    // "11h35" da maquininha + data → instante no fuso da loja (aprox., só para achar o turno).
    const lineInstant = (date: Date, time: string | null) => {
      const m = /(\d{1,2})\D+(\d{2})/.exec(time ?? '');
      const d = date.toISOString().slice(0, 10);
      return new Date(`${d}T${m ? `${m[1].padStart(2, '0')}:${m[2]}` : '12:00'}:00-03:00`);
    };

    type Kind = 'wrong_method' | 'wrong_brand' | 'wrong_amount' | 'machine_only' | 'machine_pending' | 'system_only';
    const issues: {
      kind: Kind;
      date: string;
      time: string | null;
      amount: number;
      machineMethod: string | null;
      machineBrand: string | null;
      systemMethod: string | null;
      systemBrand: string | null;
      systemAmount: number | null;
      employeeName: string;
      saleId: string | null;
      itemsLabel: string | null;
      note: string | null;
      closingId: string | null;
    }[] = [];
    let ok = 0;
    for (const l of lines) {
      const date = l.sale_date.toISOString().slice(0, 10);
      const base = {
        date,
        time: l.sale_time,
        amount: Number(l.gross_amount),
        machineMethod: l.payment_type,
        machineBrand: l.card_brand,
        systemMethod: l.sp_method,
        systemBrand: l.sp_brand,
        systemAmount: l.sp_amount != null ? Number(l.sp_amount) : null,
        saleId: l.sale_id,
        itemsLabel: null,
        note: l.resolution_note,
      };
      if (l.status === 'unmatched' || l.status === 'resolved') {
        const c = closingAt(lineInstant(l.sale_date, l.sale_time), null);
        issues.push({
          ...base,
          kind: l.status === 'resolved' ? 'machine_only' : 'machine_pending',
          employeeName: c?.employee ? `turno de ${c.employee}` : '—',
          closingId: c?.id ?? null,
        });
        continue;
      }
      const brandDiff = !!l.card_brand && !!l.sp_brand && l.card_brand.toLowerCase() !== l.sp_brand.toLowerCase();
      const kind: Kind | null =
        l.sp_method !== l.payment_type
          ? 'wrong_method'
          : Math.abs(Number(l.sp_amount) - Number(l.gross_amount)) >= 0.01
            ? 'wrong_amount'
            : brandDiff
              ? 'wrong_brand'
              : null;
      if (!kind) {
        ok++;
        continue;
      }
      issues.push({ ...base, kind, employeeName: l.employee ?? 'Sem funcionário', closingId: closingAt(l.closed_at, l.terminal_id)?.id ?? null });
    }
    for (const r of systemOnly) {
      const local = new Date(r.closed_at.getTime() - 3 * 3600_000).toISOString();
      issues.push({
        kind: 'system_only',
        date: local.slice(0, 10),
        time: local.slice(11, 16).replace(':', 'h'),
        amount: Number(r.amount),
        machineMethod: null,
        machineBrand: null,
        systemMethod: r.method,
        systemBrand: r.card_brand,
        systemAmount: Number(r.amount),
        employeeName: r.employee_name ?? 'Sem funcionário',
        saleId: r.sale_id,
        itemsLabel: r.items_label,
        note: null,
        closingId: closingAt(r.closed_at, r.terminal_id)?.id ?? null,
      });
    }

    // Por turno: o que a sobra/falta do dinheiro deveria mostrar se os erros foram em dinheiro.
    const shifts = closings
      .map((c) => {
        const mine = issues.filter((i) => i.closingId === c.id);
        // Lançado cartão/Pix e não está na máquina → se pagou em dinheiro, sobra na gaveta.
        const systemOnlyAmount = mine.filter((i) => i.kind === 'system_only').reduce((t, i) => t + i.amount, 0);
        // Passou cartão/Pix na máquina mas o caixa marcou dinheiro → falta na gaveta.
        const cardMarkedCash = mine
          .filter((i) => i.kind === 'wrong_method' && i.systemMethod === 'cash')
          .reduce((t, i) => t + (i.systemAmount ?? i.amount), 0);
        const cashDifference = c.cash_diff != null ? Number(c.cash_diff) : null;
        const expectedFromErrors = round2(systemOnlyAmount - cardMarkedCash);
        return {
          closingId: c.id,
          closedAt: c.period_end.toISOString(),
          terminalLabel: c.terminal,
          employeeName: c.employee ?? 'Sem funcionário',
          cashDifference,
          systemOnlyAmount: round2(systemOnlyAmount),
          cardMarkedCash: round2(cardMarkedCash),
          expectedFromErrors,
          unexplained: cashDifference != null ? round2(cashDifference - expectedFromErrors) : null,
          issueCount: mine.length,
        };
      })
      .filter((s) => s.issueCount > 0 || Math.abs(s.cashDifference ?? 0) >= 0.01);

    const shiftById = new Map(shifts.map((s) => [s.closingId, s]));
    const issuesOut = issues.map((i) => {
      const sh = i.closingId ? shiftById.get(i.closingId) : undefined;
      // Só no caixa + turno com sobra de dinheiro que cobre o valor → provavelmente recebido em dinheiro.
      // (descontando o cartão que foi marcado como dinheiro, que faz faltar na gaveta).
      const likelyCash =
        i.kind === 'system_only' && !!sh && sh.cashDifference != null && sh.cashDifference + sh.cardMarkedCash >= i.amount - 0.01;
      return {
        ...i,
        shift: sh ? { closedAt: sh.closedAt, employeeName: sh.employeeName, terminalLabel: sh.terminalLabel, cashDifference: sh.cashDifference } : null,
        likelyCash,
      };
    });

    const count = (k: Kind) => issuesOut.filter((i) => i.kind === k).length;
    const sum = (k: Kind) => round2(issuesOut.filter((i) => i.kind === k).reduce((t, i) => t + i.amount, 0));
    const byEmp = new Map<string, Record<Kind, number> & { employeeName: string }>();
    for (const i of issuesOut) {
      const e =
        byEmp.get(i.employeeName) ??
        { employeeName: i.employeeName, wrong_method: 0, wrong_brand: 0, wrong_amount: 0, machine_only: 0, machine_pending: 0, system_only: 0 };
      e[i.kind]++;
      byEmp.set(i.employeeName, e);
    }

    return {
      days,
      totals: {
        machineLines: lines.length,
        ok,
        wrongMethod: count('wrong_method'),
        wrongBrand: count('wrong_brand'),
        wrongAmount: count('wrong_amount'),
        machineOnly: count('machine_only') + count('machine_pending'),
        machineOnlyAmount: round2(sum('machine_only') + sum('machine_pending')),
        machinePending: count('machine_pending'),
        systemOnly: count('system_only'),
        systemOnlyAmount: sum('system_only'),
        systemOnlyLikelyCash: issuesOut.filter((i) => i.likelyCash).length,
      },
      byEmployee: [...byEmp.values()].sort(
        (a, b) =>
          b.wrong_method + b.wrong_amount + b.system_only + b.machine_only - (a.wrong_method + a.wrong_amount + a.system_only + a.machine_only),
      ),
      shifts,
      issues: issuesOut,
    };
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
    return toLineDto(await this.loadLine(this.pool, storeId, lineId), await this.feeRules(storeId));
  }
}
