import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class TerminalsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT id, label, app_version AS "appVersion", last_sync_at AS "lastSyncAt",
              last_pull_at AS "lastPullAt", last_push_at AS "lastPushAt",
              last_push_error AS "lastPushError", last_push_failed AS "lastPushFailed",
              (SELECT max(s.closed_at) FROM sale s WHERE s.terminal_id = t.id AND s.status = 'closed') AS "lastSaleAt",
              (SELECT max(c.created_at) FROM cash_closing c WHERE c.terminal_id = t.id) AS "lastClosingAt",
              (SELECT count(*)::int FROM cash_closing c WHERE c.terminal_id = t.id AND c.created_at > now() - interval '7 days') AS "closings7d"
       FROM terminal t WHERE store_id = $1 ORDER BY label`,
      [storeId],
    );
    return rows;
  }

  /** apiKey is only ever returned here, at creation — store it in the PDV's terminal_config right away. */
  async create(storeId: string, label: string) {
    const apiKey = randomBytes(32).toString('hex');
    const { rows } = await this.pool.query(
      `INSERT INTO terminal (store_id, label, api_key) VALUES ($1, $2, $3) RETURNING id, label, api_key AS "apiKey"`,
      [storeId, label, apiKey],
    );
    return rows[0];
  }
}
