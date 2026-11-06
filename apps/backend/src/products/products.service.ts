import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateProductInput, UpdateProductInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

interface ProductRow {
  id: string;
  sku: string | null;
  name: string;
  category_id: string | null;
  unit: string;
  cost_last: string;
  cost_avg: string;
  price_sale: string;
  stock_qty_cached: string;
  stock_min: string;
  is_combo: boolean;
  active: boolean;
  version: number;
  updated_at: Date;
  deleted_at: Date | null;
}

@Injectable()
export class ProductsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string, search?: string) {
    const { rows } = await this.pool.query<ProductRow>(
      `SELECT * FROM product
       WHERE store_id = $1 AND deleted_at IS NULL
         AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' OR sku ILIKE '%' || $2 || '%')
       ORDER BY name`,
      [storeId, search ?? null],
    );
    return rows.map(toProductDto);
  }

  async findOne(storeId: string, id: string) {
    const { rows } = await this.pool.query<ProductRow>(
      `SELECT * FROM product WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Produto não encontrado');
    return toProductDto(rows[0]);
  }

  async findByBarcode(storeId: string, barcode: string) {
    const { rows } = await this.pool.query<ProductRow>(
      `SELECT p.* FROM product p
       JOIN product_barcode b ON b.product_id = p.id
       WHERE p.store_id = $1 AND b.barcode = $2 AND p.deleted_at IS NULL`,
      [storeId, barcode],
    );
    if (!rows[0]) throw new NotFoundException('Produto não encontrado para esse código de barras');
    return toProductDto(rows[0]);
  }

  async create(storeId: string, dto: CreateProductInput) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<ProductRow>(
        `INSERT INTO product (store_id, sku, name, category_id, unit, cost_last, cost_avg, price_sale, stock_min)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8)
         RETURNING *`,
        [storeId, dto.sku ?? null, dto.name, dto.categoryId ?? null, dto.unit ?? 'un', dto.costLast ?? 0, dto.priceSale ?? 0, dto.stockMin ?? 0],
      );
      const product = rows[0];

      for (const barcode of dto.barcodes ?? []) {
        await client.query(
          `INSERT INTO product_barcode (product_id, barcode, is_primary) VALUES ($1, $2, $3)`,
          [product.id, barcode, barcode === dto.barcodes![0]],
        );
      }

      await client.query('COMMIT');
      return toProductDto(product);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async update(storeId: string, id: string, dto: UpdateProductInput) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<ProductRow>(
        `UPDATE product SET
           sku = COALESCE($3, sku),
           name = COALESCE($4, name),
           category_id = COALESCE($5, category_id),
           unit = COALESCE($6, unit),
           cost_last = COALESCE($7, cost_last),
           price_sale = COALESCE($8, price_sale),
           stock_min = COALESCE($9, stock_min),
           active = COALESCE($10, active),
           version = version + 1,
           updated_at = now()
         WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL
         RETURNING *`,
        [
          storeId,
          id,
          dto.sku ?? null,
          dto.name ?? null,
          dto.categoryId ?? null,
          dto.unit ?? null,
          dto.costLast ?? null,
          dto.priceSale ?? null,
          dto.stockMin ?? null,
          dto.active ?? null,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Produto não encontrado');

      if (dto.barcodes) {
        await client.query(`DELETE FROM product_barcode WHERE product_id = $1`, [id]);
        for (const [index, barcode] of dto.barcodes.entries()) {
          await client.query(
            `INSERT INTO product_barcode (product_id, barcode, is_primary) VALUES ($1, $2, $3)`,
            [id, barcode, index === 0],
          );
        }
      }

      await client.query('COMMIT');
      return toProductDto(rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async remove(storeId: string, id: string) {
    const { rows } = await this.pool.query<ProductRow>(
      `UPDATE product SET deleted_at = now(), active = false, version = version + 1
       WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL
       RETURNING *`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Produto não encontrado');
    return toProductDto(rows[0]);
  }
}

function toProductDto(row: ProductRow) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    categoryId: row.category_id,
    unit: row.unit,
    costLast: Number(row.cost_last),
    costAvg: Number(row.cost_avg),
    priceSale: Number(row.price_sale),
    stockQtyCached: Number(row.stock_qty_cached),
    stockMin: Number(row.stock_min),
    isCombo: row.is_combo,
    active: row.active,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
  };
}
