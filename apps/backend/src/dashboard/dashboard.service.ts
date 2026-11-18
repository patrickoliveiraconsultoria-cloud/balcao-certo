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
   * período anterior equivalente (dia anterior, semana anterior, mês
   * anterior), pra dar o "subiu/caiu X%" que o lojista pede pra enxergar
   * tendência de cara, sem abrir relatório nenhum.
   */
  async summary(storeId: string) {
    const { rows } = await this.pool.query<Record<string, string>>(
      `SELECT
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('day', now())), 0) AS today,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('day', now() - interval '1 day') AND s.closed_at < date_trunc('day', now())), 0) AS yesterday,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('week', now())), 0) AS this_week,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('week', now() - interval '7 days') AND s.closed_at < date_trunc('week', now())), 0) AS last_week,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('month', now())), 0) AS this_month,
         COALESCE(SUM(si.total) FILTER (WHERE s.closed_at >= date_trunc('month', now() - interval '1 month') AND s.closed_at < date_trunc('month', now())), 0) AS last_month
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
      `SELECT date_trunc('day', s.closed_at)::date AS day, SUM(si.total) AS total
       FROM sale s JOIN sale_item si ON si.sale_id = s.id
       WHERE s.store_id = $1 AND s.status = 'closed' AND s.closed_at >= now() - ($2 || ' days')::interval
       GROUP BY day
       ORDER BY day`,
      [storeId, days],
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
       WHERE store_id = $1 AND active = true AND deleted_at IS NULL AND stock_qty_cached <= stock_min
       ORDER BY (stock_qty_cached - stock_min) ASC
       LIMIT $2`,
      [storeId, limit],
    );
    return rows.map((r) => ({ name: r.name, stock: Number(r.stock), stockMin: Number(r.stock_min) }));
  }
}
