import type { PoolClient } from 'pg';
import { STORE_TIME_ZONE } from '../database/database.module.js';

/**
 * Data em que o dinheiro de uma venda da maquininha deve cair: a data de
 * depósito do arquivo, quando vem; senão Pix no mesmo dia e cartão no dia
 * seguinte (InfinitePay "1 dia útil" — fim de semana fica para segunda, por
 * isso a busca olha alguns dias para trás).
 */
export const EXPECTED_DATE_SQL = `COALESCE(l.deposit_date, l.sale_date + CASE WHEN l.payment_type = 'pix' THEN 0 ELSE 1 END)`;

/** Quantos dias antes da data do extrato uma venda ainda pode estar caindo (fim de semana + feriado). */
const LOOKBACK_DAYS = 5;
const SINGLE_TOLERANCE = 0.01;
const BATCH_TOLERANCE = 0.05;

export interface PendingReceipt {
  id: string;
  expected: string; // yyyy-mm-dd
  net: number;
  paymentType: string;
}

/**
 * Escolhe quais vendas da maquininha uma entrada do banco paga. Primeiro uma
 * venda só com o mesmo líquido (Pix cai um por um na conta InfinitePay);
 * senão o total de um período que termina no dia do extrato (depósito do dia
 * ou do fim de semana) — só débito, só crédito, só cartões, tudo ou só Pix.
 */
