import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class AlertsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async dismissed(storeId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ k: string }>(
      `SELECT alert_key AS k FROM alert_dismissal WHERE store_id = $1 AND dismissed_at > now() - interval '180 days'`,
      [storeId],
    );
    return rows.map((r) => r.k);
  }

  async dismiss(storeId: string, userId: string | undefined, key: string) {
    await this.pool.query(
      `INSERT INTO alert_dismissal (store_id, alert_key, user_id) VALUES ($1, $2, $3)
       ON CONFLICT (store_id, alert_key) DO UPDATE SET dismissed_at = now(), user_id = EXCLUDED.user_id`,
      [storeId, key, userId ?? null],
    );
  }

  async undismiss(storeId: string, key: string) {
    await this.pool.query(`DELETE FROM alert_dismissal WHERE store_id = $1 AND alert_key = $2`, [storeId, key]);
  }

  /** Comandas que ficaram abertas de um dia para o outro (ou mais de 8 h). */
  async openTabs(storeId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      tabLabel: string | null;
      openedAt: string;
      employeeName: string | null;
      terminalLabel: string | null;
      total: number;
    }>(
      `SELECT s.id, s.tab_label AS "tabLabel", s.opened_at AS "openedAt", u.name AS "employeeName",
              t.label AS "terminalLabel",
              COALESCE((SELECT sum(si.total) FROM sale_item si WHERE si.sale_id = s.id), 0)::float8 AS total
       FROM sale s
       LEFT JOIN app_user u ON u.id = s.employee_id
       LEFT JOIN terminal t ON t.id = s.terminal_id
       WHERE s.store_id = $1 AND s.status = 'open' AND s.type = 'comanda'
         AND (s.opened_at < now() - interval '8 hours' OR s.opened_at::date < current_date)
       ORDER BY s.opened_at`,
      [storeId],
    );
    return rows;
  }
}
