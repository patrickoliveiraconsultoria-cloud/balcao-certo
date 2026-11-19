import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateProductInput, StockAdjustmentInput, UpdateProductInput } from '@pata-beer/shared-types';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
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
  ncm: string | null;
  cest: string | null;
  icms_origin: string | null;
  no_barcode: boolean;
  version: number;
  updated_at: Date;
  deleted_at: Date | null;
}

@Injectable()
export class ProductsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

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

  async create(storeId: string, dto: CreateProductInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<ProductRow>(
        `INSERT INTO product (store_id, sku, name, category_id, unit, cost_last, cost_avg, price_sale, stock_min, ncm, cest, icms_origin, no_barcode)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          storeId,
          dto.sku ?? null,
          dto.name,
          dto.categoryId ?? null,
          dto.unit ?? 'un',
          dto.costLast,
          dto.priceSale,
          dto.stockMin ?? 0,
          dto.ncm ?? null,
          dto.cest ?? null,
          dto.icmsOrigin ?? null,
          dto.noBarcode ?? false,
        ],
      );
      const product = rows[0];

      for (const barcode of dto.barcodes ?? []) {
        await client.query(
          `INSERT INTO product_barcode (product_id, barcode, is_primary) VALUES ($1, $2, $3)`,
          [product.id, barcode, barcode === dto.barcodes![0]],
        );
      }

      await client.query('COMMIT');
      const dtoResult = toProductDto(product);
      await this.audit.log({ storeId, userId, entityType: 'product', entityId: product.id, action: 'create', after: dtoResult });
      return dtoResult;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async update(storeId: string, id: string, dto: UpdateProductInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: beforeRows } = await client.query<ProductRow>(
        `SELECT * FROM product WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [storeId, id],
      );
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
           ncm = COALESCE($11, ncm),
           cest = COALESCE($12, cest),
           icms_origin = COALESCE($13, icms_origin),
           no_barcode = COALESCE($14, no_barcode),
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
          dto.ncm ?? null,
          dto.cest ?? null,
          dto.icmsOrigin ?? null,
          dto.noBarcode ?? null,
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
      const dtoResult = toProductDto(rows[0]);
      await this.audit.log({
        storeId,
        userId,
        entityType: 'product',
        entityId: id,
        action: 'update',
        before: beforeRows[0] ? toProductDto(beforeRows[0]) : undefined,
        after: dtoResult,
      });
      return dtoResult;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async remove(storeId: string, id: string, userId?: string) {
    const { rows } = await this.pool.query<ProductRow>(
      `UPDATE product SET deleted_at = now(), active = false, version = version + 1
       WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL
       RETURNING *`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Produto não encontrado');
    const dtoResult = toProductDto(rows[0]);
    await this.audit.log({ storeId, userId, entityType: 'product', entityId: id, action: 'delete', before: dtoResult });
    return dtoResult;
  }

  /**
   * Ajuste pontual de um produto só — não precisa passar por uma contagem
   * inteira. O motivo vai pro stock_movement.reason (ledger, nunca
   * sobrescreve) e pro audit_log, pra ficar registrado por que mudou.
   */
  async adjustStock(storeId: string, productId: string, dto: StockAdjustmentInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string; name: string; stock_qty_cached: string }>(
        `SELECT id, name, stock_qty_cached FROM product WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [storeId, productId],
      );
      if (!rows[0]) throw new NotFoundException('Produto não encontrado');

      const previousQty = Number(rows[0].stock_qty_cached);
      const delta = dto.newQty - previousQty;
      if (delta !== 0) {
        await client.query(
          `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reason, created_at_client)
           VALUES ($1, $2, $3, $4, $5, 'manual_adjustment', $6, now())`,
          [randomUUID(), storeId, productId, delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT', delta, dto.reason],
        );
        await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [productId, delta]);
      }

      await client.query('COMMIT');
      const result = { productId, productName: rows[0].name, previousQty, newQty: dto.newQty, delta };
      await this.audit.log({
        storeId,
        userId,
        entityType: 'product',
        entityId: productId,
        action: 'update',
        before: { stockQtyCached: previousQty },
        after: { stockQtyCached: dto.newQty, reason: dto.reason },
      });
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Zera todo produto com estoque negativo — some com o "fantasma" de baixa duplicada/erro de sync, cada um com seu próprio motivo registrado. */
  async zeroNegativeStock(storeId: string, userId?: string) {
    const { rows } = await this.pool.query<{ id: string; name: string; stock_qty_cached: string }>(
      `SELECT id, name, stock_qty_cached FROM product WHERE store_id = $1 AND deleted_at IS NULL AND stock_qty_cached < 0`,
      [storeId],
    );
    const results = [];
    for (const row of rows) {
      results.push(await this.adjustStock(storeId, row.id, { newQty: 0, reason: 'Zerado em massa — estoque negativo' }, userId));
    }
    return results;
  }

  /** Zera o estoque de todos os produtos da loja — ação forte, usada só quando o lojista decide recomeçar a contagem do zero. */
  async zeroAllStock(storeId: string, userId?: string) {
    const { rows } = await this.pool.query<{ id: string; name: string; stock_qty_cached: string }>(
      `SELECT id, name, stock_qty_cached FROM product WHERE store_id = $1 AND deleted_at IS NULL AND stock_qty_cached != 0`,
      [storeId],
    );
    const results = [];
    for (const row of rows) {
      results.push(await this.adjustStock(storeId, row.id, { newQty: 0, reason: 'Zerado em massa — reinício de estoque' }, userId));
    }
    return results;
  }

  async getComboItems(storeId: string, comboProductId: string) {
    const { rows } = await this.pool.query(
      `SELECT ci.id, ci.component_product_id AS "componentProductId", p.name AS "componentProductName", ci.quantity
       FROM combo_item ci
       JOIN product p ON p.id = ci.component_product_id
       JOIN product combo ON combo.id = ci.combo_product_id
       WHERE combo.store_id = $1 AND ci.combo_product_id = $2
       ORDER BY p.name`,
      [storeId, comboProductId],
    );
    return rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
  }

  /**
   * Substitui a composição do combo por completo — mais simples e seguro
   * do que tentar reconciliar um diff, já que a lista é curta. Marca
   * is_combo automaticamente conforme a lista ficar vazia ou não.
   */
  async setComboItems(storeId: string, comboProductId: string, items: { componentProductId: string; quantity: number }[]) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: productRows } = await client.query(
        `SELECT id FROM product WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, comboProductId],
      );
      if (!productRows[0]) throw new NotFoundException('Produto não encontrado');

      await client.query(`DELETE FROM combo_item WHERE combo_product_id = $1`, [comboProductId]);
      for (const item of items) {
        await client.query(
          `INSERT INTO combo_item (combo_product_id, component_product_id, quantity) VALUES ($1, $2, $3)`,
          [comboProductId, item.componentProductId, item.quantity],
        );
      }

      await client.query(
        `UPDATE product SET is_combo = $2, version = version + 1, updated_at = now() WHERE id = $1`,
        [comboProductId, items.length > 0],
      );

      await client.query('COMMIT');
      return this.getComboItems(storeId, comboProductId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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
    ncm: row.ncm,
    cest: row.cest,
    icmsOrigin: row.icms_origin,
    noBarcode: row.no_barcode ?? false,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
  };
}
