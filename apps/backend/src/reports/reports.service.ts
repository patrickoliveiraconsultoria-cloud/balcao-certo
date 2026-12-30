import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';
import { LOSS_NOT_UNDONE } from '../losses/losses.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';
import { propagateCosts, staleDerivedCosts } from '../products/product-cost.js';
import { suggestionMath } from './purchase-suggestion.js';

interface Period {
  from?: string;
  to?: string;
}

/**
 * Período dos relatórios. Dias inteiros no horário da loja (não em UTC: antes o
 * dia "acabava" às 21h e fechamento/venda da noite caía no dia seguinte).
 * Sem período: últimos 30 dias até agora.
 */
function resolveRange({ from, to }: Period): { from: string; to: string } {
  const isDay = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  return {
    from: isDay(from)
      ? `${from}T00:00:00${storeOffset(from!)}`
      : (from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
    to: isDay(to) ? `${to}T23:59:59.999${storeOffset(to!)}` : (to ?? new Date().toISOString()),
  };
}

/** Fuso da loja naquele dia, no formato "-03:00". */
function storeOffset(day: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: STORE_TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${day}T12:00:00Z`))
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-]\d{2}:\d{2})/.exec(name ?? '');
  return m ? m[1] : 'Z';
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null; // null = "sem base de comparação", não 0%/∞%
  return ((current - previous) / previous) * 100;
}

/** "YYYY-MM" -> limites do mês inteiro; sem argumento, o mês corrente. */
/**
 * Pagamento de nota lançada em Compras: a mercadoria foi para o estoque e vira
 * custo (CMV) só quando é vendida — já entra pelo custo dos itens vendidos.
 * Somar o pagamento também contaria o custo duas vezes.
 */
const PURCHASE_PAYMENT = `(a.dre_category = 'cogs' AND COALESCE(a.origin_reference, '') LIKE 'purchase:%')`;

function monthRange(month?: string): { from: string; to: string; month: string } {
  const now = new Date();
  const [year, mon] = (month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`)
    .split('-')
    .map(Number);
  const from = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0)).toISOString();
  // dia 0 do mês seguinte = último dia deste mês
  const to = new Date(Date.UTC(year, mon, 0, 23, 59, 59, 999)).toISOString();
  return { from, to, month: `${year}-${String(mon).padStart(2, '0')}` };
}

