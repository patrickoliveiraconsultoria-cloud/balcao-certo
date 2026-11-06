import { Inject, Injectable } from '@nestjs/common';
import type { CreateProductCategoryInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class CategoriesService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT id, name, parent_id AS "parentId" FROM product_category WHERE store_id = $1 ORDER BY name`,
      [storeId],
    );
    return rows;
  }

  async create(storeId: string, dto: CreateProductCategoryInput) {
    const { rows } = await this.pool.query(
      `INSERT INTO product_category (store_id, name, parent_id) VALUES ($1, $2, $3)
       RETURNING id, name, parent_id AS "parentId"`,
      [storeId, dto.name, dto.parentId ?? null],
    );
    return rows[0];
  }
}
