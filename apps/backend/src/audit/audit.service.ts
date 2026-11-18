import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export type AuditAction = 'create' | 'update' | 'delete' | 'sync_conflict_resolved';

interface AuditFilters {
  entityType?: string;
  userId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Registra uma alteração relevante — nunca lança se a gravação falhar
   * (auditoria não pode derrubar a operação de negócio que ela observa),
   * só loga no console nesse caso raro.
   */
  async log(params: {
    storeId: string;
    userId?: string | null;
    terminalId?: string | null;
    entityType: string;
    entityId: string;
    action: AuditAction;
    before?: unknown;
    after?: unknown;
  }) {
    try {
      await this.pool.query(
        `INSERT INTO audit_log (store_id, user_id, terminal_id, entity_type, entity_id, action, before_json, after_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          params.storeId,
          params.userId ?? null,
          params.terminalId ?? null,
          params.entityType,
          params.entityId,
          params.action,
          params.before != null ? JSON.stringify(params.before) : null,
          params.after != null ? JSON.stringify(params.after) : null,
        ],
      );
    } catch (err) {
      console.error('Falha ao gravar audit_log', err);
    }
  }

  async findAll(storeId: string, filters: AuditFilters) {
    const { rows } = await this.pool.query(
      `SELECT al.id, al.entity_type AS "entityType", al.entity_id AS "entityId", al.action,
              al.before_json AS "beforeJson", al.after_json AS "afterJson", al.created_at AS "createdAt",
              u.name AS "userName"
       FROM audit_log al
       LEFT JOIN app_user u ON u.id = al.user_id
       WHERE al.store_id = $1
         AND ($2::text IS NULL OR al.entity_type = $2)
         AND ($3::uuid IS NULL OR al.user_id = $3)
         AND ($4::timestamptz IS NULL OR al.created_at >= $4)
         AND ($5::timestamptz IS NULL OR al.created_at <= $5)
       ORDER BY al.created_at DESC
       LIMIT $6`,
      [storeId, filters.entityType ?? null, filters.userId ?? null, filters.from ?? null, filters.to ?? null, filters.limit ?? 200],
    );
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async entityTypes(storeId: string) {
    const { rows } = await this.pool.query<{ entity_type: string }>(
      `SELECT DISTINCT entity_type FROM audit_log WHERE store_id = $1 ORDER BY entity_type`,
      [storeId],
    );
    return rows.map((r) => r.entity_type);
  }
}
