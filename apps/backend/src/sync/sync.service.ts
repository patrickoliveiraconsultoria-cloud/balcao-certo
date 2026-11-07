import { Inject, Injectable } from '@nestjs/common';
import {
  SaleEventPayloadSchema,
  SaleItemEventPayloadSchema,
  SalePaymentEventPayloadSchema,
  StockMovementEventPayloadSchema,
  type SyncPullRequest,
  type SyncPullResponse,
  type SyncPushRequest,
  type SyncPushResult,
} from '@pata-beer/shared-types';
import type { PoolClient, Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

/**
 * Real push/pull implementation for Fase 1. Covers the aggregate types that
 * exist by Fase 1: sale, sale_item, sale_payment, stock_movement. Later
 * phases (purchase, customer_ledger, inventory_count) add their own cases
 * to applyEvent below — see plan §"Estratégia de sincronização offline-first".
 */
@Injectable()
export class SyncService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async push(request: SyncPushRequest): Promise<SyncPushResult[]> {
    const results: SyncPushResult[] = [];

    for (const event of request.events) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');

        const { rows: existing } = await client.query(
          `SELECT 1 FROM sync_processed_event WHERE terminal_id = $1 AND idempotency_key = $2`,
          [request.terminalId, event.idempotencyKey],
        );

        if (existing.length > 0) {
          await client.query('ROLLBACK');
          results.push({ idempotencyKey: event.idempotencyKey, status: 'duplicate' });
          continue;
        }

        await this.applyEvent(client, request.terminalId, event);

        await client.query(
          `INSERT INTO sync_processed_event (terminal_id, idempotency_key) VALUES ($1, $2)`,
          [request.terminalId, event.idempotencyKey],
        );

        await client.query(
          `UPDATE terminal SET last_sync_at = now() WHERE id = $1`,
          [request.terminalId],
        );

        await client.query('COMMIT');
        results.push({ idempotencyKey: event.idempotencyKey, status: 'applied' });
      } catch (err) {
        await client.query('ROLLBACK');
        results.push({
          idempotencyKey: event.idempotencyKey,
          status: 'error',
          error: err instanceof Error ? err.message : 'unknown error',
        });
      } finally {
        client.release();
      }
    }

    return results;
  }

  private async applyEvent(
    client: PoolClient,
    terminalId: string,
    event: SyncPushRequest['events'][number],
  ): Promise<void> {
    switch (event.aggregateType) {
      case 'sale': {
        const p = SaleEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO sale (id, store_id, terminal_id, employee_id, customer_id, status, type, tab_label, opened_at, closed_at)
           SELECT $1, t.store_id, $2, $3, $4, $5, $6, $7, $8, $9 FROM terminal t WHERE t.id = $2
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, closed_at = EXCLUDED.closed_at`,
          [event.aggregateId, terminalId, p.employeeId, p.customerId, p.status, p.type, p.tabLabel, p.openedAt, p.closedAt],
        );
        return;
      }
      case 'sale_item': {
        const p = SaleItemEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO sale_item (id, sale_id, product_id, quantity, unit_price, discount, cost_at_sale_time, total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO NOTHING`,
          [event.aggregateId, p.saleId, p.productId, p.quantity, p.unitPrice, p.discount, p.costAtSaleTime, p.total],
        );
        return;
      }
      case 'sale_payment': {
        const p = SalePaymentEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO sale_payment (id, sale_id, method, amount, acquirer_id, card_brand, installments, gross_amount, fee_percent_snapshot, net_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            p.saleId,
            p.method,
            p.amount,
            p.acquirerId,
            p.cardBrand ?? null,
            p.installments,
            p.grossAmount,
            p.feePercentSnapshot,
            p.netAmount,
          ],
        );
        return;
      }
      case 'stock_movement': {
        const p = StockMovementEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO stock_movement (id, store_id, product_id, terminal_id, type, quantity, reference_type, reference_id, reason, created_at_client)
           SELECT $1, t.store_id, $2, $3, $4, $5, $6, $7, $8, $9 FROM terminal t WHERE t.id = $3
           ON CONFLICT (id) DO NOTHING`,
          [event.aggregateId, p.productId, p.terminalId ?? terminalId, p.type, p.quantity, p.referenceType, p.referenceId, p.reason, p.createdAtClient],
        );
        // stock_qty_cached is a read-optimization projection, never the source of truth (see docs/ARCHITECTURE.md).
        await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [
          p.productId,
          p.quantity,
        ]);
        return;
      }
      default:
        throw new Error(`Aggregate type "${event.aggregateType}" ainda não suportado (fora da Fase 1)`);
    }
  }

  async pull(request: SyncPullRequest): Promise<SyncPullResponse> {
    const { rows: terminalRows } = await this.pool.query<{ store_id: string }>(
      `SELECT store_id FROM terminal WHERE id = $1`,
      [request.terminalId],
    );
    const storeId = terminalRows[0]?.store_id;
    if (!storeId) {
      return { serverTime: new Date().toISOString(), products: [], barcodes: [], users: [] };
    }

    const since = request.since;

    // Numeric columns are cast to float8 — node-postgres returns NUMERIC as
    // string by default (to avoid float precision loss on write), but the
    // PDV's JSON parsing on the Rust side expects real numbers.
    const { rows: products } = await this.pool.query(
      `SELECT id, sku, name, category_id AS "categoryId", unit,
              cost_last::float8 AS "costLast", cost_avg::float8 AS "costAvg", price_sale::float8 AS "priceSale",
              stock_min::float8 AS "stockMin", is_combo AS "isCombo", active, version,
              updated_at AS "updatedAt", deleted_at AS "deletedAt"
       FROM product
       WHERE store_id = $1 AND ($2::timestamptz IS NULL OR updated_at > $2)`,
      [storeId, since],
    );

    const { rows: barcodes } = await this.pool.query(
      `SELECT b.id, b.product_id AS "productId", b.barcode, b.is_primary AS "isPrimary"
       FROM product_barcode b
       JOIN product p ON p.id = b.product_id
       WHERE p.store_id = $1`,
      [storeId],
    );

    // login/passwordHash viajam pro PDV pra que o login usuário+senha
    // funcione 100% offline (mesma lógica de "nunca depender da rede pra
    // operações do dia a dia" que já vale pro catálogo e pro PIN).
    const { rows: users } = await this.pool.query(
      `SELECT u.id, u.name, u.login, u.password_hash AS "passwordHash", u.pin_hash AS "pinHash", r.name AS "roleName", u.active
       FROM app_user u
       JOIN role r ON r.id = u.role_id
       WHERE u.store_id = $1 AND u.active = true`,
      [storeId],
    );

    return {
      serverTime: new Date().toISOString(),
      products,
      barcodes,
      users,
    };
  }
}
