import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BankClassificationRule, ClassifyBankLineInput } from '@pata-beer/shared-types';
import type { Pool, PoolClient } from 'pg';
import { AccountsService } from '../accounts/accounts.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { MoneyAccountsService } from '../money-accounts/money-accounts.service.js';

type Db = Pick<PoolClient, 'query'>;

/** Contas a pagar/receber em aberto: o vencimento pode estar até 10 dias antes ou 5 depois do débito no banco. */
const OPEN_ACCOUNT_DAYS_BEFORE = 10;
const OPEN_ACCOUNT_DAYS_AFTER = 5;

interface BankLineRow {
  id: string;
  posted_at: Date;
  description: string | null;
  amount: string;
  status: string;
  match_kind: string | null;
  matched_transaction_id: string | null;
}

/**
 * O lado "financeiro" da conciliação bancária: dar baixa em conta a pagar/
 * receber em aberto quando o dinheiro aparece no extrato, lançar a linha sem
 * par numa conta do plano de contas (despesa, pró-labore, empréstimo...) e as
 * regras que fazem isso sozinho nas próximas importações.
 */
@Injectable()
export class BankLedgerService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly money: MoneyAccountsService,
  ) {}

  /** Conta "banco" em Contas e saldos, se houver: os lançamentos do extrato mexem no saldo dela. */
  async bankMoneyAccountId(db: Db, storeId: string): Promise<string | null> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM money_account WHERE store_id = $1 AND kind = 'bank' AND active ORDER BY created_at LIMIT 1`,
      [storeId],
    );
    return rows[0]?.id ?? null;
  }

  /**
   * Baixa automática: conta a pagar (saída) ou a receber (entrada) ainda em
   * aberto, com o valor que falta igual ao da linha e vencimento perto da data.
   * Devolve o pagamento criado, ou null.
   */
  async settleOpenAccount(client: PoolClient, storeId: string, line: { id: string; postedAt: string; amount: number }): Promise<string | null> {
    const type = line.amount < 0 ? 'payable' : 'receivable';
    const value = Math.abs(line.amount);
    const { rows } = await client.query<{ id: string; amount: string; paid_amount: string; due_date: Date; recurring_expense_id: string | null; description: string | null }>(
      `SELECT id, amount, paid_amount, due_date, recurring_expense_id, description FROM account_payable_receivable
       WHERE store_id = $1 AND type = $2 AND status <> 'paid'
         AND ABS((amount - paid_amount) - $3) < 0.01
         AND due_date BETWEEN $4::date - ${OPEN_ACCOUNT_DAYS_BEFORE} AND $4::date + ${OPEN_ACCOUNT_DAYS_AFTER}
       ORDER BY ABS(due_date - $4::date)
       LIMIT 1
       FOR UPDATE`,
      [storeId, type, value, line.postedAt],
    );
    const account = rows[0];
    if (!account) return null;

    const bankId = await this.bankMoneyAccountId(client, storeId);
    const ftId = await this.insertTransaction(client, storeId, {
      accountId: account.id,
      amount: value,
      postedAt: line.postedAt,
      bankId,
      isPayable: type === 'payable',
      description: account.description,
    });
    await client.query(`UPDATE account_payable_receivable SET paid_amount = amount, status = 'paid' WHERE id = $1`, [account.id]);
    await this.accounts.createNextRecurrence(client, storeId, account);
    return ftId;
  }

  private async insertTransaction(
    client: Db,
    storeId: string,
    t: { accountId: string; amount: number; postedAt: string; bankId: string | null; isPayable: boolean; description: string | null },
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO financial_transaction (account_id, amount, paid_at, method, reconciled_at, money_account_id, account_note)
       VALUES ($1, $2, $3, 'bank', now(), $4, 'Baixa pela conciliação bancária') RETURNING id`,
      [t.accountId, t.amount, t.postedAt, t.bankId],
    );
    if (t.bankId) {
      await this.money.record(client, {
        storeId,
        accountId: t.bankId,
        amount: t.isPayable ? -t.amount : t.amount,
        kind: t.isPayable ? 'payment' : 'receipt',
        occurredAt: t.postedAt,
        referenceType: 'financial_transaction',
        referenceId: rows[0].id,
        description: t.description,
      });
    }
    return rows[0].id;
  }

  /** Cria a conta já paga a partir da linha, na conta do plano de contas escolhida. */
  private async recordFromLine(
    client: PoolClient,
    storeId: string,
    line: { id: string; postedAt: string; amount: number },
    chartOfAccountId: string,
    description: string | null,
  ): Promise<string> {
    const { rows: chart } = await client.query<{ dre_group: string }>(
      `SELECT dre_group FROM chart_of_account WHERE id = $1 AND store_id = $2`,
      [chartOfAccountId, storeId],
    );
    if (!chart[0]) throw new BadRequestException('Categoria não encontrada.');
    const isPayable = line.amount < 0;
    const value = Math.abs(line.amount);
    const { rows: acc } = await client.query<{ id: string }>(
      `INSERT INTO account_payable_receivable
         (store_id, type, counterparty_type, due_date, amount, paid_amount, status, dre_category, chart_of_account_id, origin_reference, description)
       VALUES ($1, $2, 'other', $3, $4, $4, 'paid', $5, $6, $7, $8)
       RETURNING id`,
      [storeId, isPayable ? 'payable' : 'receivable', line.postedAt, value, chart[0].dre_group, chartOfAccountId, `bank_line:${line.id}`, description],
    );
    const bankId = await this.bankMoneyAccountId(client, storeId);
    return this.insertTransaction(client, storeId, {
      accountId: acc[0].id,
      amount: value,
      postedAt: line.postedAt,
      bankId,
      isPayable,
      description,
    });
  }

  /** Regra que vale para a linha (trecho da descrição + entrada/saída), se houver. */
  async findRule(db: Db, storeId: string, description: string | null, amount: number) {
    if (!description) return null;
    const { rows } = await db.query<{ id: string; chart_of_account_id: string | null }>(
      `SELECT id, chart_of_account_id FROM bank_classification_rule
       WHERE store_id = $1 AND direction = $2 AND position(lower(pattern) in lower($3)) > 0
       ORDER BY length(pattern) DESC LIMIT 1`,
      [storeId, amount < 0 ? 'out' : 'in', description],
    );
    return rows[0] ?? null;
  }

  /** Aplica uma regra encontrada à linha (dentro da transação da importação). */
  async applyRule(client: PoolClient, storeId: string, line: { id: string; postedAt: string; amount: number; description: string | null }, rule: { chart_of_account_id: string | null }) {
    if (!rule.chart_of_account_id) {
      await client.query(`UPDATE bank_statement_line SET status = 'ignored', match_kind = 'transfer' WHERE id = $1`, [line.id]);
      return;
    }
    const ftId = await this.recordFromLine(client, storeId, line, rule.chart_of_account_id, line.description);
    await client.query(`UPDATE bank_statement_line SET status = 'matched', match_kind = 'created', matched_transaction_id = $2 WHERE id = $1`, [line.id, ftId]);
  }

  private async lockLine(client: PoolClient, storeId: string, lineId: string): Promise<BankLineRow> {
    const { rows } = await client.query<BankLineRow>(
      `SELECT b.id, b.posted_at, b.description, b.amount, b.status, b.match_kind, b.matched_transaction_id
       FROM bank_statement_line b JOIN bank_statement_import i ON i.id = b.import_id
       WHERE b.id = $1 AND i.store_id = $2
       FOR UPDATE OF b`,
      [lineId, storeId],
    );
    if (!rows[0]) throw new NotFoundException('Linha do extrato não encontrada');
    return rows[0];
  }

  /** Botão "Lançar" da linha sem par. */
  async classify(storeId: string, lineId: string, input: ClassifyBankLineInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const row = await this.lockLine(client, storeId, lineId);
      if (row.status !== 'unmatched') throw new BadRequestException('Essa linha já foi conciliada. Desfaça antes de mudar.');
      const line = {
        id: row.id,
        postedAt: row.posted_at.toISOString().slice(0, 10),
        amount: Number(row.amount),
        description: input.description?.trim() || row.description,
      };
      const chartId = input.transfer ? null : (input.chartOfAccountId ?? null);
      await this.applyRule(client, storeId, line, { chart_of_account_id: chartId });

      if (input.rememberPattern) {
        await client.query(
          `INSERT INTO bank_classification_rule (store_id, pattern, direction, chart_of_account_id, created_by)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (store_id, lower(pattern), direction) DO UPDATE SET chart_of_account_id = EXCLUDED.chart_of_account_id`,
          [storeId, input.rememberPattern.trim(), line.amount < 0 ? 'out' : 'in', chartId, userId ?? null],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log({ storeId, userId, entityType: 'bank_statement_line', entityId: lineId, action: 'update', after: input });
  }

  /** Desfaz um lançamento feito a partir da linha (à mão ou por regra) ou a marcação de transferência. */
  async unclassify(storeId: string, lineId: string, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const row = await this.lockLine(client, storeId, lineId);
      if (row.match_kind !== 'created' && row.match_kind !== 'transfer') {
        throw new BadRequestException('Só dá para desfazer o que foi lançado a partir do extrato.');
      }
      await client.query(`UPDATE bank_statement_line SET status = 'unmatched', match_kind = NULL, matched_transaction_id = NULL WHERE id = $1`, [lineId]);
      if (row.match_kind === 'created' && row.matched_transaction_id) {
        await this.money.reverseByReference(client, 'financial_transaction', row.matched_transaction_id);
        await client.query(`DELETE FROM account_payable_receivable WHERE store_id = $1 AND origin_reference = $2`, [storeId, `bank_line:${lineId}`]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log({ storeId, userId, entityType: 'bank_statement_line', entityId: lineId, action: 'update', after: { undone: true } });
  }

  async listRules(storeId: string): Promise<BankClassificationRule[]> {
    const { rows } = await this.pool.query<{ id: string; pattern: string; direction: 'in' | 'out'; chart_of_account_id: string | null; name: string | null }>(
      `SELECT r.id, r.pattern, r.direction, r.chart_of_account_id, c.name
       FROM bank_classification_rule r LEFT JOIN chart_of_account c ON c.id = r.chart_of_account_id
       WHERE r.store_id = $1 ORDER BY r.direction, lower(r.pattern)`,
      [storeId],
    );
    return rows.map((r) => ({ id: r.id, pattern: r.pattern, direction: r.direction, chartOfAccountId: r.chart_of_account_id, chartOfAccountName: r.name }));
  }

  async deleteRule(storeId: string, ruleId: string, userId?: string) {
    const { rowCount } = await this.pool.query(`DELETE FROM bank_classification_rule WHERE id = $1 AND store_id = $2`, [ruleId, storeId]);
    if (!rowCount) throw new NotFoundException('Regra não encontrada');
    await this.audit.log({ storeId, userId, entityType: 'bank_classification_rule', entityId: ruleId, action: 'delete' });
  }
}
