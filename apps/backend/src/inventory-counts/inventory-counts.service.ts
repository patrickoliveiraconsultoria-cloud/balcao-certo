import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { InventoryAdjustment, SetCountedItemInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class InventoryCountsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT ic.id, ic.started_at AS "startedAt", ic.finished_at AS "finishedAt", ic.status,
              (SELECT COUNT(*) FROM inventory_count_item WHERE inventory_count_id = ic.id) AS "itemCount"
       FROM inventory_count ic
       WHERE ic.store_id = $1
       ORDER BY ic.started_at DESC`,
      [storeId],
    );
    return rows.map((r) => ({ ...r, startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null, itemCount: Number(r.itemCount) }));
  }

  async findOne(storeId: string, id: string) {
    const { rows } = await this.pool.query(
      `SELECT id, started_at AS "startedAt", finished_at AS "finishedAt", status FROM inventory_count WHERE store_id = $1 AND id = $2`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Contagem não encontrada');

    const { rows: items } = await this.pool.query(
      `SELECT ici.id, ici.product_id AS "productId", p.name AS "productName", ici.counted_qty AS "countedQty", ici.system_qty_snapshot AS "systemQtySnapshot"
       FROM inventory_count_item ici JOIN product p ON p.id = ici.product_id
       WHERE ici.inventory_count_id = $1
       ORDER BY p.name`,
      [id],
    );

    return {
      ...rows[0],
      startedAt: rows[0].startedAt.toISOString(),
      finishedAt: rows[0].finishedAt?.toISOString() ?? null,
      items: items.map((i) => ({ ...i, countedQty: Number(i.countedQty), systemQtySnapshot: Number(i.systemQtySnapshot) })),
    };
  }

  async start(storeId: string, userId: string) {
    const id = randomUUID();
    await this.pool.query(
      `INSERT INTO inventory_count (id, store_id, started_at, user_id, status) VALUES ($1, $2, now(), $3, 'open')`,
      [id, storeId, userId],
    );
    return this.findOne(storeId, id);
  }

  /**
   * Lança/atualiza a contagem de um produto. Guarda junto o estoque do sistema
   * naquele momento (snapshot); a cada novo lançamento do mesmo produto o snapshot
   * é renovado, para que só as vendas posteriores ao último lançamento contem.
   */
  async setCountedItem(storeId: string, countId: string, dto: SetCountedItemInput) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: countRows } = await client.query<{ status: string }>(
        `SELECT status FROM inventory_count WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, countId],
      );
      if (!countRows[0]) throw new NotFoundException('Contagem não encontrada');
      if (countRows[0].status !== 'open') throw new BadRequestException('Essa contagem já foi finalizada.');

      const { rows: existing } = await client.query<{ id: string }>(
        `SELECT id FROM inventory_count_item WHERE inventory_count_id = $1 AND product_id = $2`,
        [countId, dto.productId],
      );

      const { rows: productRows } = await client.query<{ stock_qty_cached: string }>(
        `SELECT stock_qty_cached FROM product WHERE store_id = $1 AND id = $2`,
        [storeId, dto.productId],
      );
      if (!productRows[0]) throw new NotFoundException('Produto não encontrado');

      if (existing[0]) {
        // Recontagem: o snapshot passa a ser o estoque de agora, senão as vendas
        // feitas entre a primeira contagem e esta seriam descontadas duas vezes.
        await client.query(
          `UPDATE inventory_count_item SET counted_qty = $2, system_qty_snapshot = $3, counted_at = now() WHERE id = $1`,
          [existing[0].id, dto.countedQty, productRows[0].stock_qty_cached],
        );
      } else {
        await client.query(
          `INSERT INTO inventory_count_item (id, inventory_count_id, product_id, counted_qty, system_qty_snapshot)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), countId, dto.productId, dto.countedQty, productRows[0].stock_qty_cached],
        );
      }

      await client.query('COMMIT');
      return this.findOne(storeId, countId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Fecha a contagem: para cada item com diferença entre contado e
   * sistema, gera um stock_movement INVENTORY_ADJUST (mesmo ledger
   * append-only do resto do estoque) e atualiza a projeção cached.
   */
  async finish(storeId: string, countId: string, userId?: string): Promise<{ adjustments: InventoryAdjustment[] }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: countRows } = await client.query<{ status: string }>(
        `SELECT status FROM inventory_count WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, countId],
      );
      if (!countRows[0]) throw new NotFoundException('Contagem não encontrada');
      if (countRows[0].status !== 'open') throw new BadRequestException('Essa contagem já foi finalizada.');

      const { rows: items } = await client.query<{
        product_id: string;
        product_name: string;
        counted_qty: string;
        system_qty_snapshot: string;
      }>(
        `SELECT ici.product_id, p.name AS product_name, ici.counted_qty, ici.system_qty_snapshot
         FROM inventory_count_item ici JOIN product p ON p.id = ici.product_id
         WHERE ici.inventory_count_id = $1`,
        [countId],
      );

      const adjustments: InventoryAdjustment[] = [];
      for (const item of items) {
        const systemQty = Number(item.system_qty_snapshot);
        const countedQty = Number(item.counted_qty);
        const delta = countedQty - systemQty;
        if (delta === 0) continue;

        await client.query(
          `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reference_id, created_at_client)
           VALUES ($1, $2, $3, 'INVENTORY_ADJUST', $4, 'inventory_count', $5, now())`,
          [randomUUID(), storeId, item.product_id, delta, countId],
        );
        await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [item.product_id, delta]);

        adjustments.push({ productId: item.product_id, productName: item.product_name, systemQty, countedQty, delta });
      }

      await client.query(`UPDATE inventory_count SET status = 'finished', finished_at = now() WHERE id = $1`, [countId]);

      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'inventory_count',
        entityId: countId,
        action: 'update',
        after: { status: 'finished', adjustments },
      });
      return { adjustments };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
