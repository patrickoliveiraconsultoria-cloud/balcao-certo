import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { recalculateCostAvg, detectCostIncrease } from '@pata-beer/domain-logic';
import { purchaseTotal } from '@pata-beer/shared-types';
import type {
  CashWithdrawalOption,
  ConfirmPurchaseResult,
  CostAlert,
  CreatePurchaseInput,
  PurchaseChangeResult,
  PurchaseDetailItem,
  PurchaseDetailPayment,
  PurchaseItemInput,
  PurchasePaymentInput,
  UpdatePurchaseInput,
} from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL, STORE_TIME_ZONE } from '../database/database.module.js';
import { MoneyAccountsService } from '../money-accounts/money-accounts.service.js';
import { costBaseline, costEvents, propagateCosts, replayCost } from '../products/product-cost.js';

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

    const { rows: items } = await this.pool.query<PurchaseDetailItem>(
      `SELECT pi.id, pi.product_id AS "productId", pr.name AS "productName", pi.raw_description AS "rawDescription",
              pi.quantity::float8 AS quantity, pi.unit_cost::float8 AS "unitCost", pi.total_cost::float8 AS "totalCost"
       FROM purchase_item pi LEFT JOIN product pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = $1 ORDER BY pr.name`,
      [id],
    );
    const { rows: accounts } = await this.pool.query<{ due_date: Date; open: number }>(
      `SELECT due_date, (amount - paid_amount)::float8 AS open FROM account_payable_receivable WHERE store_id = $1 AND origin_reference = $2`,
      [storeId, `purchase:${id}`],
    );
    const { rows: fts } = await this.pool.query<Omit<PurchaseDetailPayment, 'paidAt' | 'cashMovementId'> & { paidAt: Date }>(
      `SELECT ft.id, ft.method, ft.amount::float8 AS amount, ft.paid_at AS "paidAt", ft.money_account_id AS "moneyAccountId",
              ma.name AS "moneyAccountName",
              EXISTS (SELECT 1 FROM bank_statement_line b WHERE b.matched_transaction_id = ft.id) AS "bankMatched"
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       LEFT JOIN money_account ma ON ma.id = ft.money_account_id
       WHERE a.store_id = $1 AND a.origin_reference = $2 AND ft.reversed_at IS NULL
       ORDER BY ft.paid_at, ft.amount DESC`,
      [storeId, `purchase:${id}`],
    );
    const { rows: withdrawals } = await this.pool.query<{ cash_movement_id: string; amount: number }>(
      `SELECT cash_movement_id, amount::float8 AS amount FROM cash_movement_purchase WHERE purchase_id = $1`,
      [id],
    );
    const payments: PurchaseDetailPayment[] = fts.map((f) => {
      const w = f.method === 'dinheiro' ? withdrawals.findIndex((x) => Math.abs(x.amount - f.amount) < 0.01) : -1;
      return { ...f, paidAt: f.paidAt.toISOString(), cashMovementId: w >= 0 ? withdrawals.splice(w, 1)[0].cash_movement_id : null };
    });

    return {
      ...toPurchaseDto(rows[0]),
      items,
      payments,
      openAmount: Math.max(accounts[0]?.open ?? 0, 0),
      dueDate: accounts[0]?.due_date.toISOString().slice(0, 10) ?? null,
    };
  }

  /**
   * Retiradas do caixa (PDV) que ainda têm saldo para pagar compras — sem
   * limite de data: a retirada vira um "saldo para compras" que vai sendo
   * abatido a cada nota lançada com ela. As mais perto da data vêm primeiro.
   */
  async cashWithdrawals(storeId: string, date: string, editingPurchaseId?: string): Promise<CashWithdrawalOption[]> {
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
              COALESCE((SELECT SUM(l.amount) FROM cash_movement_purchase l WHERE l.cash_movement_id = cm.id AND l.purchase_id IS DISTINCT FROM $4::uuid), 0) AS used,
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
         AND cm.amount - COALESCE((SELECT SUM(l.amount) FROM cash_movement_purchase l WHERE l.cash_movement_id = cm.id AND l.purchase_id IS DISTINCT FROM $4::uuid), 0) > 0.009
       ORDER BY abs(extract(epoch FROM (cm.created_at AT TIME ZONE $3) - $2::date)), cm.created_at`,
      // corrigindo uma compra: o que ela mesma usou da retirada volta a contar como saldo
      [storeId, date, STORE_TIME_ZONE, editingPurchaseId ?? null],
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
        `Essa retirada só tem ${brl(remaining)} de saldo e você quer pagar ${brl(totalValue)} com ela. Confira os valores ou escolha a conta de onde saiu.`,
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
      const totalValue = purchaseTotal(dto.items);
      const payments: PurchasePaymentInput[] =
        dto.payments ??
        ((dto.payNow || dto.cashMovementId) && totalValue > 0
          ? [{ method: dto.paymentMethod ?? 'dinheiro', amount: totalValue, moneyAccountId: dto.moneyAccountId, cashMovementId: dto.cashMovementId }]
          : []);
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

      await propagateCosts(client, storeId, dto.items.map((i) => i.productId), userId);
      await this.registerPayments(client, storeId, userId, {
        purchaseId,
        supplierId: dto.supplierId,
        invoiceNumber: dto.invoiceNumber ?? null,
        purchaseDate,
        dueDate: dto.dueDate ?? null,
        totalValue,
        payments,
      });

      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'purchase',
        entityId: purchaseId,
        action: 'create',
        after: { supplierId: dto.supplierId, totalValue, itemCount: dto.items.length, source: dto.source, payments },
      });
      return { purchaseId, totalValue, costAlerts };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Conta da compra no financeiro: cada forma de pagamento vira uma baixa que
   * sai da sua conta (gaveta, cofre, banco, dono); o que faltar fica em aberto.
   */
  private async registerPayments(
    client: PoolClient,
    storeId: string,
    userId: string,
    p: {
      purchaseId: string;
      supplierId: string;
      invoiceNumber: string | null;
      purchaseDate: string;
      dueDate: string | null;
      totalValue: number;
      payments: PurchasePaymentInput[];
      /** Correção de pagamento: mantém o dia em que foi pago. */
      paidAt?: Date | null;
    },
  ) {
    const payments = p.payments.map((x) => ({ ...x, amount: Math.round(x.amount * 100) / 100 }));
    const paid = Math.round(payments.reduce((sum, x) => sum + x.amount, 0) * 100) / 100;
    if (paid > p.totalValue + 0.05) throw new BadRequestException('As formas de pagamento somam mais que o total da compra.');
    // Centavos de arredondamento do custo unitário não deixam conta em aberto: vale o que foi pago.
    const amount = payments.length > 0 && Math.abs(p.totalValue - paid) <= 0.05 ? paid : p.totalValue;
    const status = payments.length > 0 && amount === paid ? 'paid' : paid > 0 ? 'partially_paid' : 'open';
    const { rows: accountRows } = await client.query<{ id: string }>(
      `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, paid_amount, status, origin_reference, dre_category)
       VALUES ($1, 'payable', 'supplier', $2, $3, $4, $5, $6, $7, 'cogs')
       RETURNING id`,
      [storeId, p.supplierId, status === 'paid' ? p.purchaseDate : (p.dueDate ?? p.purchaseDate), amount, paid, status, `purchase:${p.purchaseId}`],
    );
    const { rows: supRows } = await client.query<{ name: string }>(`SELECT name FROM supplier WHERE id = $1`, [p.supplierId]);

    for (const pay of payments) {
      // Pago com uma retirada do caixa: o dinheiro sai da conta dela e a despesa avulsa some.
      const withdrawal = pay.cashMovementId ? await this.lockWithdrawal(client, storeId, pay.cashMovementId, pay.amount) : null;
      const moneyAccountId = withdrawal?.accountId ?? pay.moneyAccountId;
      if (!moneyAccountId) throw new BadRequestException('Informe de onde saiu o dinheiro (gaveta, cofre, banco ou dono).');
      await this.money.assertUsable(client, storeId, moneyAccountId);
      const { rows: ftRows } = await client.query<{ id: string; paid_at: Date }>(
        `INSERT INTO financial_transaction (account_id, amount, method, money_account_id, paid_at) VALUES ($1, $2, $3, $4, COALESCE($5, now()))
         RETURNING id, paid_at`,
        [accountRows[0].id, pay.amount, pay.method, moneyAccountId, p.paidAt ?? null],
      );
      await this.money.record(client, {
        storeId,
        accountId: moneyAccountId,
        amount: -pay.amount,
        kind: 'payment',
        occurredAt: ftRows[0].paid_at,
        referenceType: 'financial_transaction',
        referenceId: ftRows[0].id,
        description: `Compra ${supRows[0]?.name ?? ''}${p.invoiceNumber ? ` · nota ${p.invoiceNumber}` : ''}`.trim(),
        createdBy: userId,
      });
      if (withdrawal) await this.absorbWithdrawal(client, withdrawal, pay.amount, p.purchaseId);
    }
  }

  /** Desfaz o financeiro da compra: o dinheiro volta para as contas, a linha do banco volta a procurar par e a retirada do caixa volta a ter saldo. */
  private async undoPayments(client: PoolClient, storeId: string, purchaseId: string): Promise<{ paidAt: Date | null }> {
    const ref = `purchase:${purchaseId}`;
    const { rows: fts } = await client.query<{ id: string; paid_at: Date }>(
      `SELECT ft.id, ft.paid_at FROM financial_transaction ft JOIN account_payable_receivable a ON a.id = ft.account_id
       WHERE a.store_id = $1 AND a.origin_reference = $2 ORDER BY ft.paid_at FOR UPDATE OF ft, a`,
      [storeId, ref],
    );
    const ids = fts.map((f) => f.id);
    await client.query(
      `UPDATE bank_statement_line SET status = 'unmatched', match_kind = NULL, matched_transaction_id = NULL WHERE matched_transaction_id = ANY($1::uuid[])`,
      [ids],
    );
    for (const id of ids) await this.money.reverseByReference(client, 'financial_transaction', id);
    await client.query(`DELETE FROM account_payable_receivable WHERE store_id = $1 AND origin_reference = $2`, [storeId, ref]);

    const { rows: used } = await client.query<{
      id: string;
      used: string;
      purpose: string | null;
      description: string | null;
      terminal_id: string;
      employee_id: string | null;
      created_at: Date;
      expense_id: string | null;
    }>(
      `SELECT cm.id, l.amount AS used, cm.purpose, cm.description, cm.terminal_id, cm.employee_id, cm.created_at, cm.account_payable_receivable_id AS expense_id
       FROM cash_movement_purchase l JOIN cash_movement cm ON cm.id = l.cash_movement_id
       WHERE l.purchase_id = $1 FOR UPDATE OF cm`,
      [purchaseId],
    );
    for (const w of used) if (w.purpose === 'expense') await this.restoreWithdrawalExpense(client, storeId, w);
    await client.query(`DELETE FROM cash_movement_purchase WHERE purchase_id = $1`, [purchaseId]);
    await client.query(`UPDATE cash_movement SET purchase_id = NULL WHERE purchase_id = $1`, [purchaseId]);
    return { paidAt: fts[0]?.paid_at ?? null };
  }

  /** Contrário do absorbWithdrawal: a despesa avulsa da retirada volta no valor que a compra tinha usado. */
  private async restoreWithdrawalExpense(
    client: PoolClient,
    storeId: string,
    w: { id: string; used: string; description: string | null; terminal_id: string; employee_id: string | null; created_at: Date; expense_id: string | null },
  ) {
    const amount = Number(w.used);
    if (w.expense_id) {
      await client.query(`UPDATE account_payable_receivable SET amount = amount + $2, paid_amount = paid_amount + $2 WHERE id = $1`, [w.expense_id, amount]);
      const { rows: ft } = await client.query<{ id: string }>(
        `UPDATE financial_transaction SET amount = amount + $2
         WHERE id = (SELECT id FROM financial_transaction WHERE account_id = $1 AND reversed_at IS NULL ORDER BY paid_at LIMIT 1) RETURNING id`,
        [w.expense_id, amount],
      );
      await client.query(
        `UPDATE money_movement SET amount = amount - $2 WHERE reference_type = 'financial_transaction' AND reference_id = $1 AND reversed_at IS NULL`,
        [ft[0]?.id ?? null, amount],
      );
      return;
    }
    const drawerId = await this.money.ensureDrawer(client, storeId, w.terminal_id);
    const description = w.description ?? 'Retirada do caixa';
    const { rows: acc } = await client.query<{ id: string }>(
      `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, due_date, amount, paid_amount, status, origin_reference, dre_category, description)
       VALUES ($1, 'payable', 'other', ($2::timestamptz)::date, $3, $3, 'paid', $4, 'variable_expense', $5) RETURNING id`,
      [storeId, w.created_at, amount, `cash_movement:${w.id}`, description],
    );
    const { rows: ft } = await client.query<{ id: string }>(
      `INSERT INTO financial_transaction (account_id, amount, paid_at, method, money_account_id) VALUES ($1, $2, $3, 'cash', $4) RETURNING id`,
      [acc[0].id, amount, w.created_at, drawerId],
    );
    await this.money.record(client, {
      storeId,
      accountId: drawerId,
      amount: -amount,
      kind: 'payment',
      occurredAt: w.created_at,
      referenceType: 'financial_transaction',
      referenceId: ft[0].id,
      description,
      createdBy: w.employee_id,
    });
    await client.query(`UPDATE cash_movement SET account_payable_receivable_id = $2 WHERE id = $1`, [w.id, acc[0].id]);
  }

  private async lockPurchase(client: PoolClient, storeId: string, id: string) {
    const { rows } = await client.query<{ created_at: Date }>(`SELECT created_at FROM purchase WHERE store_id = $1 AND id = $2 FOR UPDATE`, [storeId, id]);
    if (!rows[0]) throw new NotFoundException('Compra não encontrada');
    return rows[0];
  }

  /**
   * Troca os itens da compra (lista vazia = compra excluída): acerta o estoque
   * pela diferença e refaz o custo de cada produto como se a compra tivesse
   * sido lançada assim desde o começo.
   */
  private async replaceItems(client: PoolClient, storeId: string, purchaseId: string, createdAt: Date, items: PurchaseItemInput[], userId: string): Promise<string[]> {
    const { rows: old } = await client.query<{ product_id: string | null; quantity: string; unit_cost: string }>(
      `SELECT product_id, quantity, unit_cost FROM purchase_item WHERE purchase_id = $1`,
      [purchaseId],
    );
    const oldItems = old.flatMap((o) => (o.product_id ? [{ productId: o.product_id, quantity: Number(o.quantity), unitCost: Number(o.unit_cost) }] : []));
    const signature = (list: { productId: string; quantity: number; unitCost: number }[], id: string) =>
      list
        .filter((i) => i.productId === id)
        .map((i) => `${i.quantity}x${i.unitCost.toFixed(4)}`)
        .sort()
        .join();
    // ordem fixa para duas correções ao mesmo tempo não travarem uma na outra
    const productIds = [...new Set([...oldItems, ...items].map((i) => i.productId))]
      .filter((id) => signature(oldItems, id) !== signature(items, id))
      .sort();

    const before = new Map<string, { name: string; stock: number; avg: number; last: number; baseline: number; reliable: boolean }>();
    for (const id of productIds) {
      const { rows } = await client.query<{ name: string; cost_last: string; cost_avg: string; stock_qty_cached: string }>(
        `SELECT name, cost_last, cost_avg, stock_qty_cached FROM product WHERE id = $1 AND store_id = $2 FOR UPDATE`,
        [id, storeId],
      );
      if (!rows[0]) throw new NotFoundException('Algum produto da compra não existe mais.');
      const baseline = await costBaseline(client, id);
      const now = replayCost(baseline, await costEvents(client, id));
      const avg = Number(rows[0].cost_avg);
      before.set(id, {
        name: rows[0].name,
        stock: Number(rows[0].stock_qty_cached),
        avg,
        last: Number(rows[0].cost_last),
        baseline,
        // O histórico só vale para refazer a conta se ele explicar o custo de hoje.
        reliable: Math.abs(now.avg - avg) <= Math.max(0.01, avg * 0.005) && Math.abs(now.last - Number(rows[0].cost_last)) < 0.0001,
      });
    }

    await client.query(`DELETE FROM purchase_item WHERE purchase_id = $1`, [purchaseId]);
    for (const item of items) {
      await client.query(
        `INSERT INTO purchase_item (id, purchase_id, product_id, raw_description, quantity, unit_cost, total_cost) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [randomUUID(), purchaseId, item.productId, item.rawDescription ?? null, item.quantity, item.unitCost, item.quantity * item.unitCost],
      );
    }

    const stockKept: string[] = [];
    for (const id of productIds) {
      const b = before.get(id)!;
      const sum = (list: { productId: string; quantity: number }[]) => list.filter((i) => i.productId === id).reduce((t, i) => t + i.quantity, 0);
      const delta = Math.round((sum(items) - sum(oldItems)) * 1e4) / 1e4;
      if (delta !== 0) {
        // Contado ou ajustado à mão depois da compra: a prateleira já foi conferida, o número contado continua valendo.
        const { rows: counted } = await client.query<{ yes: boolean }>(
          `SELECT (EXISTS (SELECT 1 FROM inventory_count_item ici JOIN inventory_count ic ON ic.id = ici.inventory_count_id
                           WHERE ici.product_id = $1 AND ic.status = 'finished' AND COALESCE(ici.counted_at, ic.finished_at) > $2)
                OR EXISTS (SELECT 1 FROM stock_movement WHERE product_id = $1 AND reference_type = 'manual_adjustment' AND created_at_client > $2)) AS yes`,
          [id, createdAt],
        );
        if (counted[0].yes) stockKept.push(b.name);
        else {
          await client.query(
            `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reference_id, reason, created_at_client)
             VALUES ($1, $2, $3, $4, $5, 'purchase_edit', $6, $7, now())`,
            [randomUUID(), storeId, id, delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT', delta, purchaseId, items.length ? 'Compra corrigida' : 'Compra excluída'],
          );
          await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [id, delta]);
        }
      }

      const after = replayCost(b.baseline, await costEvents(client, id));
      let { avg, last } = after;
      if (!b.reliable) {
        // Produto com custo de origem desconhecida: tira o valor antigo da média e põe o novo.
        const value = (list: { productId: string; quantity: number; unitCost: number }[]) =>
          list.filter((i) => i.productId === id).reduce((t, i) => t + i.quantity * i.unitCost, 0);
        const stock = b.stock + delta;
        const guess = stock > 0 ? (b.stock * b.avg + value(items) - value(oldItems)) / stock : 0;
        avg = guess > 0 ? Math.round(guess * 1e4) / 1e4 : last || b.avg;
        if (!oldItems.some((i) => i.productId === id && Math.abs(i.unitCost - b.last) < 0.0001)) last = b.last;
      }
      await client.query(
        `UPDATE product SET cost_last = $2, cost_avg = $3, version = version + 1, updated_at = now(),
                cost_changed_at = CASE WHEN cost_last <> $2 THEN now() ELSE cost_changed_at END
         WHERE id = $1`,
        [id, last, avg],
      );
      await this.rewriteCostHistory(client, storeId, id, purchaseId, createdAt, userId, after.lastBefore.get(purchaseId), items.filter((i) => i.productId === id).at(-1)?.unitCost);
    }
    await propagateCosts(client, storeId, productIds, userId);
    return stockKept;
  }

  /** Histórico de custo do produto sem a linha antiga desta compra e com a nova, sem quebrar o "de → para" da linha seguinte. */
  private async rewriteCostHistory(
    client: PoolClient,
    storeId: string,
    productId: string,
    purchaseId: string,
    createdAt: Date,
    userId: string,
    costBefore: number | undefined,
    newCost: number | undefined,
  ) {
    const { rows: gone } = await client.query<{ old_value: string | null }>(
      `DELETE FROM product_price_history WHERE product_id = $1 AND field = 'cost' AND source = 'purchase' AND reference_id = $2 RETURNING old_value`,
      [productId, purchaseId],
    );
    let next = gone[0]?.old_value != null ? Number(gone[0].old_value) : undefined;
    if (newCost != null && costBefore != null && Math.abs(newCost - costBefore) >= 0.0001) {
      await client.query(
        `INSERT INTO product_price_history (store_id, product_id, field, old_value, new_value, source, reference_id, user_id, created_at)
         VALUES ($1, $2, 'cost', $3, $4, 'purchase', $5, $6, $7)`,
        [storeId, productId, costBefore, newCost, purchaseId, userId, createdAt],
      );
      next = newCost;
    }
    if (next == null) return;
    await client.query(
      `UPDATE product_price_history SET old_value = $3
       WHERE id = (SELECT id FROM product_price_history WHERE product_id = $1 AND field = 'cost' AND created_at > $2 ORDER BY created_at LIMIT 1)`,
      [productId, createdAt, next],
    );
  }

  /** Corrige uma compra: fornecedor, data, itens e (se vier) o pagamento. */
  async update(storeId: string, userId: string, id: string, dto: UpdatePurchaseInput): Promise<PurchaseChangeResult> {
    const before = await this.findOne(storeId, id);
    const client = await this.pool.connect();
    let stockKept: string[];
    try {
      await client.query('BEGIN');
      const { created_at: createdAt } = await this.lockPurchase(client, storeId, id);
      const totalValue = purchaseTotal(dto.items);
      const { rows: supplier } = await client.query(`SELECT 1 FROM supplier WHERE id = $1 AND store_id = $2`, [dto.supplierId, storeId]);
      if (!supplier[0]) throw new NotFoundException('Fornecedor não encontrado');
      await client.query(`UPDATE purchase SET supplier_id = $2, purchase_date = $3, invoice_number = $4, total_value = $5 WHERE id = $1`, [
        id,
        dto.supplierId,
        dto.purchaseDate,
        dto.invoiceNumber ?? null,
        totalValue,
      ]);
      stockKept = await this.replaceItems(client, storeId, id, createdAt, dto.items, userId);

      if (dto.payments) {
        const { paidAt } = await this.undoPayments(client, storeId, id);
        await this.registerPayments(client, storeId, userId, {
          purchaseId: id,
          supplierId: dto.supplierId,
          invoiceNumber: dto.invoiceNumber ?? null,
          purchaseDate: dto.purchaseDate,
          dueDate: dto.dueDate ?? null,
          totalValue,
          payments: dto.payments,
          paidAt,
        });
      } else {
        const { rows: acc } = await client.query<{ paid_amount: string }>(
          `SELECT paid_amount FROM account_payable_receivable WHERE store_id = $1 AND origin_reference = $2 FOR UPDATE`,
          [storeId, `purchase:${id}`],
        );
        const paid = Number(acc[0]?.paid_amount ?? 0);
        if (paid > totalValue + 0.05) throw new BadRequestException('O novo total é menor do que já foi pago. Corrija também o pagamento.');
        const amount = paid > 0 && Math.abs(totalValue - paid) <= 0.05 ? paid : totalValue;
        await client.query(
          `UPDATE account_payable_receivable SET amount = $3, counterparty_id = $4, due_date = COALESCE($5::date, due_date), status = $6
           WHERE store_id = $1 AND origin_reference = $2`,
          [storeId, `purchase:${id}`, amount, dto.supplierId, dto.dueDate ?? null, paid > 0 && amount === paid ? 'paid' : paid > 0 ? 'partially_paid' : 'open'],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log({ storeId, userId, entityType: 'purchase', entityId: id, action: 'update', before, after: await this.findOne(storeId, id) });
    return { stockKept };
  }

  /** Exclui a compra desfazendo estoque, custo e financeiro. O que ela era fica na auditoria. */
  async remove(storeId: string, userId: string, id: string): Promise<PurchaseChangeResult> {
    const before = await this.findOne(storeId, id);
    const client = await this.pool.connect();
    let stockKept: string[];
    try {
      await client.query('BEGIN');
      const { created_at: createdAt } = await this.lockPurchase(client, storeId, id);
      stockKept = await this.replaceItems(client, storeId, id, createdAt, [], userId);
      await this.undoPayments(client, storeId, id);
      await client.query(`DELETE FROM purchase WHERE id = $1`, [id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log({ storeId, userId, entityType: 'purchase', entityId: id, action: 'delete', before });
    return { stockKept };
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
