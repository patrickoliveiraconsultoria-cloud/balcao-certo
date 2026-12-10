import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { recalculateCostAvg, detectCostIncrease } from '@pata-beer/domain-logic';
import type { CashWithdrawalOption, ConfirmPurchaseResult, CreatePurchaseInput, CostAlert } from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';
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
   * Retiradas do caixa (PDV) que ainda têm saldo para pagar compras — sem
   * limite de data: a retirada vira um "saldo para compras" que vai sendo
   * abatido a cada nota lançada com ela. As mais perto da data vêm primeiro.
   */
  async cashWithdrawals(storeId: string, date: string): Promise<CashWithdrawalOption[]> {
    const { rows } = await this.pool.query<{
      id: string;
      created_at: Date;
      amount: string;
      used: string;
      description: string | null;
      terminal_label: string | null;
      employee_name: string | null;
      kind: 'expense' | 'transfer';
      account_name: string | null;
    }>(
      `SELECT cm.id, cm.created_at, cm.amount, cm.description, t.label AS terminal_label, u.name AS employee_name,
              COALESCE((SELECT SUM(l.amount) FROM cash_movement_purchase l WHERE l.cash_movement_id = cm.id), 0) AS used,
              COALESCE(cm.purpose, CASE WHEN cm.account_payable_receivable_id IS NOT NULL THEN 'expense' ELSE 'transfer' END) AS kind,
              CASE WHEN COALESCE(cm.purpose, CASE WHEN cm.account_payable_receivable_id IS NOT NULL THEN 'expense' ELSE 'transfer' END) = 'expense'
                THEN (SELECT ma.name FROM money_account ma WHERE ma.terminal_id = cm.terminal_id AND ma.kind = 'drawer' LIMIT 1)
                ELSE (SELECT ma.name FROM money_movement mm JOIN money_account ma ON ma.id = mm.account_id
                      WHERE mm.reference_type = 'cash_movement' AND mm.reference_id = cm.id AND mm.amount > 0 AND mm.reversed_at IS NULL LIMIT 1)
              END AS account_name
       FROM cash_movement cm
       LEFT JOIN terminal t ON t.id = cm.terminal_id
       LEFT JOIN app_user u ON u.id = cm.employee_id
       WHERE cm.store_id = $1 AND cm.type = 'withdrawal' AND cm.purchase_balance_closed_at IS NULL
         AND cm.created_at > now() - interval '90 days'
         AND cm.amount - COALESCE((SELECT SUM(l.amount) FROM cash_movement_purchase l WHERE l.cash_movement_id = cm.id), 0) > 0.009
       ORDER BY abs(extract(epoch FROM (cm.created_at AT TIME ZONE $3) - $2::date)), cm.created_at`,
      [storeId, date, STORE_TIME_ZONE],
    );
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at.toISOString(),
      amount: Number(r.amount),
      remaining: Math.round((Number(r.amount) - Number(r.used)) * 100) / 100,
      description: r.description,
      terminalLabel: r.terminal_label,
      employeeName: r.employee_name,
      kind: r.kind,
      accountName: r.account_name,
    }));
  }

  /** "Não é para compra": a retirada sai da lista de saldo (continua como despesa/transferência). */
  async closeWithdrawalBalance(storeId: string, cashMovementId: string, userId: string) {
    const { rowCount } = await this.pool.query(
      `UPDATE cash_movement SET purchase_balance_closed_at = now() WHERE id = $1 AND store_id = $2 AND type = 'withdrawal'`,
      [cashMovementId, storeId],
    );
    if (!rowCount) throw new NotFoundException('Retirada não encontrada');
    await this.audit.log({ storeId, userId, entityType: 'cash_movement', entityId: cashMovementId, action: 'update', after: { purchaseBalanceClosed: true } });
  }

  /** Trava a retirada e descobre de qual conta a compra deve sair. */
  private async lockWithdrawal(client: PoolClient, storeId: string, cashMovementId: string, totalValue: number) {
    const { rows } = await client.query<{
      id: string;
      amount: string;
      type: string;
      terminal_id: string;
      purpose: string | null;
      account_payable_receivable_id: string | null;
    }>(`SELECT id, amount, type, terminal_id, purpose, account_payable_receivable_id FROM cash_movement WHERE id = $1 AND store_id = $2 FOR UPDATE`, [
      cashMovementId,
      storeId,
    ]);
    const cm = rows[0];
    if (!cm || cm.type !== 'withdrawal') throw new BadRequestException('Retirada do caixa não encontrada.');
    const { rows: usedRows } = await client.query<{ used: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS used FROM cash_movement_purchase WHERE cash_movement_id = $1`,
      [cm.id],
    );
    const remaining = Math.round((Number(cm.amount) - Number(usedRows[0].used)) * 100) / 100;
    const brl = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
    if (remaining + 0.009 < totalValue) {
      throw new BadRequestException(
        `Essa retirada só tem ${brl(remaining)} de saldo e a compra é de ${brl(totalValue)}. Confira os valores ou escolha a conta de onde saiu.`,
      );
    }
    const purpose = cm.purpose ?? (cm.account_payable_receivable_id ? 'expense' : 'transfer');
    let accountId: string | null = null;
    if (purpose === 'expense') {
      // Virou despesa avulsa (saiu da gaveta): a compra sai da mesma gaveta.
      const { rows: d } = await client.query<{ id: string }>(`SELECT id FROM money_account WHERE terminal_id = $1 AND kind = 'drawer' LIMIT 1`, [
        cm.terminal_id,
      ]);
      accountId = d[0]?.id ?? null;
    } else {
      // Foi para outra conta (cofre, dono...): a compra sai de lá.
      const { rows: mm } = await client.query<{ account_id: string }>(
        `SELECT account_id FROM money_movement WHERE reference_type = 'cash_movement' AND reference_id = $1 AND amount > 0 AND reversed_at IS NULL LIMIT 1`,
        [cm.id],
      );
      accountId = mm[0]?.account_id ?? null;
    }
    if (!accountId) throw new BadRequestException('Não achei de qual conta saiu essa retirada. Escolha a conta à mão.');
    return { id: cm.id, accountId, purpose, expensePayableId: cm.account_payable_receivable_id };
  }

  /**
   * A compra assume parte (ou tudo) da retirada: a despesa avulsa criada pela
   * retirada diminui no valor da compra (some quando zera), e o dinheiro da
   * gaveta não sai duas vezes.
   */
  private async absorbWithdrawal(
    client: PoolClient,
    w: { id: string; purpose: string; expensePayableId: string | null },
    totalValue: number,
    purchaseId: string,
  ) {
    if (w.purpose === 'expense' && w.expensePayableId) {
      const { rows: acc } = await client.query<{ amount: string }>(`SELECT amount FROM account_payable_receivable WHERE id = $1`, [w.expensePayableId]);
      const { rows: ft } = await client.query<{ id: string }>(
        `SELECT id FROM financial_transaction WHERE account_id = $1 AND reversed_at IS NULL ORDER BY paid_at LIMIT 1`,
        [w.expensePayableId],
      );
      const rest = Math.round((Number(acc[0]?.amount ?? 0) - totalValue) * 100) / 100;
      if (rest <= 0.009) {
        if (ft[0]) {
          await client.query(`UPDATE money_movement SET reversed_at = now() WHERE reference_type = 'financial_transaction' AND reference_id = $1 AND reversed_at IS NULL`, [
            ft[0].id,
          ]);
          await client.query(`DELETE FROM financial_transaction WHERE id = $1`, [ft[0].id]);
        }
        await client.query(`UPDATE cash_movement SET account_payable_receivable_id = NULL WHERE id = $1`, [w.id]);
        await client.query(`DELETE FROM account_payable_receivable WHERE id = $1`, [w.expensePayableId]);
      } else {
        if (ft[0]) {
          await client.query(`UPDATE money_movement SET amount = $2 WHERE reference_type = 'financial_transaction' AND reference_id = $1 AND reversed_at IS NULL`, [
            ft[0].id,
            -rest,
          ]);
          await client.query(`UPDATE financial_transaction SET amount = $2 WHERE id = $1`, [ft[0].id, rest]);
        }
        await client.query(`UPDATE account_payable_receivable SET amount = $2, paid_amount = $2 WHERE id = $1`, [w.expensePayableId, rest]);
      }
    }
    await client.query(`INSERT INTO cash_movement_purchase (cash_movement_id, purchase_id, amount) VALUES ($1, $2, $3)`, [w.id, purchaseId, totalValue]);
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

      const purchaseId = randomUUID();
      const totalValue = dto.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);

      // Pago com uma retirada do caixa: o dinheiro sai da conta dela e a despesa avulsa some.
      const withdrawal = dto.cashMovementId ? await this.lockWithdrawal(client, storeId, dto.cashMovementId, totalValue) : null;
      if (withdrawal) dto = { ...dto, payNow: true, moneyAccountId: withdrawal.accountId, paymentMethod: dto.paymentMethod ?? 'dinheiro' };

      if (dto.payNow) {
        if (!dto.moneyAccountId) throw new BadRequestException('Informe de onde saiu o dinheiro (gaveta, cofre, banco ou dono).');
        await this.money.assertUsable(client, storeId, dto.moneyAccountId);
      }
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
          // Lembra produto e embalagem deste fornecedor: na próxima nota a linha já vem pronta.
          await client.query(
            `INSERT INTO supplier_product_alias (supplier_id, raw_description, product_id, units_per_pack)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (supplier_id, raw_description)
             DO UPDATE SET product_id = EXCLUDED.product_id, units_per_pack = COALESCE(EXCLUDED.units_per_pack, supplier_product_alias.units_per_pack)`,
            [dto.supplierId, item.rawDescription, item.productId, item.unitsPerPack ?? null],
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
        if (withdrawal) await this.absorbWithdrawal(client, withdrawal, totalValue, purchaseId);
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
