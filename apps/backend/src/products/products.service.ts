import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateProductInput, StockAdjustmentInput, UpdateProductInput } from '@pata-beer/shared-types';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { propagateCosts } from './product-cost.js';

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
  cost_changed_at: Date | null;
  price_changed_at: Date | null;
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
         AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' OR sku ILIKE '%' || $2 || '%'
              OR EXISTS (SELECT 1 FROM product_barcode b WHERE b.product_id = product.id AND b.barcode = btrim($2)))
       ORDER BY name`,
      [storeId, search ?? null],
    );
    return rows.map(toProductDto);
  }

  /** Últimas mudanças de custo e de preço do produto (mais recentes primeiro). */
  async priceHistory(storeId: string, productId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      field: 'cost' | 'price';
      oldValue: number | null;
      newValue: number;
      source: 'manual' | 'purchase' | 'create' | 'derived';
      referenceId: string | null;
      userName: string | null;
      createdAt: Date;
    }>(
      `SELECT h.id, h.field, h.old_value::float8 AS "oldValue", h.new_value::float8 AS "newValue", h.source,
              h.reference_id AS "referenceId", u.name AS "userName", h.created_at AS "createdAt"
       FROM product_price_history h
       LEFT JOIN app_user u ON u.id = h.user_id
       WHERE h.store_id = $1 AND h.product_id = $2
       ORDER BY h.created_at DESC
       LIMIT 50`,
      [storeId, productId],
    );
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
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
        `INSERT INTO product (store_id, sku, name, category_id, unit, cost_last, cost_avg, price_sale, stock_min, ncm, cest, icms_origin, no_barcode,
                              cost_changed_at, price_changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, $11, $12, now(), now())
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
      await recordPriceChanges(client, storeId, product.id, 'create', userId, null, product);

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
      throw await friendlyBarcodeConflict(this.pool, err, storeId);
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
           -- custo digitado à mão vale como custo atual: substitui também o médio,
           -- senão a lista e as margens continuam com o valor antigo
           cost_avg = CASE WHEN $7::numeric IS NOT NULL AND $7::numeric <> cost_last THEN $7 ELSE cost_avg END,
           cost_changed_at = CASE WHEN $7::numeric IS NOT NULL AND $7::numeric <> cost_last THEN now() ELSE cost_changed_at END,
           price_sale = COALESCE($8, price_sale),
           price_changed_at = CASE WHEN $8::numeric IS NOT NULL AND $8::numeric <> price_sale THEN now() ELSE price_changed_at END,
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
      await recordPriceChanges(client, storeId, id, 'manual', userId, beforeRows[0] ?? null, rows[0]);
      if (dto.costLast != null) await propagateCosts(client, storeId, [id], userId);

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
      throw await friendlyBarcodeConflict(this.pool, err, storeId);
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

      // Continua combo se ainda tiver escolhas (sabor do gelo...), mesmo sem item fixo.
      await client.query(
        `UPDATE product SET is_combo = $2 OR EXISTS (SELECT 1 FROM combo_choice_group g WHERE g.combo_product_id = $1),
                version = version + 1, updated_at = now() WHERE id = $1`,
        [comboProductId, items.length > 0],
      );
      await propagateCosts(client, storeId, [comboProductId]);

      await client.query('COMMIT');
      return this.getComboItems(storeId, comboProductId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Copão/combo completo: itens fixos + grupos de escolha. */
  async getCombo(storeId: string, comboProductId: string) {
    const items = await this.getComboItems(storeId, comboProductId);
    const { rows } = await this.pool.query<{
      id: string; name: string; picks: number; product_id: string | null; product_name: string | null; quantity: string | null; price_delta: string | null;
    }>(
      `SELECT g.id, g.name, g.picks, o.product_id, p.name AS product_name, o.quantity, o.price_delta
       FROM combo_choice_group g
       JOIN product combo ON combo.id = g.combo_product_id AND combo.store_id = $1
       LEFT JOIN combo_choice_option o ON o.group_id = g.id
       LEFT JOIN product p ON p.id = o.product_id
       WHERE g.combo_product_id = $2
       ORDER BY g.sort, g.name, o.sort, p.name`,
      [storeId, comboProductId],
    );
    const groups: {
      id: string;
      name: string;
      picks: number;
      options: { productId: string; productName: string; quantity: number; priceDelta: number }[];
    }[] = [];
    for (const r of rows) {
      let g = groups.find((x) => x.id === r.id);
      if (!g) groups.push((g = { id: r.id, name: r.name, picks: r.picks, options: [] }));
      if (r.product_id)
        g.options.push({
          productId: r.product_id,
          productName: r.product_name ?? '',
          quantity: Number(r.quantity),
          priceDelta: Number(r.price_delta ?? 0),
        });
    }
    return { items, groups };
  }

  /** Substitui a montagem inteira (fixos + escolhas). Vira combo se tiver qualquer um dos dois. */
  async setCombo(
    storeId: string,
    comboProductId: string,
    dto: {
      items: { componentProductId: string; quantity: number }[];
      groups: { name: string; picks: number; options: { productId: string; quantity: number; priceDelta?: number }[] }[];
    },
    userId?: string,
  ) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(`SELECT id FROM product WHERE store_id = $1 AND id = $2 FOR UPDATE`, [storeId, comboProductId]);
      if (!rows[0]) throw new NotFoundException('Produto não encontrado');
      const used = [...dto.items.map((i) => i.componentProductId), ...dto.groups.flatMap((g) => g.options.map((o) => o.productId))];
      if (used.includes(comboProductId)) throw new BadRequestException('O combo não pode ter ele mesmo como item.');
      if (used.length > 0) {
        const { rows: ok } = await client.query(`SELECT count(DISTINCT id)::int AS n FROM product WHERE store_id = $1 AND id = ANY($2::uuid[])`, [
          storeId,
          [...new Set(used)],
        ]);
        if (ok[0].n !== new Set(used).size) throw new BadRequestException('Algum produto escolhido não existe mais.');
      }

      await client.query(`DELETE FROM combo_item WHERE combo_product_id = $1`, [comboProductId]);
      for (const item of dto.items) {
        await client.query(`INSERT INTO combo_item (combo_product_id, component_product_id, quantity) VALUES ($1, $2, $3)`, [
          comboProductId,
          item.componentProductId,
          item.quantity,
        ]);
      }
      await client.query(`DELETE FROM combo_choice_group WHERE combo_product_id = $1`, [comboProductId]);
      for (const [gi, g] of dto.groups.entries()) {
        const { rows: gr } = await client.query<{ id: string }>(
          `INSERT INTO combo_choice_group (combo_product_id, name, picks, sort) VALUES ($1, $2, $3, $4) RETURNING id`,
          [comboProductId, g.name.trim(), g.picks, gi],
        );
        const seen = new Set<string>();
        for (const [oi, o] of g.options.entries()) {
          if (seen.has(o.productId)) continue;
          seen.add(o.productId);
          await client.query(
            `INSERT INTO combo_choice_option (group_id, product_id, quantity, sort, price_delta) VALUES ($1, $2, $3, $4, $5)`,
            [gr[0].id, o.productId, o.quantity, oi, Math.round((o.priceDelta ?? 0) * 100) / 100],
          );
        }
      }
      await client.query(`UPDATE product SET is_combo = $2, version = version + 1, updated_at = now() WHERE id = $1`, [
        comboProductId,
        dto.items.length > 0 || dto.groups.length > 0,
      ]);
      await propagateCosts(client, storeId, [comboProductId], userId);
      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'product',
        entityId: comboProductId,
        action: 'update',
        after: { combo: { items: dto.items.length, groups: dto.groups.map((g) => `${g.name} (${g.picks})`) } },
      });
      return this.getCombo(storeId, comboProductId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

/** Grava no histórico o que mudou de custo e de preço entre a versão antiga e a nova. */
async function recordPriceChanges(
  client: PoolClient,
  storeId: string,
  productId: string,
  source: 'manual' | 'create',
  userId: string | undefined,
  before: ProductRow | null,
  after: ProductRow,
) {
  const changes: { field: 'cost' | 'price'; old: number | null; now: number }[] = [];
  const oldCost = before ? Number(before.cost_last) : null;
  const oldPrice = before ? Number(before.price_sale) : null;
  if (oldCost !== Number(after.cost_last)) changes.push({ field: 'cost', old: oldCost, now: Number(after.cost_last) });
  if (oldPrice !== Number(after.price_sale)) changes.push({ field: 'price', old: oldPrice, now: Number(after.price_sale) });
  for (const c of changes) {
    await client.query(
      `INSERT INTO product_price_history (store_id, product_id, field, old_value, new_value, source, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [storeId, productId, c.field, c.old, c.now, source, userId ?? null],
    );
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
    costChangedAt: row.cost_changed_at?.toISOString() ?? null,
    priceChangedAt: row.price_changed_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
  };
}

/** Código de barras já usado em outro produto: diz qual, em vez de erro 500. */
async function friendlyBarcodeConflict(pool: Pool, err: unknown, storeId: string): Promise<unknown> {
  const e = err as { code?: string; detail?: string };
  if (e?.code !== '23505' || !/barcode/.test(e.detail ?? '')) return err;
  const code = /=\(([^)]+)\)/.exec(e.detail ?? '')?.[1];
  if (!code) return new ConflictException('Esse código de barras já está em outro produto.');
  const { rows } = await pool.query<{ name: string }>(
    `SELECT p.name FROM product_barcode b JOIN product p ON p.id = b.product_id WHERE b.barcode = $1 AND p.store_id = $2`,
    [code, storeId],
  );
  return new ConflictException(rows[0] ? `O código ${code} já está no produto "${rows[0].name}".` : `O código ${code} já está em outro produto.`);
}
