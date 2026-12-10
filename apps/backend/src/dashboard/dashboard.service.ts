import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null; // null = "sem base de comparação", não 0%/∞%
  return ((current - previous) / previous) * 100;
}

@Injectable()
export class DashboardService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Venda do dia — soma e contagem de vendas fechadas hoje, no fuso do servidor. */
  async todaySales(storeId: string) {
    const { rows } = await this.pool.query<{ total: string | null; count: string }>(
      `SELECT COALESCE(SUM(si.total), 0) AS total, COUNT(DISTINCT s.id) AS count
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at >= date_trunc('day', now())`,
      [storeId],
    );
    return { total: Number(rows[0].total), salesCount: Number(rows[0].count) };
  }

  /**
   * KPIs do topo do dashboard — hoje/semana/mês, cada um comparado com o
   * período anterior ATÉ O MESMO PONTO (ontem até esta hora, semana passada
   * até este dia/hora, mês passado até este dia/hora). Comparar o dia em
   * andamento com o dia inteiro de ontem dava "-100%" toda manhã.
   */
  async summary(storeId: string) {
    const { rows } = await this.pool.query<Record<string, string>>(
      `SELECT
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('day', now())), 0) AS today,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('day', now() - interval '1 day') AND s.closed_at < now() - interval '1 day'), 0) AS yesterday,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('week', now())), 0) AS this_week,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('week', now() - interval '7 days') AND s.closed_at < now() - interval '7 days'), 0) AS last_week,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('month', now())), 0) AS this_month,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('month', now() - interval '1 month') AND s.closed_at < now() - interval '1 month'), 0) AS last_month
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed'`,
      [storeId],
    );

    const r = rows[0];
    const today = Number(r.today);
    const yesterday = Number(r.yesterday);
    const thisWeek = Number(r.this_week);
    const lastWeek = Number(r.last_week);
    const thisMonth = Number(r.this_month);
    const lastMonth = Number(r.last_month);

    return {
      today: { total: today, previousTotal: yesterday, changePercent: pctChange(today, yesterday) },
      thisWeek: { total: thisWeek, previousTotal: lastWeek, changePercent: pctChange(thisWeek, lastWeek) },
      thisMonth: { total: thisMonth, previousTotal: lastMonth, changePercent: pctChange(thisMonth, lastMonth) },
    };
  }

  /** Série diária pro gráfico de vendas ao longo do tempo. */
  async salesByDay(storeId: string, days: number) {
    const { rows } = await this.pool.query<{ day: string; total: string }>(
      // Todos os dias do período, inclusive os sem venda (zero) — senão o
      // gráfico pulava dias e ligava pontos distantes como se houvesse venda.
      `SELECT d.day::date::text AS day, COALESCE(SUM(si.total), 0) AS total
       FROM generate_series(date_trunc('day', now()) - (($2::int - 1) || ' days')::interval, date_trunc('day', now()), interval '1 day') AS d(day)
       LEFT JOIN sale s ON s.store_id = $1 AND s.status = 'closed'
         AND s.closed_at >= d.day AND s.closed_at < d.day + interval '1 day'
       LEFT JOIN sale_item si ON si.sale_id = s.id
       GROUP BY d.day
       ORDER BY d.day`,
      [storeId, Math.min(Math.max(Math.trunc(days), 1), 366)],
    );
    return rows.map((r) => ({ day: r.day, total: Number(r.total) }));
  }

  /** Produtos mais vendidos por faturamento, no período informado. */
  async topProducts(storeId: string, days: number, limit: number) {
    const { rows } = await this.pool.query<{ name: string; total: string; quantity: string }>(
      `SELECT p.name, SUM(si.total) AS total, SUM(si.quantity) AS quantity
       FROM sale s
       JOIN sale_item si ON si.sale_id = s.id
       JOIN product p ON p.id = si.product_id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at >= now() - ($2 || ' days')::interval
       GROUP BY p.id, p.name
       ORDER BY total DESC
       LIMIT $3`,
      [storeId, days, limit],
    );
    return rows.map((r) => ({ name: r.name, total: Number(r.total), quantity: Number(r.quantity) }));
  }

  /** Repartição do faturamento por forma de pagamento, no período informado. */
  async salesByMethod(storeId: string, days: number) {
    const { rows } = await this.pool.query<{ method: string; total: string }>(
      `SELECT sp.method, SUM(sp.amount) AS total
       FROM sale s
       JOIN sale_payment sp ON sp.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at >= now() - ($2 || ' days')::interval
       GROUP BY sp.method
       ORDER BY total DESC`,
      [storeId, days],
    );
    return rows.map((r) => ({ method: r.method, total: Number(r.total) }));
  }

  /** Produtos no ou abaixo do estoque mínimo — mesmo alerta que o PDV usa, só que pra loja inteira. */
  async lowStock(storeId: string, limit: number) {
    const { rows } = await this.pool.query<{ name: string; stock: string; stock_min: string }>(
      `SELECT name, stock_qty_cached AS stock, stock_min
       FROM product
       WHERE store_id = $1 AND active = true AND deleted_at IS NULL AND stock_min > 0 AND stock_qty_cached <= stock_min
       ORDER BY (stock_qty_cached - stock_min) ASC
       LIMIT $2`,
      [storeId, limit],
    );
    return rows.map((r) => ({ name: r.name, stock: Number(r.stock), stockMin: Number(r.stock_min) }));
  }

  /**
   * Quebras de caixa: fechamentos com diferença (sobra ou falta) em alguma
   * linha, nos últimos `days` dias — o alerta do painel principal. Cada um
   * traz onde foi a diferença (forma/bandeira), quem abriu/fechou o turno
   * e a justificativa escrita no PDV. É também o histórico pra cruzar com
   * a contagem de estoque depois.
   */
  async cashDiscrepancies(storeId: string, days: number) {
    const { rows } = await this.pool.query<{
      id: string;
      created_at: Date;
      terminal_label: string;
      closed_by: string | null;
      opened_by: string | null;
      note: string | null;
      lines: { method: string; cardBrand: string | null; expectedAmount: string; countedAmount: string; difference: string }[];
    }>(
      `SELECT cc.id, cc.created_at, t.label AS terminal_label, u.name AS closed_by, ou.name AS opened_by, cc.note,
              json_agg(json_build_object(
                'method', l.method, 'cardBrand', l.card_brand, 'expectedAmount', l.expected_amount,
                'countedAmount', l.counted_amount, 'difference', l.difference
              ) ORDER BY l.method, l.card_brand) AS lines
       FROM cash_closing cc
       JOIN terminal t ON t.id = cc.terminal_id
       JOIN cash_closing_line l ON l.cash_closing_id = cc.id AND abs(l.difference) >= 0.01
       LEFT JOIN app_user u ON u.id = cc.employee_id
       LEFT JOIN cash_opening co ON co.id = cc.opening_id
       LEFT JOIN app_user ou ON ou.id = co.employee_id
       WHERE cc.store_id = $1 AND cc.created_at >= now() - make_interval(days => $2)
       GROUP BY cc.id, t.label, u.name, ou.name
       ORDER BY cc.created_at DESC`,
      [storeId, days],
    );
    return rows.map((r) => {
      const lines = r.lines.map((l) => ({
        method: l.method,
        cardBrand: l.cardBrand,
        expectedAmount: Number(l.expectedAmount),
        countedAmount: Number(l.countedAmount),
        difference: Number(l.difference),
      }));
      return {
        id: r.id,
        createdAt: r.created_at.toISOString(),
        terminalLabel: r.terminal_label,
        closedBy: r.closed_by,
        openedBy: r.opened_by,
        note: r.note,
        totalDifference: lines.reduce((sum, l) => sum + l.difference, 0),
        lines,
      };
    });
  }

  /**
   * Produtos vendidos com estoque negativo: estoque atual abaixo de zero e
   * venda nos últimos `days` dias. O PDV nunca bloqueia venda por estoque
   * (ver docs/ARCHITECTURE.md) — esse alerta é o contrapeso: avisa pra
   * conferir o estoque real desses itens. Traz a última venda, compra e
   * contagem/ajuste pra ajudar a achar a causa (compra não lançada? nunca
   * contado?).
   */
  async negativeStock(storeId: string, days: number) {
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      stock: string;
      sold_qty: string;
      last_sale_at: Date;
      last_adjust_at: Date | null;
      last_purchase_at: Date | null;
    }>(
      `SELECT p.id, p.name, p.stock_qty_cached AS stock,
              COALESCE(-SUM(m.quantity) FILTER (
                WHERE m.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT') AND m.created_at_client >= now() - make_interval(days => $2)
              ), 0) AS sold_qty,
              MAX(m.created_at_client) FILTER (WHERE m.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT')) AS last_sale_at,
              MAX(m.created_at_client) FILTER (WHERE m.type IN ('INVENTORY_ADJUST', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'LOSS')) AS last_adjust_at,
              MAX(m.created_at_client) FILTER (WHERE m.type = 'PURCHASE_IN') AS last_purchase_at
       FROM product p
       JOIN stock_movement m ON m.product_id = p.id
       WHERE p.store_id = $1 AND p.active = true AND p.deleted_at IS NULL AND p.stock_qty_cached < 0
       GROUP BY p.id
       HAVING MAX(m.created_at_client) FILTER (WHERE m.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT'))
              >= now() - make_interval(days => $2)
       ORDER BY p.stock_qty_cached ASC`,
      [storeId, days],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      stock: Number(r.stock),
      soldQty: Number(r.sold_qty),
      lastSaleAt: r.last_sale_at.toISOString(),
      lastAdjustAt: r.last_adjust_at?.toISOString() ?? null,
      lastPurchaseAt: r.last_purchase_at?.toISOString() ?? null,
    }));
  }

  /**
   * Cadastro incompleto: produtos ativos sem preço de venda, sem custo (combo
   * não conta — custo vem dos componentes) ou sem código de barras (a menos que
   * marcados como "não tem código de barras"). Totais por motivo + os primeiros
   * itens, mais incompletos primeiro.
   */
  async incompleteProducts(storeId: string, limit: number) {
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      category_name: string | null;
      price_sale: string;
      cost_last: string;
      no_price: boolean;
      no_cost: boolean;
      no_barcode: boolean;
    }>(
      `WITH flags AS (
         SELECT p.id, p.name, c.name AS category_name, p.price_sale, p.cost_last,
                p.price_sale <= 0 AS no_price,
                (NOT p.is_combo AND p.cost_last <= 0) AS no_cost,
                (NOT p.no_barcode AND NOT p.is_combo
                 AND NOT EXISTS (SELECT 1 FROM product_barcode b WHERE b.product_id = p.id)) AS no_barcode
         FROM product p
         LEFT JOIN product_category c ON c.id = p.category_id
         WHERE p.store_id = $1 AND p.active AND p.deleted_at IS NULL
       )
       SELECT * FROM flags WHERE no_price OR no_cost OR no_barcode
       ORDER BY (no_price::int + no_cost::int + no_barcode::int) DESC, name`,
      [storeId],
    );
    return {
      totals: {
        products: rows.length,
        noPrice: rows.filter((r) => r.no_price).length,
        noCost: rows.filter((r) => r.no_cost).length,
        noBarcode: rows.filter((r) => r.no_barcode).length,
      },
      items: rows.slice(0, limit).map((r) => ({
        id: r.id,
        name: r.name,
        categoryName: r.category_name,
        priceSale: Number(r.price_sale),
        costLast: Number(r.cost_last),
        missing: [r.no_price && 'price', r.no_cost && 'cost', r.no_barcode && 'barcode'].filter(Boolean) as ('price' | 'cost' | 'barcode')[],
      })),
    };
  }
}
