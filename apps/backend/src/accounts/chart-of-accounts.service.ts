import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateChartOfAccountInput, UpdateChartOfAccountInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

interface ChartOfAccountRow {
  id: string;
  name: string;
  dre_group: string;
  active: boolean;
}

function toDto(row: ChartOfAccountRow) {
  return { id: row.id, name: row.name, dreGroup: row.dre_group, active: row.active };
}

@Injectable()
export class ChartOfAccountsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string, includeInactive = false) {
    const { rows } = await this.pool.query<ChartOfAccountRow>(
      `SELECT id, name, dre_group, active FROM chart_of_account
       WHERE store_id = $1 AND ($2 OR active)
       ORDER BY dre_group, name`,
      [storeId, includeInactive],
    );
    return rows.map(toDto);
  }

  async create(storeId: string, dto: CreateChartOfAccountInput) {
    const { rows } = await this.pool.query<ChartOfAccountRow>(
      `INSERT INTO chart_of_account (store_id, name, dre_group) VALUES ($1, $2, $3) RETURNING id, name, dre_group, active`,
      [storeId, dto.name, dto.dreGroup],
    );
    return toDto(rows[0]);
  }

  async update(storeId: string, id: string, dto: UpdateChartOfAccountInput) {
    const { rows } = await this.pool.query<ChartOfAccountRow>(
      `UPDATE chart_of_account SET
         name = COALESCE($3, name),
         active = COALESCE($4, active)
       WHERE store_id = $1 AND id = $2
       RETURNING id, name, dre_group, active`,
      [storeId, id, dto.name ?? null, dto.active ?? null],
    );
    if (!rows[0]) throw new NotFoundException('Conta do plano de contas não encontrada');
    return toDto(rows[0]);
  }
}