@Injectable()
export class ReportsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private async sumClosedSales(storeId: string, from: string, to: string) {
    const { rows } = await this.pool.query<{ total: string | null; sale_count: string }>(
      `SELECT COALESCE(SUM(si.total), 0) AS total, COUNT(DISTINCT s.id) AS sale_count
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3`,
      [storeId, from, to],
    );
    return { total: Number(rows[0].total), saleCount: Number(rows[0].sale_count) };
  }

  /**
   * Resumo do período escolhido, comparado com o período imediatamente
   * anterior de mesma duração (ex.: últimos 30 dias vs. os 30 dias antes
   * disso) — mesmo princípio do comparativo da Home, só que pro intervalo
   * livre que o usuário escolhe aqui.
   */
  async salesSummary(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const current = await this.sumClosedSales(storeId, from, to);

    const durationMs = new Date(to).getTime() - new Date(from).getTime();
    const previousTo = new Date(new Date(from).getTime() - 1).toISOString();
    const previousFrom = new Date(new Date(previousTo).getTime() - durationMs).toISOString();
    const previous = await this.sumClosedSales(storeId, previousFrom, previousTo);

    return {
      total: current.total,
      saleCount: current.saleCount,
      averageTicket: current.saleCount > 0 ? current.total / current.saleCount : 0,
      previousTotal: previous.total,
      changePercent: pctChange(current.total, previous.total),
    };
  }

  /** Vendas por funcionário — quem vendeu mais no período. */
  async salesByEmployee(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ name: string; total: string; sale_count: string }>(
      `SELECT COALESCE(u.name, 'Sem funcionário') AS name, SUM(si.total) AS total, COUNT(DISTINCT s.id) AS sale_count
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       LEFT JOIN app_user u ON u.id = s.employee_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY u.name
       ORDER BY total DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({ name: r.name, total: Number(r.total), saleCount: Number(r.sale_count) }));
  }

  /**
   * Conferência do acréscimo de cartão/Pix (ex.: "ACRESCIMO CIGARRO CARTAO/PIX"):
   * cobrado POR MAÇO. Em toda venda paga no cartão ou Pix, a quantidade de
   * acréscimo deveria ser igual à de maços de cigarro que cobram acréscimo.
   * Por padrão: só a categoria de cigarro (não tabacaria), sem Eight, San
   * Marino e soltos — dá para marcar/desmarcar cada produto na tela.
   */
  async surchargeCheck(
    storeId: string,
    period: Period,
    surchargeProductId?: string,
    categoryIds?: string[],
    excludedProductIds?: string[],
  ) {
    const { from, to } = resolveRange(period);
    const { rows: candidates } = await this.pool.query<{ id: string; name: string; price_sale: string }>(
      `SELECT id, name, price_sale FROM product
       WHERE store_id = $1 AND deleted_at IS NULL AND (lower(name) LIKE '%acr_scimo%' OR lower(name) LIKE '%acresc%' OR lower(name) LIKE '%taxa%cart%')
       ORDER BY name`,
      [storeId],
    );
    const { rows: categories } = await this.pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM product_category WHERE store_id = $1 ORDER BY name`,
      [storeId],
    );
    const surcharge = candidates.find((c) => c.id === surchargeProductId) ?? candidates[0] ?? null;
    const selectedCategoryIds =
      categoryIds && categoryIds.length > 0 ? categoryIds : categories.filter((c) => /^cigar/i.test(c.name.trim())).map((c) => c.id);

    const { rows: products } = await this.pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM product
       WHERE store_id = $1 AND deleted_at IS NULL AND NOT pdv_hidden AND category_id = ANY($2::uuid[]) AND id <> COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000')
       ORDER BY name`,
      [storeId, selectedCategoryIds, surcharge?.id ?? null],
    );
    const excluded = new Set(
      excludedProductIds ?? products.filter((p) => /eight|san\s*marino|solto/i.test(p.name)).map((p) => p.id),
    );
    const counted = products.filter((p) => !excluded.has(p.id)).map((p) => p.id);
    const base = {
      surchargeProduct: surcharge ? { id: surcharge.id, name: surcharge.name, price: Number(surcharge.price_sale) } : null,
      surchargeCandidates: candidates.map((c) => ({ id: c.id, name: c.name })),
      categories,
      selectedCategoryIds,
      products: products.map((p) => ({ id: p.id, name: p.name, counted: !excluded.has(p.id) })),
    };
    if (!surcharge || counted.length === 0) {
      return { ...base, totals: null, byEmployee: [], missing: [], unexpected: [] };
    }

    const { rows } = await this.pool.query<{
      id: string;
      closed_at: Date;
      employee: string | null;
      terminal: string | null;
      cig_qty: string;
      cig_names: string | null;
      sur_qty: string;
      total: string;
      electronic: boolean;
      methods: string | null;
    }>(
      `WITH items AS (
         SELECT s.id, s.closed_at, s.employee_id, s.terminal_id,
                COALESCE(sum(si.quantity) FILTER (WHERE si.product_id = ANY($4::uuid[])), 0) AS cig_qty,
                string_agg(DISTINCT p.name, ', ') FILTER (WHERE si.product_id = ANY($4::uuid[])) AS cig_names,
                COALESCE(sum(si.quantity) FILTER (WHERE si.product_id = $5), 0) AS sur_qty,
                sum(si.total) AS total
         FROM sale s JOIN sale_item si ON si.sale_id = s.id JOIN product p ON p.id = si.product_id
         WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
         GROUP BY s.id
       )
       SELECT i.id, i.closed_at, u.name AS employee, t.label AS terminal, i.cig_qty, i.cig_names, i.sur_qty, i.total,
              COALESCE(bool_or(sp.method IN ('debit', 'credit', 'pix')), false) AS electronic,
              string_agg(DISTINCT sp.method, ',') AS methods
       FROM items i
       LEFT JOIN sale_payment sp ON sp.sale_id = i.id
       LEFT JOIN app_user u ON u.id = i.employee_id
       LEFT JOIN terminal t ON t.id = i.terminal_id
       WHERE i.cig_qty > 0 OR i.sur_qty > 0
       GROUP BY i.id, i.closed_at, i.cig_qty, i.cig_names, i.sur_qty, i.total, u.name, t.label
       ORDER BY i.closed_at DESC`,
      [storeId, from, to, counted, surcharge.id],
    );

    const n = (v: string) => Number(v);
    const toRow = (r: (typeof rows)[number]) => ({
      saleId: r.id,
      closedAt: r.closed_at.toISOString(),
      employeeName: r.employee ?? 'Sem funcionário',
      terminalLabel: r.terminal,
      cigaretteQty: n(r.cig_qty),
      cigaretteNames: r.cig_names,
      surchargeQty: n(r.sur_qty),
      missingQty: r.electronic ? Math.max(n(r.cig_qty) - n(r.sur_qty), 0) : 0,
      total: n(r.total),
      methods: (r.methods ?? '').split(',').filter(Boolean),
    });
    const expected = rows.filter((r) => r.electronic && n(r.cig_qty) > 0);
    const missing = expected.filter((r) => n(r.sur_qty) < n(r.cig_qty)).map(toRow);
    // Acréscimo a mais: pago só em dinheiro/fiado, ou mais acréscimos do que maços.
    const unexpected = rows.filter((r) => n(r.sur_qty) > 0 && (!r.electronic || n(r.sur_qty) > n(r.cig_qty))).map(toRow);

    const expectedPacks = expected.reduce((t, r) => t + n(r.cig_qty), 0);
    const missingPacks = missing.reduce((t, r) => t + r.missingQty, 0);
    const byEmp = new Map<string, { employeeName: string; expected: number; missing: number }>();
    for (const r of expected) {
      const k = r.employee ?? 'Sem funcionário';
      const e = byEmp.get(k) ?? { employeeName: k, expected: 0, missing: 0 };
      e.expected += n(r.cig_qty);
      e.missing += Math.max(n(r.cig_qty) - n(r.sur_qty), 0);
      byEmp.set(k, e);
    }

    return {
      ...base,
      totals: {
        expectedPacks,
        chargedPacks: expectedPacks - missingPacks,
        missingPacks,
        missingSales: missing.length,
        missingValue: Math.round(missingPacks * Number(surcharge.price_sale) * 100) / 100,
        unexpectedSales: unexpected.length,
      },
      byEmployee: [...byEmp.values()].sort((a, b) => b.missing - a.missing),
      missing,
      unexpected,
    };
  }

  /**
   * Vendas de um dia (no horário da loja), com itens e pagamentos de cada uma
   * — para acompanhar o dia ou achar uma venda específica.
   */
  async salesOfDay(storeId: string, date: string) {
    const { rows } = await this.pool.query<SaleHeaderRow>(
      `${SALE_HEADER_SQL}
       WHERE s.store_id = $1 AND s.status <> 'open'
         AND (COALESCE(s.closed_at, s.opened_at) AT TIME ZONE $3)::date = $2::date
       ORDER BY COALESCE(s.closed_at, s.opened_at) DESC`,
      [storeId, date, STORE_TIME_ZONE],
    );
    return this.withSaleDetails(rows);
  }

  /** Uma venda com itens e pagamentos (ex.: aberta a partir da conferência do acréscimo). */
  async saleDetail(storeId: string, saleId: string) {
    const { rows } = await this.pool.query<SaleHeaderRow>(`${SALE_HEADER_SQL} WHERE s.store_id = $1 AND s.id = $2`, [storeId, saleId]);
    if (!rows[0]) throw new NotFoundException('Venda não encontrada');
    return (await this.withSaleDetails(rows))[0];
  }

  private async withSaleDetails(sales: SaleHeaderRow[]) {
    if (sales.length === 0) return [];
    const ids = sales.map((s) => s.id);
    const { rows: items } = await this.pool.query<{
      sale_id: string;
      name: string;
      quantity: string;
      unit_price: string;
      discount: string;
      total: string;
      choices_label: string | null;
    }>(
      `SELECT si.sale_id, p.name, si.quantity, si.unit_price, si.discount, si.total, si.choices_label
       FROM sale_item si JOIN product p ON p.id = si.product_id
       WHERE si.sale_id = ANY($1::uuid[]) ORDER BY p.name`,
      [ids],
    );
    const { rows: payments } = await this.pool.query<{
      sale_id: string;
      method: string;
      card_brand: string | null;
      amount: string;
      installments: number | null;
    }>(`SELECT sale_id, method, card_brand, amount, installments FROM sale_payment WHERE sale_id = ANY($1::uuid[])`, [ids]);
    return sales.map((s) => {
      const its = items.filter((i) => i.sale_id === s.id);
      const pays = payments.filter((p) => p.sale_id === s.id);
      return {
        id: s.id,
        status: s.status,
        type: s.type,
        tabLabel: s.tab_label,
        openedAt: s.opened_at.toISOString(),
        closedAt: s.closed_at?.toISOString() ?? null,
        employeeName: s.employee ?? 'Sem funcionário',
        terminalLabel: s.terminal,
        customerName: s.customer,
        total: its.reduce((t, i) => t + Number(i.total), 0),
        itemCount: its.reduce((t, i) => t + Number(i.quantity), 0),
        items: its.map((i) => ({
          name: i.name,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unit_price),
          discount: Number(i.discount),
          total: Number(i.total),
          choicesLabel: i.choices_label,
        })),
        payments: pays.map((p) => ({
          method: p.method,
          cardBrand: p.card_brand,
          amount: Number(p.amount),
          installments: p.installments,
        })),
      };
    });
  }

  /** Faturamento por hora do dia (0-23) — identifica os horários de pico e os mais fracos. */
  async salesByHour(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ hour: string; total: string; sale_count: string }>(
      `SELECT EXTRACT(HOUR FROM s.closed_at)::int AS hour, SUM(si.total) AS total, COUNT(DISTINCT s.id) AS sale_count
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY hour
       ORDER BY hour`,
      [storeId, from, to],
    );
    const byHour = new Map(rows.map((r) => [Number(r.hour), r]));
    return Array.from({ length: 24 }, (_, hour) => {
      const r = byHour.get(hour);
      return { hour, total: r ? Number(r.total) : 0, saleCount: r ? Number(r.sale_count) : 0 };
    });
  }

  /** Faturamento por dia da semana (0=domingo..6=sábado) — melhores/piores dias. */
  async salesByWeekday(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ weekday: string; total: string; sale_count: string }>(
      `SELECT EXTRACT(DOW FROM s.closed_at)::int AS weekday, SUM(si.total) AS total, COUNT(DISTINCT s.id) AS sale_count
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY weekday
       ORDER BY weekday`,
      [storeId, from, to],
    );
    const byWeekday = new Map(rows.map((r) => [Number(r.weekday), r]));
    return Array.from({ length: 7 }, (_, weekday) => {
      const r = byWeekday.get(weekday);
      return { weekday, total: r ? Number(r.total) : 0, saleCount: r ? Number(r.sale_count) : 0 };
    });
  }

  /**
   * Curva ABC — produtos ordenados por faturamento, com % acumulado e
   * classe (A = até 80% acumulado, B = até 95%, C = o resto). Clássico
   * Pareto: poucos produtos concentram a maior parte do faturamento.
   */
  async abcCurve(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ name: string; total: string; quantity: string }>(
      `SELECT p.name, SUM(si.total) AS total, SUM(si.quantity) AS quantity
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       JOIN product p ON p.id = si.product_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY p.id, p.name
       ORDER BY total DESC`,
      [storeId, from, to],
    );

    const grandTotal = rows.reduce((sum, r) => sum + Number(r.total), 0);
    let cumulative = 0;
    return rows.map((r) => {
      const total = Number(r.total);
      cumulative += total;
      const cumulativePercent = grandTotal > 0 ? (cumulative / grandTotal) * 100 : 0;
      const abcClass = cumulativePercent <= 80 ? 'A' : cumulativePercent <= 95 ? 'B' : 'C';
      return { name: r.name, total, quantity: Number(r.quantity), cumulativePercent, abcClass };
    });
  }

  /** Repartição por forma de pagamento + bandeira do cartão, quando houver. */
  async paymentMethods(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ method: string; card_brand: string | null; total: string }>(
      `SELECT sp.method, sp.card_brand, SUM(sp.amount) AS total
       FROM sale s JOIN sale_payment sp ON sp.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY sp.method, sp.card_brand
       ORDER BY total DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({ method: r.method, cardBrand: r.card_brand, total: Number(r.total) }));
  }

  /** Quanto cada adquirente cobrou em taxa no período — taxa = bruto - líquido. */
  async acquirerFees(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{
      acquirer_name: string | null;
      gross: string;
      net: string;
      fee: string;
      transaction_count: string;
    }>(
      `SELECT a.name AS acquirer_name,
              SUM(COALESCE(sp.gross_amount, sp.amount)) AS gross,
              SUM(COALESCE(sp.net_amount, sp.amount)) AS net,
              SUM(COALESCE(sp.gross_amount, sp.amount) - COALESCE(sp.net_amount, sp.amount)) AS fee,
              COUNT(*) AS transaction_count
       FROM sale s
       JOIN sale_payment sp ON sp.sale_id = s.id
       JOIN acquirer a ON a.id = sp.acquirer_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY a.name
       ORDER BY fee DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({
      acquirerName: r.acquirer_name,
      gross: Number(r.gross),
      net: Number(r.net),
      fee: Number(r.fee),
      feePercent: Number(r.gross) > 0 ? (Number(r.fee) / Number(r.gross)) * 100 : 0,
      transactionCount: Number(r.transaction_count),
    }));
  }

  /**
   * DRE do mês: lucro líquido = receita − CMV − despesas fixas − despesas
   * variáveis − taxas de adquirente. Receita/CMV/taxa vêm das vendas
   * fechadas no mês (regime de competência, mesma base dos outros
   * relatórios); despesas vêm do que foi efetivamente pago no mês (regime
   * de caixa) — mistura intencional, é o que bate com "quanto sobrou esse
   * mês" pra uma loja desse porte. dre_category de cada conta paga é quem
   * decide o grupo — vem sempre do plano de contas (chart_of_account).
   */
  async dre(storeId: string, month?: string) {
    const { from, to, month: resolvedMonth } = monthRange(month);

    const { rows: salesRows } = await this.pool.query<{ revenue: string; cogs: string }>(
      `SELECT COALESCE(SUM(si.total), 0) AS revenue, COALESCE(SUM(si.quantity * si.cost_at_sale_time), 0) AS cogs
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3`,
      [storeId, from, to],
    );

    const { rows: feeRows } = await this.pool.query<{ fee: string }>(
      `SELECT COALESCE(SUM(COALESCE(sp.gross_amount, sp.amount) - COALESCE(sp.net_amount, sp.amount)), 0) AS fee
       FROM sale s JOIN sale_payment sp ON sp.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3`,
      [storeId, from, to],
    );

    const { rows: expenseRows } = await this.pool.query<{ dre_group: string; total: string }>(
      `SELECT a.dre_category AS dre_group, SUM(ft.amount) AS total
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       WHERE a.store_id = $1 AND ft.reversed_at IS NULL AND ft.paid_at BETWEEN $2 AND $3
         AND NOT ${PURCHASE_PAYMENT}
       GROUP BY a.dre_category`,
      [storeId, from, to],
    );
    const byGroup = new Map(expenseRows.map((r) => [r.dre_group, Number(r.total)]));

    const revenue = Number(salesRows[0].revenue) + (byGroup.get('revenue') ?? 0);
    // Avarias e perdas (quebrou, venceu...) valem o custo do produto no dia.
    const { rows: lossRows } = await this.pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(-m.quantity * COALESCE(m.unit_cost, 0)), 0) AS total
       FROM stock_movement m
       WHERE m.store_id = $1 AND m.type = 'LOSS' AND m.created_at_client BETWEEN $2 AND $3 AND ${LOSS_NOT_UNDONE}`,
      [storeId, from, to],
    );
    const losses = Number(lossRows[0].total);
    const cogs = Number(salesRows[0].cogs) + (byGroup.get('cogs') ?? 0) + losses;
    const acquirerFee = Number(feeRows[0].fee) + (byGroup.get('acquirer_fee') ?? 0);
    const fixedExpense = byGroup.get('fixed_expense') ?? 0;
    const variableExpense = byGroup.get('variable_expense') ?? 0;
    const salesTax = byGroup.get('sales_tax') ?? 0;
    const nonrecurringExpense = byGroup.get('nonrecurring_expense') ?? 0;
    // Receita líquida = o que sobra da venda depois do imposto e da taxa do cartão.
    const netRevenue = revenue - salesTax - acquirerFee;
    const grossProfit = netRevenue - cogs;
    // Resultado da operação do mês (sem os gastos que não se repetem).
    const operatingProfit = grossProfit - fixedExpense - variableExpense;
    const netProfit = operatingProfit - nonrecurringExpense;

    // Detalhe de cada grupo por categoria (aluguel, energia, freelancer...).
    const { rows: detailRows } = await this.pool.query<{ dre_group: string; name: string; total: string }>(
      `SELECT a.dre_category AS dre_group, COALESCE(c.name, 'Sem categoria') AS name, SUM(ft.amount) AS total
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       LEFT JOIN chart_of_account c ON c.id = a.chart_of_account_id
       WHERE a.store_id = $1 AND ft.reversed_at IS NULL AND ft.paid_at BETWEEN $2 AND $3
         AND NOT ${PURCHASE_PAYMENT}
       GROUP BY a.dre_category, c.name
       ORDER BY SUM(ft.amount) DESC`,
      [storeId, from, to],
    );
    const details: Record<string, { name: string; total: number }[]> = {};
    for (const r of detailRows) (details[r.dre_group] ??= []).push({ name: r.name, total: Number(r.total) });
    (details.cogs ??= []).unshift({ name: 'Custo dos produtos vendidos', total: Number(salesRows[0].cogs) });
    if (losses > 0) details.cogs.push({ name: 'Avarias e perdas', total: losses });
    (details.revenue ??= []).unshift({ name: 'Vendas', total: Number(salesRows[0].revenue) });
    (details.acquirer_fee ??= []).unshift({ name: 'Taxas das vendas no cartão/Pix', total: Number(feeRows[0].fee) });

    // Uso pessoal do dono não é despesa: mostra à parte, abaixo do lucro.
    const { rows: drawRows } = await this.pool.query<{ total: string }>(
      `SELECT COALESCE(-SUM(amount), 0) AS total FROM money_movement
       WHERE store_id = $1 AND kind = 'owner_draw' AND reversed_at IS NULL AND occurred_at BETWEEN $2 AND $3`,
      [storeId, from, to],
    );
    // Retirada lançada pela conciliação bancária (pró-labore pago pela conta) soma aqui também.
    const ownerDraws = Number(drawRows[0].total) + (byGroup.get('owner_draw') ?? 0);
    // Fora do resultado: mexem no caixa, mas não são receita nem despesa.
    const loanPayments = byGroup.get('loan_payment') ?? 0;
    const loanReceived = byGroup.get('loan_received') ?? 0;
    const ownerContributions = byGroup.get('owner_contribution') ?? 0;

    return {
      month: resolvedMonth,
      revenue,
      salesTax,
      netRevenue,
      cogs,
      grossProfit,
      fixedExpense,
      variableExpense,
      acquirerFee,
      operatingProfit,
      nonrecurringExpense,
      netProfit,
      details,
      ownerDraws,
      loanPayments,
      loanReceived,
      ownerContributions,
    };
  }

  /** Quanto foi pago no período, agrupado por conta do plano de contas. */
  async byChartOfAccount(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ name: string; dre_group: string; total: string }>(
      `SELECT COALESCE(c.name, 'Sem plano de conta') AS name, a.dre_category AS dre_group, SUM(ft.amount) AS total
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       LEFT JOIN chart_of_account c ON c.id = a.chart_of_account_id
       WHERE a.store_id = $1 AND ft.reversed_at IS NULL AND ft.paid_at BETWEEN $2 AND $3
       GROUP BY c.name, a.dre_category
       ORDER BY total DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({ name: r.name, dreGroup: r.dre_group, total: Number(r.total) }));
  }

  /** Pagamentos feitos a fornecedores no período (ligados a account_payable_receivable), com filtro opcional de fornecedor. */
  async supplierPayments(storeId: string, period: Period, supplierId?: string) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{
      paid_at: Date;
      supplier_name: string | null;
      amount: string;
      method: string | null;
      due_date: Date;
    }>(
      `SELECT ft.paid_at, s.name AS supplier_name, ft.amount, ft.method, a.due_date
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       LEFT JOIN supplier s ON s.id = a.counterparty_id AND a.counterparty_type = 'supplier'
       WHERE a.store_id = $1 AND a.type = 'payable' AND ft.reversed_at IS NULL AND ft.paid_at BETWEEN $2 AND $3
         AND ($4::uuid IS NULL OR a.counterparty_id = $4)
       ORDER BY ft.paid_at DESC`,
      [storeId, from, to, supplierId ?? null],
    );
    return rows.map((r) => ({
      paidAt: r.paid_at.toISOString(),
      supplierName: r.supplier_name,
      amount: Number(r.amount),
      method: r.method,
      dueDate: r.due_date.toISOString().slice(0, 10),
    }));
  }

  /** Quanto foi comprado de cada fornecedor no período — rankeado, pra saber quem mais pesou no caixa. */
  async purchasesBySupplier(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ supplier_name: string | null; total: string; purchase_count: string }>(
      `SELECT COALESCE(s.name, 'Sem fornecedor') AS supplier_name, SUM(p.total_value) AS total, COUNT(*) AS purchase_count
       FROM purchase p
       LEFT JOIN supplier s ON s.id = p.supplier_id
       WHERE p.store_id = $1 AND p.status = 'confirmed' AND p.purchase_date BETWEEN $2::date AND $3::date
       GROUP BY s.name
       ORDER BY total DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({
      supplierName: r.supplier_name,
      total: Number(r.total),
      purchaseCount: Number(r.purchase_count),
    }));
  }

  /** Histórico de fechamentos de caixa sincronizados do PDV, com as linhas (por forma/bandeira) de cada um. */
  async cashClosingHistory(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows: closings } = await this.pool.query<{
      id: string;
      terminal_label: string;
      employee_name: string | null;
      opened_by_name: string | null;
      opened_at: Date | null;
      opening_amount: string | null;
      note: string | null;
      period_start: Date;
      period_end: Date;
      created_at: Date;
    }>(
      `SELECT cc.id, t.label AS terminal_label, u.name AS employee_name,
              ou.name AS opened_by_name, co.opened_at, COALESCE(cc.opening_amount, co.amount) AS opening_amount, cc.note,
              cc.period_start, cc.period_end, cc.created_at
       FROM cash_closing cc
       JOIN terminal t ON t.id = cc.terminal_id
       LEFT JOIN app_user u ON u.id = cc.employee_id
       LEFT JOIN cash_opening co ON co.id = cc.opening_id
       LEFT JOIN app_user ou ON ou.id = co.employee_id
       WHERE cc.store_id = $1 AND cc.created_at BETWEEN $2 AND $3
       ORDER BY cc.created_at DESC`,
      [storeId, from, to],
    );
    if (closings.length === 0) return [];

    const { rows: lines } = await this.pool.query<{
      cash_closing_id: string;
      method: string;
      card_brand: string | null;
      expected_amount: string;
      counted_amount: string;
      difference: string;
    }>(
      `SELECT cash_closing_id, method, card_brand, expected_amount, counted_amount, difference
       FROM cash_closing_line WHERE cash_closing_id = ANY($1::uuid[])`,
      [closings.map((c) => c.id)],
    );

    return closings.map((c) => ({
      id: c.id,
      terminalLabel: c.terminal_label,
      employeeName: c.employee_name,
      openedByName: c.opened_by_name,
      openedAt: c.opened_at?.toISOString() ?? null,
      openingAmount: c.opening_amount != null ? Number(c.opening_amount) : null,
      note: c.note,
      periodStart: c.period_start.toISOString(),
      periodEnd: c.period_end.toISOString(),
      createdAt: c.created_at.toISOString(),
      lines: lines
        .filter((l) => l.cash_closing_id === c.id)
        .map((l) => ({
          method: l.method,
          cardBrand: l.card_brand,
          expectedAmount: Number(l.expected_amount),
          countedAmount: Number(l.counted_amount),
          difference: Number(l.difference),
        })),
    }));
  }

  /** Faturamento por categoria, no período — mesma lógica da curva ABC, só agrupando por categoria em vez de produto. */
  async salesByCategory(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{ category_name: string | null; total: string; quantity: string }>(
      `SELECT COALESCE(c.name, 'Sem categoria') AS category_name, SUM(si.total) AS total, SUM(si.quantity) AS quantity
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       JOIN product p ON p.id = si.product_id
       LEFT JOIN product_category c ON c.id = p.category_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY c.name
       ORDER BY total DESC`,
      [storeId, from, to],
    );
    return rows.map((r) => ({ categoryName: r.category_name, total: Number(r.total), quantity: Number(r.quantity) }));
  }

  /**
   * Sugestão de pedido de compra: giro diário de cada produto no período
   * escolhido (sem janela fixa — o usuário decide, já que o ritmo de
   * compra varia de loja pra loja), comparado ao estoque atual. Sugere
   * repor o suficiente pra cobrir o mesmo período de novo, e também
   * aponta quem não vendeu nada — candidato a não comprar mais.
   */
  async purchaseCycleDays(storeId: string): Promise<number> {
    const { rows } = await this.pool.query<{ d: number }>(`SELECT purchase_cycle_days AS d FROM store WHERE id = $1`, [storeId]);
    return rows[0]?.d ?? 7;
  }

  async setPurchaseCycleDays(storeId: string, days: number): Promise<number> {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new BadRequestException('Ciclo de compra deve ser de 1 a 90 dias');
    await this.pool.query(`UPDATE store SET purchase_cycle_days = $2 WHERE id = $1`, [storeId, days]);
    return days;
  }

  async purchaseSuggestions(
    storeId: string,
    days: number,
    filters: { supplierId?: string; productId?: string; categoryId?: string } = {},
  ) {
    const cycleDays = await this.purchaseCycleDays(storeId);
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      stock_qty_cached: string;
      quantity_sold: string | null;
      last_supplier_id: string | null;
      last_supplier_name: string | null;
    }>(
      `SELECT p.id, p.name, p.stock_qty_cached,
              (SELECT SUM(si.quantity) FROM sale_item si JOIN sale s ON s.id = si.sale_id
               WHERE si.product_id = p.id AND s.status = 'closed' AND s.closed_at >= now() - ($2 || ' days')::interval) AS quantity_sold,
              ls.supplier_id AS last_supplier_id, sup.name AS last_supplier_name
       FROM product p
       LEFT JOIN LATERAL (
         SELECT pur.supplier_id FROM purchase_item pi
         JOIN purchase pur ON pur.id = pi.purchase_id
         WHERE pi.product_id = p.id
         ORDER BY pur.purchase_date DESC LIMIT 1
       ) ls ON true
       LEFT JOIN supplier sup ON sup.id = ls.supplier_id
       WHERE p.store_id = $1 AND p.active = true AND p.deleted_at IS NULL AND p.is_combo = false
         AND ($3::uuid IS NULL OR p.id = $3)
         AND ($4::uuid IS NULL OR ls.supplier_id = $4)
         AND ($5::uuid IS NULL OR p.category_id = $5)
       ORDER BY p.name`,
      [storeId, days, filters.productId ?? null, filters.supplierId ?? null, filters.categoryId ?? null],
    );

    return rows.map((r) => {
      const quantitySold = Number(r.quantity_sold ?? 0);
      const currentStock = Number(r.stock_qty_cached);
      const { dailyVelocity, perCycle, daysOfStockRemaining, suggestedOrderQty } = suggestionMath({
        quantitySold,
        days,
        cycleDays,
        currentStock,
      });

      return {
        productId: r.id,
        productName: r.name,
        currentStock,
        quantitySold,
        dailyVelocity,
        perCycle,
        cycleDays,
        daysOfStockRemaining,
        suggestedOrderQty,
        lastSupplierId: r.last_supplier_id,
        lastSupplierName: r.last_supplier_name,
        isDeadStock: quantitySold === 0 && currentStock > 0,
      };
    });
  }

  /**
   * Cruza giro (vendas no período) com margem — classifica em 4 grupos
   * pela mediana de cada eixo (sem limiar fixo, se adapta ao catálogo de
   * cada loja): isca (giro alto, margem baixa), manter (giro e margem
   * altos), promover (giro baixo, margem boa) e revisar (os dois baixos).
   */
  async turnoverMargin(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      quantity: string;
      total: string;
      price_sale: string;
      cost_avg: string;
    }>(
      `SELECT p.id, p.name, SUM(si.quantity) AS quantity, SUM(si.total) AS total, p.price_sale, p.cost_avg
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       JOIN product p ON p.id = si.product_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
       GROUP BY p.id, p.name, p.price_sale, p.cost_avg`,
      [storeId, from, to],
    );

    const items = rows.map((r) => {
      const priceSale = Number(r.price_sale);
      const costAvg = Number(r.cost_avg);
      const marginPercent = priceSale > 0 ? ((priceSale - costAvg) / priceSale) * 100 : 0;
      return { productId: r.id, productName: r.name, quantity: Number(r.quantity), total: Number(r.total), marginPercent };
    });
    if (items.length === 0) return [];

    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    };
    const medianQuantity = median(items.map((i) => i.quantity));
    const medianMargin = median(items.map((i) => i.marginPercent));

    return items.map((i) => {
      const highVelocity = i.quantity >= medianQuantity;
      const highMargin = i.marginPercent >= medianMargin;
      const quadrant = highVelocity && !highMargin ? 'attraction' : highVelocity && highMargin ? 'core' : !highVelocity && highMargin ? 'promote' : 'review';
      return { ...i, quadrant };
    });
  }

  /**
   * Estoque em R$: quantidade atual × custo (custo médio; sem ele, o último custo)
   * e × preço de venda, por produto. Combos ficam de fora (não têm estoque próprio);
   * estoque negativo vale zero nas somas — o painel avisa à parte.
   */
  async stockValue(storeId: string) {
    const { rows } = await this.pool.query<{
      productId: string;
      productName: string;
      categoryId: string | null;
      categoryName: string | null;
      groupName: string | null;
      quantity: number;
      unitCost: number;
      unitPrice: number;
    }>(
      `SELECT p.id AS "productId", p.name AS "productName",
              c.id AS "categoryId",
              CASE WHEN parent.id IS NULL THEN c.name ELSE parent.name || ' › ' || c.name END AS "categoryName",
              COALESCE(parent.name, c.name) AS "groupName",
              p.stock_qty_cached::float8 AS quantity,
              COALESCE(NULLIF(p.cost_avg, 0), p.cost_last, 0)::float8 AS "unitCost",
              p.price_sale::float8 AS "unitPrice"
       FROM product p
       LEFT JOIN product_category c ON c.id = p.category_id
       LEFT JOIN product_category parent ON parent.id = c.parent_id
       WHERE p.store_id = $1 AND p.active AND p.deleted_at IS NULL AND NOT p.is_combo
       ORDER BY p.name`,
      [storeId],
    );
    return rows.map((r) => {
      const qty = Math.max(r.quantity, 0);
      return {
        ...r,
        categoryName: r.categoryName ?? 'Sem categoria',
        groupName: r.groupName ?? 'Sem categoria',
        costTotal: Math.round(qty * r.unitCost * 100) / 100,
        saleTotal: Math.round(qty * r.unitPrice * 100) / 100,
      };
    });
  }

  /** Variação do custo de compra e margem (de hoje e das vendas do período) por produto. */
  async costMargins(storeId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows } = await this.pool.query(
      `WITH buys AS (
         SELECT pi.product_id, pi.unit_cost, row_number() OVER (PARTITION BY pi.product_id ORDER BY pu.purchase_date DESC, pu.created_at DESC) AS n
         FROM purchase_item pi JOIN purchase pu ON pu.id = pi.purchase_id
         WHERE pu.store_id = $1 AND pu.status = 'confirmed' AND pi.unit_cost > 0
           AND pu.purchase_date BETWEEN ($2::timestamptz AT TIME ZONE $4)::date AND ($3::timestamptz AT TIME ZONE $4)::date
       ), b AS (
         SELECT product_id, min(unit_cost) AS min_cost, max(unit_cost) AS max_cost,
                max(unit_cost) FILTER (WHERE n = 1) AS latest, max(unit_cost) FILTER (WHERE n = 2) AS previous
         FROM buys GROUP BY product_id
       ), v AS (
         SELECT si.product_id, sum(si.quantity) AS qty, sum(si.total) AS revenue, sum(si.quantity * si.cost_at_sale_time) AS cogs
         FROM sale s JOIN sale_item si ON si.sale_id = s.id
         WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at BETWEEN $2 AND $3
         GROUP BY si.product_id
       )
       SELECT p.id AS "productId", p.name AS "productName", p.stock_qty_cached::float8 AS stock, p.price_sale::float8 AS price,
              p.cost_last::float8 AS "costLast", p.cost_avg::float8 AS "costAvg",
              b.min_cost::float8 AS "minCost", b.max_cost::float8 AS "maxCost", b.latest::float8 AS "latestCost", b.previous::float8 AS "previousCost",
              COALESCE(v.qty, 0)::float8 AS "soldQty", COALESCE(v.revenue, 0)::float8 AS revenue, COALESCE(v.cogs, 0)::float8 AS cogs
       FROM product p LEFT JOIN b ON b.product_id = p.id LEFT JOIN v ON v.product_id = p.id
       -- produto já excluído só aparece se vendeu no período, para o total bater com o DRE
       WHERE p.store_id = $1 AND ((p.deleted_at IS NULL AND p.active AND NOT p.pdv_hidden) OR v.product_id IS NOT NULL)
       ORDER BY p.name`,
      [storeId, from, to, STORE_TIME_ZONE],
    );
    return rows;
  }

  /** Um produto: compra a compra, e as vendas separadas pelo custo que valia em cada uma. */
  async costDetail(storeId: string, productId: string, period: Period) {
    const { from, to } = resolveRange(period);
    const { rows: purchases } = await this.pool.query(
      `SELECT pu.id AS "purchaseId", to_char(pu.purchase_date, 'YYYY-MM-DD') AS date, s.name AS "supplierName",
              pi.quantity::float8 AS quantity, pi.unit_cost::float8 AS "unitCost"
       FROM purchase_item pi JOIN purchase pu ON pu.id = pi.purchase_id LEFT JOIN supplier s ON s.id = pu.supplier_id
       WHERE pu.store_id = $1 AND pi.product_id = $2 AND pu.status = 'confirmed'
         AND pu.purchase_date BETWEEN ($3::timestamptz AT TIME ZONE $5)::date AND ($4::timestamptz AT TIME ZONE $5)::date
       ORDER BY pu.purchase_date DESC, pu.created_at DESC`,
      [storeId, productId, from, to, STORE_TIME_ZONE],
    );
    const { rows: sales } = await this.pool.query(
      `SELECT round(si.cost_at_sale_time, 2)::float8 AS "unitCost", sum(si.quantity)::float8 AS quantity, sum(si.total)::float8 AS revenue,
              to_char(min(s.closed_at AT TIME ZONE $5), 'YYYY-MM-DD') AS "firstDay", to_char(max(s.closed_at AT TIME ZONE $5), 'YYYY-MM-DD') AS "lastDay"
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND si.product_id = $2 AND s.status = 'closed' AND s.closed_at BETWEEN $3 AND $4
       GROUP BY 1 ORDER BY max(s.closed_at) DESC`,
      [storeId, productId, from, to, STORE_TIME_ZONE],
    );
    return { purchases, sales };
  }

  staleCosts(storeId: string) {
    return staleDerivedCosts(this.pool, storeId);
  }

  async refreshCosts(storeId: string, userId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const changed = await propagateCosts(client, storeId, undefined, userId);
      await client.query('COMMIT');
      return { changed };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

interface SaleHeaderRow {
  id: string;
  status: string;
  type: string;
  tab_label: string | null;
  opened_at: Date;
  closed_at: Date | null;
  employee: string | null;
  terminal: string | null;
  customer: string | null;
}

const SALE_HEADER_SQL = `SELECT s.id, s.status, s.type, s.tab_label, s.opened_at, s.closed_at,
       u.name AS employee, t.label AS terminal, c.name AS customer
  FROM sale s
  LEFT JOIN app_user u ON u.id = s.employee_id
  LEFT JOIN terminal t ON t.id = s.terminal_id
  LEFT JOIN customer c ON c.id = s.customer_id`;
