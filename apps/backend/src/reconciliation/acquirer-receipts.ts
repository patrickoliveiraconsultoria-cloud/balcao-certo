import type { PoolClient } from 'pg';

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
    .filter((p) => Math.abs(p.net - amount) < SINGLE_TOLERANCE && p.expected >= day(-LOOKBACK_DAYS) && p.expected <= day(1))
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

/** Confere uma entrada do banco com vendas da maquininha ainda não recebidas. Devolve quantas vendas cobriu. */
export async function matchAcquirerReceipt(
  client: PoolClient,
  storeId: string,
  bankLineId: string,
  postedAt: string,
  amount: number,
  singleOnly = false,
): Promise<number> {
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
            ABS(${EXPECTED_DATE_SQL} - b.posted_at) AS dist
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
  return swapped;
}