export function pickReceipt(postedAt: string, amount: number, pending: PendingReceipt[], singleOnly = false): string[] | null {
  const day = (offset: number) => {
    const d = new Date(`${postedAt}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const distance = (iso: string) => Math.abs((new Date(`${iso}T00:00:00Z`).getTime() - new Date(`${postedAt}T00:00:00Z`).getTime()) / 86_400_000);

  const singles = pending
    // Pix cai na hora: não pode ter entrado no banco antes do dia da venda.
    .filter((p) => Math.abs(p.net - amount) < SINGLE_TOLERANCE && p.expected >= day(-LOOKBACK_DAYS) && p.expected <= (p.paymentType === 'pix' ? day(0) : day(1)))
    .sort((a, b) => distance(a.expected) - distance(b.expected));
  if (singles[0]) return [singles[0].id];
  if (singleOnly) return null;

  // InfinitePay deposita no dia seguinte um total para o débito e outro para o
  // crédito; outras adquirentes juntam tudo. Tenta cada recorte.
  const variants: Array<(p: PendingReceipt) => boolean> = [
    (p) => p.paymentType === 'debit',
    (p) => p.paymentType === 'credit',
    (p) => p.paymentType !== 'pix',
    () => true,
    (p) => p.paymentType === 'pix',
  ];
  for (let back = 0; back <= LOOKBACK_DAYS; back++) {
    const from = day(-back);
    const to = day(0);
    for (const keep of variants) {
      const group = pending.filter((p) => keep(p) && p.expected >= from && p.expected <= to);
      if (group.length < 2) continue;
      const sum = group.reduce((s, p) => s + p.net, 0);
      if (Math.abs(sum - amount) <= BATCH_TOLERANCE) return group.map((p) => p.id);
    }
  }
  return null;
}

export interface PendingCardSale {
  id: string;
  saleDate: string; // yyyy-mm-dd
  saleTime: string;
  expected: string;
  net: number;
  paymentType: string;
}

/** Desconto máximo da antecipação sobre o líquido (taxa de antecipar). */
const MAX_ANTICIPATION_FEE = 0.1;

/**
 * Antecipação de recebíveis: o banco paga antes do dia previsto as vendas de
 * cartão do dia (ou da véspera) que ainda não caíram, com um desconto. Pega,
 * na ordem em que foram feitas, as vendas cujo líquido soma o valor antecipado
 * (ou um pouco mais, a diferença é a taxa da antecipação). Tenta só crédito e
 * depois todos os cartões.
 */
export function pickAnticipation(postedAt: string, amount: number, pending: PendingCardSale[]): string[] | null {
  const prev = new Date(`${postedAt}T00:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  const from = prev.toISOString().slice(0, 10);
  const base = pending
    .filter((p) => p.paymentType !== 'pix' && p.saleDate >= from && p.saleDate <= postedAt && p.expected > postedAt)
    .sort((a, b) => (a.saleDate + a.saleTime).localeCompare(b.saleDate + b.saleTime));
  const variants: Array<(p: PendingCardSale) => boolean> = [(p) => p.paymentType === 'credit', () => true];
  for (const keep of variants) {
    const group = base.filter(keep);
    let sum = 0;
    for (let i = 0; i < group.length; i++) {
      sum += group[i].net;
      if (sum + 0.01 < amount) continue;
      if (amount >= sum * (1 - MAX_ANTICIPATION_FEE) - 0.01) return group.slice(0, i + 1).map((p) => p.id);
      break;
    }
  }
  return null;
}

export const isAnticipation = (description: string | null | undefined) => /antecip/i.test(description ?? '');

/** Confere uma entrada do banco com vendas da maquininha ainda não recebidas. Devolve quantas vendas cobriu. */
export async function matchAcquirerReceipt(
  client: PoolClient,
  storeId: string,
  bankLineId: string,
  postedAt: string,
  amount: number,
  singleOnly = false,
  description?: string | null,
): Promise<number> {
  if (isAnticipation(description)) {
    const { rows } = await client.query<{ id: string; expected: Date; sale_date: Date; sale_time: string | null; net: string; payment_type: string }>(
      `SELECT l.id, ${EXPECTED_DATE_SQL} AS expected, l.sale_date, l.sale_time, l.net_amount AS net, l.payment_type
       FROM acquirer_settlement_line l
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       WHERE i.store_id = $1 AND l.bank_line_id IS NULL AND l.payment_type <> 'pix'
         AND l.sale_date BETWEEN $2::date - 1 AND $2::date`,
      [storeId, postedAt],
    );
    const ids = pickAnticipation(
      postedAt,
      amount,
      rows.map((r) => ({
        id: r.id,
        saleDate: r.sale_date.toISOString().slice(0, 10),
        saleTime: r.sale_time ?? '',
        expected: r.expected.toISOString().slice(0, 10),
        net: Number(r.net),
        paymentType: r.payment_type,
      })),
    );
    if (!ids) return 0;
    await client.query(`UPDATE acquirer_settlement_line SET bank_line_id = $1, received_on = $2 WHERE id = ANY($3::uuid[])`, [bankLineId, postedAt, ids]);
    return ids.length;
  }
  const { rows } = await client.query<{ id: string; expected: Date; net: string; payment_type: string }>(
    `SELECT l.id, ${EXPECTED_DATE_SQL} AS expected, l.net_amount AS net, l.payment_type
     FROM acquirer_settlement_line l
     JOIN acquirer_settlement_import i ON i.id = l.import_id
     WHERE i.store_id = $1 AND l.bank_line_id IS NULL
       AND ${EXPECTED_DATE_SQL} BETWEEN $2::date - ${LOOKBACK_DAYS} AND $2::date + 1`,
    [storeId, postedAt],
  );
  const pending = rows.map((r) => ({
    id: r.id,
    expected: r.expected.toISOString().slice(0, 10),
    net: Number(r.net),
    paymentType: r.payment_type,
  }));
  const ids = pickReceipt(postedAt, amount, pending, singleOnly);
  if (!ids) return 0;
  await client.query(`UPDATE acquirer_settlement_line SET bank_line_id = $1, received_on = $2 WHERE id = ANY($3::uuid[])`, [
    bankLineId,
    postedAt,
    ids,
  ]);
  return ids.length;
}

/**
 * Entrada de Pix que foi ligada direto à venda Pix do caixa (porque o
 * relatório da maquininha ainda não tinha chegado) e que agora tem a venda
 * da maquininha do mesmo valor: passa para a maquininha e solta a venda do
 * caixa (ela pode ser de outro Pix, pago na chave). Devolve quantas mudou.
 */
export async function promotePixSaleLines(client: PoolClient, storeId: string, importId: string | null): Promise<number> {
  const { rows } = await client.query<{ id: string; posted_at: Date; amount: string }>(
    `SELECT b.id, b.posted_at, b.amount FROM bank_statement_line b
     JOIN bank_statement_import i ON i.id = b.import_id
     WHERE i.store_id = $1 AND b.match_kind = 'pix_sale' AND ($2::uuid IS NULL OR i.id = $2)
     ORDER BY b.posted_at
     FOR UPDATE OF b`,
    [storeId, importId],
  );
  let moved = 0;
  for (const r of rows) {
    const covered = await matchAcquirerReceipt(client, storeId, r.id, r.posted_at.toISOString().slice(0, 10), Number(r.amount), true);
    if (covered === 0) continue;
    await client.query(`UPDATE sale_payment SET bank_line_id = NULL WHERE bank_line_id = $1`, [r.id]);
    await client.query(`UPDATE bank_statement_line SET match_kind = 'acquirer' WHERE id = $1`, [r.id]);
    moved++;
  }
  return moved;
}

/**
 * Entrada do banco ligada a UMA venda da maquininha de outro dia (porque,
 * quando o extrato foi importado, a venda certa ainda não tinha chegado no
 * relatório): se agora existe venda pendente do mesmo valor e forma com data
 * mais perto da entrada, troca — a venda antiga volta a ficar pendente.
 */
export async function improveAcquirerLinks(client: PoolClient, storeId: string): Promise<number> {
  const { rows } = await client.query<{ bank_id: string; posted: Date; line_id: string; net: string; payment_type: string; dist: number }>(
    `SELECT b.id AS bank_id, b.posted_at AS posted, l.id AS line_id, l.net_amount AS net, l.payment_type,
            CASE WHEN l.payment_type = 'pix' AND ${EXPECTED_DATE_SQL} > b.posted_at THEN 99 ELSE ABS(${EXPECTED_DATE_SQL} - b.posted_at) END AS dist
     FROM bank_statement_line b
     JOIN bank_statement_import bi ON bi.id = b.import_id
     JOIN acquirer_settlement_line l ON l.bank_line_id = b.id
     WHERE bi.store_id = $1 AND b.match_kind = 'acquirer'
       AND ${EXPECTED_DATE_SQL} <> b.posted_at
       AND (SELECT COUNT(*) FROM acquirer_settlement_line x WHERE x.bank_line_id = b.id) = 1
     ORDER BY b.posted_at
     FOR UPDATE OF b`,
    [storeId],
  );
  let swapped = 0;
  for (const r of rows) {
    const { rows: better } = await client.query<{ id: string }>(
      `SELECT l.id FROM acquirer_settlement_line l
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       WHERE i.store_id = $1 AND l.bank_line_id IS NULL AND l.payment_type = $2
         AND ABS(l.net_amount - $3) < ${SINGLE_TOLERANCE}
         AND ${EXPECTED_DATE_SQL} BETWEEN $4::date - ${LOOKBACK_DAYS} AND $4::date + 1
         AND (l.payment_type <> 'pix' OR ${EXPECTED_DATE_SQL} <= $4::date)
         AND ABS(${EXPECTED_DATE_SQL} - $4::date) < $5
       ORDER BY ABS(${EXPECTED_DATE_SQL} - $4::date), l.sale_date, l.sale_time
       LIMIT 1
       FOR UPDATE OF l`,
      [storeId, r.payment_type, Number(r.net), r.posted, r.dist],
    );
    if (!better[0]) continue;
    await client.query(`UPDATE acquirer_settlement_line SET bank_line_id = NULL, received_on = NULL WHERE id = $1`, [r.line_id]);
    await client.query(`UPDATE acquirer_settlement_line SET bank_line_id = $1, received_on = $2 WHERE id = $3`, [r.bank_id, r.posted, better[0].id]);
    swapped++;
  }

  // Ao contrário: entrada sem par cuja venda (mesmo valor) foi ligada a uma
  // entrada de data mais longe (ex.: Pix de 15/12 ficou sem par porque a
  // venda de 15/12 foi para um Pix igual de 17/12). A venda passa para a
  // entrada mais perto; a outra volta a procurar par.
  const { rows: loose } = await client.query<{ id: string; posted: Date; amount: string }>(
    `SELECT b.id, b.posted_at AS posted, b.amount FROM bank_statement_line b
     JOIN bank_statement_import bi ON bi.id = b.import_id
     WHERE bi.store_id = $1 AND b.status = 'unmatched' AND b.amount > 0 AND COALESCE(b.description, '') !~* 'antecip'
     ORDER BY b.posted_at
     FOR UPDATE OF b`,
    [storeId],
  );
  for (const r of loose) {
    const { rows: taken } = await client.query<{ line_id: string; holder: string }>(
      `SELECT l.id AS line_id, h.id AS holder
       FROM acquirer_settlement_line l
       JOIN acquirer_settlement_import i ON i.id = l.import_id
       JOIN bank_statement_line h ON h.id = l.bank_line_id
       WHERE i.store_id = $1 AND ABS(l.net_amount - $2) < ${SINGLE_TOLERANCE}
         AND (SELECT COUNT(*) FROM acquirer_settlement_line x WHERE x.bank_line_id = h.id) = 1
         AND ${EXPECTED_DATE_SQL} BETWEEN $3::date - ${LOOKBACK_DAYS} AND $3::date + 1
         AND (l.payment_type <> 'pix' OR ${EXPECTED_DATE_SQL} <= $3::date)
         AND (ABS(${EXPECTED_DATE_SQL} - $3::date) < ABS(${EXPECTED_DATE_SQL} - h.posted_at)
              OR (l.payment_type = 'pix' AND ${EXPECTED_DATE_SQL} > h.posted_at))
       ORDER BY ABS(${EXPECTED_DATE_SQL} - $3::date), ABS(${EXPECTED_DATE_SQL} - h.posted_at) DESC
       LIMIT 1
       FOR UPDATE OF l`,
      [storeId, Number(r.amount), r.posted],
    );
    if (!taken[0]) continue;
    await client.query(`UPDATE acquirer_settlement_line SET bank_line_id = $1, received_on = $2 WHERE id = $3`, [r.id, r.posted, taken[0].line_id]);
    await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'acquirer' WHERE id = $1`, [r.id]);
    await client.query(`UPDATE bank_statement_line SET status = 'unmatched', match_kind = NULL WHERE id = $1`, [taken[0].holder]);
    swapped++;
  }
  return swapped;
}

/** Data e hora da venda no relatório da maquininha (hora em texto: "20:25", "20h25"...). */
export const SALE_TS_SQL = `(l.sale_date + (CASE WHEN l.sale_time ~ '^\\d{1,2}[:h]\\d{2}' THEN replace(substring(l.sale_time from '^\\d{1,2}[:h]\\d{2}'), 'h', ':') ELSE '00:00' END)::time)`;

export const BEFORE_START_NOTE = 'Antes de começar a usar o sistema (não há venda no caixa para conferir)';

/**
 * Relatório da maquininha com vendas de antes da primeira venda no caixa
 * (a loja começou a usar o sistema no meio do período): essas vendas não têm
 * par no caixa e não são cobradas como "sem venda" nem como "não recebidas".
 */
export async function resolveBeforeStart(client: PoolClient, storeId: string): Promise<number> {
  const { rowCount } = await client.query(
    `UPDATE acquirer_settlement_line l SET status = 'resolved', resolution_note = $2, resolved_at = now()
     FROM acquirer_settlement_import i
     WHERE i.id = l.import_id AND i.store_id = $1 AND l.status = 'unmatched'
       AND ${SALE_TS_SQL} < (SELECT MIN(s.closed_at AT TIME ZONE '${STORE_TIME_ZONE}') FROM sale s WHERE s.store_id = $1 AND s.status = 'closed')`,
    [storeId, BEFORE_START_NOTE],
  );
  return rowCount ?? 0;
}
