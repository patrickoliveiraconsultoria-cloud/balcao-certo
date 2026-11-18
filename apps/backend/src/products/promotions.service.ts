import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreatePromotionInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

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
