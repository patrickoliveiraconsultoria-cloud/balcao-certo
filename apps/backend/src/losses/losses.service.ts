import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';

export interface LossInput {
  productId: string;
  quantity: number;
  reason: string;
  note?: string;
}

/**
 * Perda já desfeita: existe um ADJUSTMENT_IN apontando para ela.
 * Usado para tirar do relatório e do DRE.
 */
export const LOSS_NOT_UNDONE = `NOT EXISTS (
  SELECT 1 FROM stock_movement u WHERE u.reference_type = 'loss_undo' AND u.reference_id = m.id
)`;

@Injectable()
export class LossesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  /** Registra avaria/perda: tira do estoque e guarda o motivo e o custo do dia. */
  async create(storeId: string, userId: string, dto: LossInput) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string; name: string; cost_last: string; is_combo: boolean }>(
        `SELECT id, name, cost_last, is_combo FROM product WHERE store_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [storeId, dto.productId],
      );
      const product = rows[0];
      if (!product) throw new NotFoundException('Produto não encontrado');
      if (product.is_combo) throw new BadRequestException('Combo não tem estoque próprio: registre a perda de cada item do combo.');
      const id = randomUUID();
      await client.query(
        `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reason, note, unit_cost, created_by, created_at_client)
         VALUES ($1, $2, $3, 'LOSS', $4, 'loss', $5, $6, $7, $8, now())`,
        [id, storeId, dto.productId, -dto.quantity, dto.reason, dto.note?.trim() || null, product.cost_last, userId],
      );
      await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached - $2, updated_at = now() WHERE id = $1`, [
        dto.productId,
        dto.quantity,
      ]);
      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'product',
        entityId: dto.productId,
        action: 'update',
        before: null,
        after: { loss: dto.quantity, reason: dto.reason, note: dto.note ?? null },
      });
      return { id, productName: product.name, quantity: dto.quantity, value: dto.quantity * Number(product.cost_last) };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Desfaz um registro feito por engano: devolve a quantidade ao estoque. */
  async undo(storeId: string, userId: string, lossId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ product_id: string; quantity: string }>(
        `SELECT m.product_id, m.quantity FROM stock_movement m
         WHERE m.store_id = $1 AND m.id = $2 AND m.type = 'LOSS' AND ${LOSS_NOT_UNDONE}
         FOR UPDATE`,
        [storeId, lossId],
      );
      if (!rows[0]) throw new NotFoundException('Registro não encontrado ou já desfeito');
      const qty = -Number(rows[0].quantity);
      await client.query(
        `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reference_id, reason, created_by, created_at_client)
         VALUES ($1, $2, $3, 'ADJUSTMENT_IN', $4, 'loss_undo', $5, 'Avaria desfeita (lançada por engano)', $6, now())`,
        [randomUUID(), storeId, rows[0].product_id, qty, lossId, userId],
      );
      await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2, updated_at = now() WHERE id = $1`, [
        rows[0].product_id,
        qty,
      ]);
      await client.query('COMMIT');
      return { ok: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Lista as perdas do período (dias no horário da loja), com totais por motivo e por produto. */
  async list(storeId: string, from: string, to: string) {
    const { rows } = await this.pool.query<{
      id: string;
      at: Date;
      product_id: string;
      product_name: string;
      unit: string;
      quantity: string;
      reason: string | null;
      note: string | null;
      unit_cost: string | null;
      user_name: string | null;
      terminal_name: string | null;
    }>(
      `SELECT m.id, m.created_at_client AS at, p.id AS product_id, p.name AS product_name, p.unit,
              -m.quantity AS quantity, m.reason, m.note, COALESCE(m.unit_cost, p.cost_last) AS unit_cost, u.name AS user_name, t.label AS terminal_name
       FROM stock_movement m
       LEFT JOIN terminal t ON t.id = m.terminal_id
       JOIN product p ON p.id = m.product_id
       LEFT JOIN app_user u ON u.id = m.created_by
       WHERE m.store_id = $1 AND m.type = 'LOSS' AND ${LOSS_NOT_UNDONE}
         AND (m.created_at_client AT TIME ZONE '${STORE_TIME_ZONE}')::date BETWEEN $2::date AND $3::date
       ORDER BY m.created_at_client DESC`,
      [storeId, from, to],
    );
    const items = rows.map((r) => {
      const quantity = Number(r.quantity);
      const unitCost = Number(r.unit_cost ?? 0);
      return {
        id: r.id,
        at: r.at.toISOString(),
        productId: r.product_id,
        productName: r.product_name,
        unit: r.unit,
        quantity,
        reason: r.reason ?? 'Outro',
        note: r.note,
        unitCost,
        value: quantity * unitCost,
        userName: r.user_name,
        terminalName: r.terminal_name,
      };
    });
    const sum = <K extends 'reason' | 'productName'>(key: K) => {
      const map = new Map<string, { name: string; quantity: number; value: number; count: number }>();
      for (const i of items) {
        const e = map.get(i[key]) ?? { name: i[key], quantity: 0, value: 0, count: 0 };
        e.quantity += i.quantity;
        e.value += i.value;
        e.count += 1;
        map.set(i[key], e);
      }
      return [...map.values()].sort((a, b) => b.value - a.value);
    };
    return {
      items,
      byReason: sum('reason'),
      byProduct: sum('productName'),
      totalValue: items.reduce((s, i) => s + i.value, 0),
      totalCount: items.length,
    };
  }
}
