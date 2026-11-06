import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class BrandingService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Fase 1 is single-store, so this returns the one store's branding with
   * no identifier needed. Multi-tenant (Fase 4) adds a store slug/subdomain
   * here — swapping a client's look stays a data change, not a code one
   * (see infra/migrations/003_store_branding.sql).
   */
  async getBranding() {
    const { rows } = await this.pool.query(
      `SELECT name, logo_url AS "logoUrl", primary_color AS "primaryColor", accent_color AS "accentColor"
       FROM store ORDER BY created_at LIMIT 1`,
    );
    return rows[0] ?? null;
  }
}
