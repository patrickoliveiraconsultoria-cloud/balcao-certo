import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreatePromotionInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { analyzePromotion } from './promotion-analysis.js';

interface PromotionRow {
  id: string;
  product_id: string;
  product_name: string;
  discount_type: string;
  discount_value: string;
  starts_at: Date;
  ends_at: Date | null;
  active: boolean;
}

function toDto(row: PromotionRow) {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at?.toISOString() ?? null,
    active: row.active,
  };
}

@Injectable()
export class PromotionsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string, includeInactive = false) {
    const { rows } = await this.pool.query<PromotionRow>(
      `SELECT pr.id, pr.product_id, p.name AS product_name, pr.discount_type, pr.discount_value, pr.starts_at, pr.ends_at, pr.active
       FROM promotion pr
       JOIN product p ON p.id = pr.product_id
       WHERE pr.store_id = $1 AND ($2 OR pr.active)
       ORDER BY pr.active DESC, pr.starts_at DESC`,
      [storeId, includeInactive],
    );
    return rows.map(toDto);
  }

  async create(storeId: string, dto: CreatePromotionInput) {
    const { rows: productRows } = await this.pool.query(`SELECT id FROM product WHERE store_id = $1 AND id = $2`, [
      storeId,
      dto.productId,
    ]);
    if (!productRows[0]) throw new NotFoundException('Produto não encontrado');

    const { rows } = await this.pool.query<PromotionRow>(
      `INSERT INTO promotion (store_id, product_id, discount_type, discount_value, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, COALESCE($5, now()), $6)
       RETURNING id, product_id, discount_type, discount_value, starts_at, ends_at, active`,
      [storeId, dto.productId, dto.discountType, dto.discountValue, dto.startsAt ?? null, dto.endsAt ?? null],
    );
    const { rows: productNameRows } = await this.pool.query(`SELECT name FROM product WHERE id = $1`, [dto.productId]);
    return toDto({ ...rows[0], product_name: productNameRows[0].name });
  }

  /**
   * Resultado da promoção: janela "durante" (início → fim ou agora) contra o
   * mesmo número de dias logo antes do início. Quantidade, faturamento e
   * lucro (venda − custo na hora da venda) do produto, totais e por dia
   * (série diária alinhada por dia da janela, pro gráfico), + texto de
   * análise (analyzePromotion).
   */
  async analyze(storeId: string, id: string) {
    const { rows } = await this.pool.query<PromotionRow>(
      `SELECT pr.id, pr.product_id, p.name AS product_name, pr.discount_type, pr.discount_value, pr.starts_at, pr.ends_at, pr.active
       FROM promotion pr JOIN product p ON p.id = pr.product_id
       WHERE pr.store_id = $1 AND pr.id = $2`,
      [storeId, id],
    );
    const promo = rows[0];
    if (!promo) throw new NotFoundException('Promoção não encontrada');

    const DAY = 24 * 60 * 60 * 1000;
    const start = promo.starts_at;
    const now = new Date();
    const end = promo.ends_at && promo.ends_at < now ? promo.ends_at : now;
    const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY));
    const beforeStart = new Date(start.getTime() - days * DAY);

    const window = async (from: Date, to: Date) => {
      const { rows: w } = await this.pool.query<{ day: number; qty: string; revenue: string; profit: string }>(
        `SELECT floor(extract(epoch FROM (s.closed_at - $3::timestamptz)) / 86400)::int AS day,
                SUM(si.quantity) AS qty, SUM(si.total) AS revenue,
                SUM(si.total - si.quantity * si.cost_at_sale_time) AS profit
         FROM sale_item si JOIN sale s ON s.id = si.sale_id
         WHERE s.store_id = $1 AND si.product_id = $2 AND s.status = 'closed'
           AND s.closed_at >= $3 AND s.closed_at < $4
         GROUP BY 1`,
        [storeId, promo.product_id, from, to],
      );
      const byDay = new Map(w.map((r) => [r.day, Number(r.qty)]));
      const sum = (k: 'qty' | 'revenue' | 'profit') => w.reduce((acc, r) => acc + Number(r[k]), 0);
      return { totals: { days, qty: sum('qty'), revenue: sum('revenue'), profit: sum('profit') }, byDay };
    };

    const before = await window(beforeStart, start);
    const during = await window(start, end);
    const shownDays = Math.min(days, 60);
    return {
      promotion: toDto(promo),
      period: {
        days,
        beforeFrom: beforeStart.toISOString(),
        duringFrom: start.toISOString(),
        duringTo: end.toISOString(),
      },
      before: before.totals,
      during: during.totals,
      // Últimos 60 dias de cada janela no máximo, alinhados por "dia N da janela".
      daily: Array.from({ length: shownDays }, (_, i) => {
        const day = days - shownDays + i;
        return { day: day + 1, before: before.byDay.get(day) ?? 0, during: during.byDay.get(day) ?? 0 };
      }),
      ...analyzePromotion({ before: before.totals, during: during.totals }),
    };
  }

  async deactivate(storeId: string, id: string) {
    const { rows } = await this.pool.query<PromotionRow>(
      `UPDATE promotion SET active = false WHERE store_id = $1 AND id = $2
       RETURNING id, product_id, (SELECT name FROM product WHERE id = product_id) AS product_name, discount_type, discount_value, starts_at, ends_at, active`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Promoção não encontrada');
    return toDto(rows[0]);
  }
}
