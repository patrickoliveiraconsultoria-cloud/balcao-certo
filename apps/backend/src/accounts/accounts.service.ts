import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateAccountInput, PayAccountInput } from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { MoneyAccountsService } from '../money-accounts/money-accounts.service.js';

interface AccountRow {
  id: string;
  type: string;
  counterparty_type: string;
  counterparty_id: string | null;
  counterparty_name: string | null;
  due_date: Date;
  amount: string;
  paid_amount: string;
  status: string;
  origin_reference: string | null;
  dre_category: string;
  description: string | null;
  chart_of_account_id: string | null;
  chart_of_account_name?: string | null;
  created_at: Date;
  recurring_expense_id: string | null;
}

function toAccountDto(row: AccountRow) {
  return {
    id: row.id,
    type: row.type,
    counterpartyType: row.counterparty_type,
    counterpartyId: row.counterparty_id,
    // conta sem contraparte formal (ex.: retirada de caixa) só tem a descrição
    // livre pra identificar — serve de nome de exibição quando não há counterpartyName.
    counterpartyName: row.counterparty_name ?? row.description,
    dueDate: row.due_date.toISOString().slice(0, 10),
    amount: Number(row.amount),
    paidAmount: Number(row.paid_amount),
    status: row.status,
    originReference: row.origin_reference,
    dreCategory: row.dre_category,
    description: row.description,
    chartOfAccountId: row.chart_of_account_id,
    chartOfAccountName: row.chart_of_account_name ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class AccountsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
    private readonly money: MoneyAccountsService,
  ) {}

  async findAll(
    storeId: string,
    filters: { type?: string; status?: string; counterpartyId?: string; from?: string; to?: string },
  ) {
    const { rows } = await this.pool.query<AccountRow>(
      `SELECT a.*,
         CASE a.counterparty_type
           WHEN 'supplier' THEN (SELECT name FROM supplier WHERE id = a.counterparty_id)
           WHEN 'customer' THEN (SELECT name FROM customer WHERE id = a.counterparty_id)
           ELSE NULL
         END AS counterparty_name,
         (SELECT name FROM chart_of_account WHERE id = a.chart_of_account_id) AS chart_of_account_name
       FROM account_payable_receivable a
       WHERE a.store_id = $1
         AND ($2::text IS NULL OR a.type = $2)
         AND ($3::text IS NULL OR a.status = $3)
         AND ($4::uuid IS NULL OR a.counterparty_id = $4)
         AND ($5::date IS NULL OR a.due_date >= $5)
         AND ($6::date IS NULL OR a.due_date <= $6)
       ORDER BY a.due_date`,
      [
        storeId,
        filters.type ?? null,
        filters.status ?? null,
        filters.counterpartyId ?? null,
        filters.from ?? null,
        filters.to ?? null,
      ],
    );
    return rows.map(toAccountDto);
  }

  async summary(storeId: string) {
    const { rows } = await this.pool.query<{
      type: string;
      overdue_amount: string;
      due_soon_amount: string;
    }>(
      `SELECT type,
         COALESCE(SUM(amount - paid_amount) FILTER (WHERE due_date < CURRENT_DATE AND status != 'paid'), 0) AS overdue_amount,
         COALESCE(SUM(amount - paid_amount) FILTER (WHERE due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7 AND status != 'paid'), 0) AS due_soon_amount
       FROM account_payable_receivable
       WHERE store_id = $1
       GROUP BY type`,
      [storeId],
    );
    const result = { payable: { overdue: 0, dueSoon: 0 }, receivable: { overdue: 0, dueSoon: 0 } };
    for (const row of rows) {
      if (row.type === 'payable' || row.type === 'receivable') {
        result[row.type] = { overdue: Number(row.overdue_amount), dueSoon: Number(row.due_soon_amount) };
      }
    }
    return result;
  }

  async create(storeId: string, dto: CreateAccountInput, userId?: string) {
    // dre_category segue amarrada ao grupo da conta do plano de contas escolhida —
    // o cadastro (chart_of_account) é quem decide o bucket, nunca texto livre.
    const { rows: chartRows } = await this.pool.query<{ name: string; dre_group: string }>(
      `SELECT name, dre_group FROM chart_of_account WHERE store_id = $1 AND id = $2`,
      [storeId, dto.chartOfAccountId],
    );
    if (!chartRows[0]) throw new NotFoundException('Conta do plano de contas não encontrada');

    const { rows } = await this.pool.query<AccountRow>(
      `INSERT INTO account_payable_receivable
         (store_id, type, counterparty_type, counterparty_id, due_date, amount, dre_category, origin_reference, chart_of_account_id, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *, NULL AS counterparty_name, $11 AS chart_of_account_name`,
      [
        storeId,
        dto.type,
        dto.counterpartyType,
        dto.counterpartyId ?? null,
        dto.dueDate,
        dto.amount,
        chartRows[0].dre_group,
        dto.originReference ?? null,
        dto.chartOfAccountId,
        dto.description ?? null,
        chartRows[0].name,
      ],
    );
    const dtoResult = toAccountDto(rows[0]);
    await this.audit.log({ storeId, userId, entityType: 'account_payable_receivable', entityId: dtoResult.id, action: 'create', after: dtoResult });
    return dtoResult;
  }

  async pay(storeId: string, id: string, dto: PayAccountInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: accountRows } = await client.query<AccountRow>(
        `SELECT * FROM account_payable_receivable WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, id],
      );
      if (!accountRows[0]) throw new NotFoundException('Conta não encontrada');
      await this.money.assertUsable(client, storeId, dto.moneyAccountId);

      const { rows: ftRows } = await client.query<{ id: string; paid_at: Date }>(
        `INSERT INTO financial_transaction (account_id, amount, paid_at, method, account_note, money_account_id)
         VALUES ($1, $2, COALESCE($3, now()), $4, $5, $6) RETURNING id, paid_at`,
        [id, dto.amount, dto.paidAt ?? null, dto.method ?? null, dto.accountNote ?? null, dto.moneyAccountId],
      );
      // Livro-razão: pagar tira da conta escolhida, receber coloca nela.
      const isPayable = accountRows[0].type === 'payable';
      await this.money.record(client, {
        storeId,
        accountId: dto.moneyAccountId,
        amount: isPayable ? -dto.amount : dto.amount,
        kind: isPayable ? 'payment' : 'receipt',
        occurredAt: ftRows[0].paid_at,
        referenceType: 'financial_transaction',
        referenceId: ftRows[0].id,
        description: accountRows[0].description ?? null,
        createdBy: userId ?? null,
      });

      const newPaidAmount = Number(accountRows[0].paid_amount) + dto.amount;
      const newStatus = newPaidAmount >= Number(accountRows[0].amount) ? 'paid' : 'partially_paid';

      const { rows: updated } = await client.query<AccountRow>(
        `UPDATE account_payable_receivable SET paid_amount = $2, status = $3
         WHERE id = $1
         RETURNING *, NULL AS counterparty_name`,
        [id, newPaidAmount, newStatus],
      );

      // Despesa recorrente: ao ficar totalmente paga, já gera a ocorrência
      // do mês seguinte — assim não depende de nenhum job agendado, só do
      // fluxo natural de "pagou esse mês" -> "aparece o próximo".
      if (newStatus === 'paid') await this.createNextRecurrence(client, storeId, accountRows[0]);

      await client.query('COMMIT');
      const dtoResult = toAccountDto(updated[0]);
      await this.audit.log({
        storeId,
        userId,
        entityType: 'account_payable_receivable',
        entityId: id,
        action: 'update',
        before: toAccountDto(accountRows[0]),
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

  /**
   * Despesa recorrente: ao ficar totalmente paga, já gera a ocorrência do mês
   * seguinte — assim não depende de nenhum job agendado, só do fluxo natural
   * de "pagou esse mês" -> "aparece o próximo". Usado também pela baixa
   * automática da conciliação bancária.
   */
  async createNextRecurrence(
    client: Pick<PoolClient, 'query'>,
    storeId: string,
    account: { recurring_expense_id?: string | null; due_date: Date },
  ): Promise<void> {
    if (!account.recurring_expense_id) return;
    const { rows: templateRows } = await client.query<{
      id: string;
      counterparty_type: string;
      counterparty_id: string | null;
      amount: string;
      due_day: number;
      dre_category: string;
    }>(`SELECT id, counterparty_type, counterparty_id, amount, due_day, dre_category FROM recurring_expense WHERE id = $1 AND active = true`, [
      account.recurring_expense_id,
    ]);
    const template = templateRows[0];
    if (!template) return;
    const currentDue = account.due_date;
    const nextDue = new Date(currentDue.getFullYear(), currentDue.getMonth() + 1, template.due_day);
    const nextDueStr = nextDue.toISOString().slice(0, 10);

    const { rows: existing } = await client.query(`SELECT id FROM account_payable_receivable WHERE recurring_expense_id = $1 AND due_date = $2`, [
      template.id,
      nextDueStr,
    ]);
    if (!existing[0]) {
      await client.query(
        `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, dre_category, origin_reference, recurring_expense_id)
         VALUES ($1, 'payable', $2, $3, $4, $5, $6, $7, $8)`,
        [storeId, template.counterparty_type, template.counterparty_id, nextDueStr, template.amount, template.dre_category, `recurring:${template.id}`, template.id],
      );
    }
  }

  async listTransactions(storeId: string, accountId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      amount: string;
      paid_at: Date;
      method: string | null;
      account_note: string | null;
      money_account_id: string | null;
      money_account_name: string | null;
      reversed_at: Date | null;
    }>(
      `SELECT ft.id, ft.amount, ft.paid_at, ft.method, ft.account_note, ft.money_account_id, ma.name AS money_account_name, ft.reversed_at
       FROM financial_transaction ft
       JOIN account_payable_receivable a ON a.id = ft.account_id
       LEFT JOIN money_account ma ON ma.id = ft.money_account_id
       WHERE a.store_id = $1 AND ft.account_id = $2
       ORDER BY ft.paid_at DESC`,
      [storeId, accountId],
    );
    return rows.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      paidAt: r.paid_at.toISOString(),
      method: r.method,
      accountNote: r.account_note,
      moneyAccountId: r.money_account_id,
      moneyAccountName: r.money_account_name,
      reversedAt: r.reversed_at?.toISOString() ?? null,
    }));
  }

  /** Estorna um pagamento sem apagar — devolve o valor pro saldo em aberto da conta e marca reversed_at, preservando o histórico. */
  async reversePayment(storeId: string, transactionId: string, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: txRows } = await client.query<{ id: string; account_id: string; amount: string; reversed_at: Date | null }>(
        `SELECT ft.id, ft.account_id, ft.amount, ft.reversed_at
         FROM financial_transaction ft
         JOIN account_payable_receivable a ON a.id = ft.account_id
         WHERE a.store_id = $1 AND ft.id = $2
         FOR UPDATE OF ft`,
        [storeId, transactionId],
      );
      if (!txRows[0]) throw new NotFoundException('Pagamento não encontrado');
      if (txRows[0].reversed_at) throw new BadRequestException('Esse pagamento já foi estornado');

      const { rows: accountRows } = await client.query<AccountRow>(
        `SELECT * FROM account_payable_receivable WHERE id = $1 FOR UPDATE`,
        [txRows[0].account_id],
      );
      const before = toAccountDto(accountRows[0]);

      await client.query(`UPDATE financial_transaction SET reversed_at = now() WHERE id = $1`, [transactionId]);
      await this.money.reverseByReference(client, 'financial_transaction', transactionId);

      const newPaidAmount = Math.max(Number(accountRows[0].paid_amount) - Number(txRows[0].amount), 0);
      const newStatus = newPaidAmount <= 0 ? 'open' : newPaidAmount >= Number(accountRows[0].amount) ? 'paid' : 'partially_paid';

      const { rows: updated } = await client.query<AccountRow>(
        `UPDATE account_payable_receivable SET paid_amount = $2, status = $3 WHERE id = $1 RETURNING *, NULL AS counterparty_name`,
        [txRows[0].account_id, newPaidAmount, newStatus],
      );

      await client.query('COMMIT');
      const dtoResult = toAccountDto(updated[0]);
      await this.audit.log({
        storeId,
        userId,
        entityType: 'account_payable_receivable',
        entityId: txRows[0].account_id,
        action: 'update',
        before,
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

  /** Só deixa excluir conta sem nenhum pagamento — se já tem baixa, tem que estornar primeiro (preserva o rastro financeiro). */
  async remove(storeId: string, id: string, userId?: string) {
    const { rows } = await this.pool.query<AccountRow>(`SELECT * FROM account_payable_receivable WHERE store_id = $1 AND id = $2`, [
      storeId,
      id,
    ]);
    if (!rows[0]) throw new NotFoundException('Conta não encontrada');
    if (Number(rows[0].paid_amount) > 0) {
      throw new BadRequestException('Essa conta já tem pagamento registrado — estorne o pagamento antes de excluir.');
    }

    await this.pool.query(`DELETE FROM account_payable_receivable WHERE id = $1`, [id]);
    await this.audit.log({ storeId, userId, entityType: 'account_payable_receivable', entityId: id, action: 'delete', before: toAccountDto(rows[0]) });
    return { id };
  }
}
