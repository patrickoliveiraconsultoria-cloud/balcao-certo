import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { recalculateCostAvg, detectCostIncrease } from '@pata-beer/domain-logic';
import type { ConfirmPurchaseResult, CreatePurchaseInput, CostAlert } from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { MoneyAccountsService } from '../money-accounts/money-accounts.service.js';

const COST_INCREASE_THRESHOLD_PERCENT = 10;

interface PurchaseRow {
  id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  purchase_date: Date;
  invoice_number: string | null;
  total_value: string | null;
  status: string;
  source: string;
  image_url: string | null;
  created_at: Date;
}

function toPurchaseDto(row: PurchaseRow) {
  return {
    id: row.id,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    purchaseDate: row.purchase_date.toISOString().slice(0, 10),
    invoiceNumber: row.invoice_number,
    totalValue: row.total_value != null ? Number(row.total_value) : null,
    status: row.status,
    source: row.source,
    imageUrl: row.image_url,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class PurchasesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
    private readonly money: MoneyAccountsService,
  ) {}

  async findAll(
    storeId: string,
    filters: { supplierId?: string; from?: string; to?: string; status?: string },
  ) {
    const { rows } = await this.pool.query<PurchaseRow>(
      `SELECT p.*, s.name AS supplier_name
       FROM purchase p
       LEFT JOIN supplier s ON s.id = p.supplier_id
       WHERE p.store_id = $1
         AND ($2::uuid IS NULL OR p.supplier_id = $2)
         AND ($3::date IS NULL OR p.purchase_date >= $3)
         AND ($4::date IS NULL OR p.purchase_date <= $4)
         AND ($5::text IS NULL OR p.status = $5)
       ORDER BY p.purchase_date DESC, p.created_at DESC`,
      [storeId, filters.supplierId ?? null, filters.from ?? null, filters.to ?? null, filters.status ?? null],
    );
    return rows.map(toPurchaseDto);
  }

  async findOne(storeId: string, id: string) {
    const { rows } = await this.pool.query<PurchaseRow>(
      `SELECT p.*, s.name AS supplier_name FROM purchase p LEFT JOIN supplier s ON s.id = p.supplier_id
       WHERE p.store_id = $1 AND p.id = $2`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Compra não encontrada');

    const { rows: items } = await this.pool.query(
      `SELECT pi.id, pi.product_id AS "productId", pr.name AS "productName", pi.raw_description AS "rawDescription",
              pi.quantity, pi.unit_cost AS "unitCost", pi.total_cost AS "totalCost"
       FROM purchase_item pi LEFT JOIN product pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = $1`,
      [id],
    );

    return { ...toPurchaseDto(rows[0]), items };
  }

  /**
   * Shared by manual entry and OCR-confirmed entry: creates the purchase +
   * items, updates cost_last/cost_avg (weighted average, see
   * packages/domain-logic/src/stock.ts) and stock_qty_cached, records a
   * PURCHASE_IN stock_movement per item, and creates the matching
   * account_payable_receivable row — all in one transaction.
   */
  async confirm(storeId: string, userId: string, dto: CreatePurchaseInput): Promise<ConfirmPurchaseResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      if (dto.payNow) {
        if (!dto.moneyAccountId) throw new BadRequestException('Informe de onde saiu o dinheiro (gaveta, cofre, banco ou dono).');
        await this.money.assertUsable(client, storeId, dto.moneyAccountId);
      }

      const purchaseId = randomUUID();
      const totalValue = dto.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
      const purchaseDate = dto.purchaseDate ?? new Date().toISOString().slice(0, 10);

      await client.query(
        `INSERT INTO purchase (id, store_id, supplier_id, purchase_date, invoice_number, total_value, status, source, image_url, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', $7, $8, $9)`,
        [
          purchaseId,
          storeId,
          dto.supplierId,
          purchaseDate,
          dto.invoiceNumber ?? null,
          totalValue,
          dto.source,
          dto.imageUrl ?? null,
          userId,
        ],
      );

      const costAlerts: CostAlert[] = [];

      for (const item of dto.items) {
        const totalCost = item.quantity * item.unitCost;

        await client.query(
          `INSERT INTO purchase_item (id, purchase_id, product_id, raw_description, quantity, unit_cost, total_cost)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), purchaseId, item.productId, item.rawDescription ?? null, item.quantity, item.unitCost, totalCost],
        );

        if (item.rawDescription) {
          await client.query(
            `INSERT INTO supplier_product_alias (supplier_id, raw_description, product_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (supplier_id, raw_description) DO UPDATE SET product_id = EXCLUDED.product_id`,
            [dto.supplierId, item.rawDescription, item.productId],
          );
        }

        const alert = await this.applyStockAndCost(client, storeId, purchaseId, item.productId, item.quantity, item.unitCost, userId);
        if (alert) costAlerts.push(alert);
      }

      if (dto.payNow) {
        const { rows: accountRows } = await client.query<{ id: string }>(
          `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, paid_amount, status, origin_reference, dre_category)
           VALUES ($1, 'payable', 'supplier', $2, $3, $4, $4, 'paid', $5, 'cogs')
           RETURNING id`,
          [storeId, dto.supplierId, purchaseDate, totalValue, `purchase:${purchaseId}`],
        );
        const { rows: ftRows } = await client.query<{ id: string; paid_at: Date }>(
          `INSERT INTO financial_transaction (account_id, amount, method, money_account_id) VALUES ($1, $2, $3, $4) RETURNING id, paid_at`,
          [accountRows[0].id, totalValue, dto.paymentMethod ?? 'dinheiro', dto.moneyAccountId],
        );
        // Controle de espécie: a compra paga no ato sai da conta escolhida
        // (gaveta, cofre, banco ou dinheiro com o dono), igual pagar uma conta.
        const { rows: supRows } = await client.query<{ name: string }>(`SELECT name FROM supplier WHERE id = $1`, [dto.supplierId]);
        await this.money.record(client, {
          storeId,
          accountId: dto.moneyAccountId!,
          amount: -totalValue,
          kind: 'payment',
          occurredAt: ftRows[0].paid_at,
          referenceType: 'financial_transaction',
          referenceId: ftRows[0].id,
          description: `Compra ${supRows[0]?.name ?? ''}${dto.invoiceNumber ? ` · nota ${dto.invoiceNumber}` : ''}`.trim(),
          createdBy: userId,
        });
      } else {
        await client.query(
          `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, status, origin_reference, dre_category)
           VALUES ($1, 'payable', 'supplier', $2, $3, $4, 'open', $5, 'cogs')`,
          [storeId, dto.supplierId, dto.dueDate ?? purchaseDate, totalValue, `purchase:${purchaseId}`],
        );
      }

      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'purchase',
        entityId: purchaseId,
        action: 'create',
        after: { supplierId: dto.supplierId, totalValue, itemCount: dto.items.length, source: dto.source, payNow: dto.payNow },
      });
      return { purchaseId, totalValue, costAlerts };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async applyStockAndCost(
    client: PoolClient,
    storeId: string,
    purchaseId: string,
    productId: string,
    quantity: number,
    unitCost: number,
    userId?: string,
  ): Promise<CostAlert | null> {
    const { rows: productRows } = await client.query<{
      name: string;
      cost_last: string;
      cost_avg: string;
      stock_qty_cached: string;
    }>(`SELECT name, cost_last, cost_avg, stock_qty_cached FROM product WHERE id = $1 AND store_id = $2 FOR UPDATE`, [
      productId,
      storeId,
    ]);
    if (!productRows[0]) throw new NotFoundException(`Produto ${productId} não encontrado`);

    const previousCostLast = Number(productRows[0].cost_last);
    const newCostAvg = recalculateCostAvg({
      currentStockQty: Number(productRows[0].stock_qty_cached),
      currentCostAvg: Number(productRows[0].cost_avg),
      incomingQty: quantity,
      incomingUnitCost: unitCost,
    });

    await client.query(
      `UPDATE product SET cost_last = $2, cost_avg = $3, stock_qty_cached = stock_qty_cached + $4, version = version + 1, updated_at = now(),
              cost_changed_at = CASE WHEN cost_last <> $2 THEN now() ELSE cost_changed_at END
       WHERE id = $1`,
      [productId, unitCost, newCostAvg, quantity],
    );
    if (previousCostLast !== unitCost) {
      await client.query(
        `INSERT INTO product_price_history (store_id, product_id, field, old_value, new_value, source, reference_id, user_id)
         VALUES ($1, $2, 'cost', $3, $4, 'purchase', $5, $6)`,
        [storeId, productId, previousCostLast, unitCost, purchaseId, userId ?? null],
      );
    }

    await client.query(
      `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reference_id, created_at_client)
       VALUES ($1, $2, $3, 'PURCHASE_IN', $4, 'purchase', $5, now())`,
      [randomUUID(), storeId, productId, quantity, purchaseId],
    );

    const increasePercent = detectCostIncrease({
      previousCost: previousCostLast,
      newCost: unitCost,
      thresholdPercent: COST_INCREASE_THRESHOLD_PERCENT,
    });

    if (increasePercent == null) return null;
    return {
      productId,
      productName: productRows[0].name,
      previousCost: previousCostLast,
      newCost: unitCost,
      increasePercent,
    };
  }
}
