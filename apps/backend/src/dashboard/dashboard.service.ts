import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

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
}
