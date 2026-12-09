import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdjustMoneyInput,
  CreateMoneyAccountInput,
  MoneyAccount,
  MoneyMovement,
  MoneyMovementKind,
  OwnerDrawInput,
  OwnerPayExpenseInput,
  OwnerSummary,
  TransferMoneyInput,
  UpdateMoneyAccountInput,
} from '@pata-beer/shared-types';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { ownerOutstanding } from './ledger.js';

type Queryable = Pick<PoolClient, 'query'>;

export interface RecordMovementInput {
  storeId: string;
  accountId: string;
  amount: number;
  kind: MoneyMovementKind;
  occurredAt: string | Date;
  transferId?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  description?: string | null;
  createdBy?: string | null;
}

interface AccountRow {
  id: string;
  name: string;
  kind: MoneyAccount['kind'];
  terminal_id: string | null;
  active: boolean;
  opening_balance: string;
  opening_date: Date;
  balance: string;
}

const toAccount = (r: AccountRow): MoneyAccount => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  terminalId: r.terminal_id,
  active: r.active,
  openingBalance: Number(r.opening_balance),
  openingDate: r.opening_date.toISOString().slice(0, 10),
  balance: Number(r.balance),
});

const ACCOUNT_SELECT = `
  SELECT a.id, a.name, a.kind, a.terminal_id, a.active, a.opening_balance, a.opening_date,
         a.opening_balance + COALESCE((SELECT SUM(m.amount) FROM money_movement m
                                       WHERE m.account_id = a.id AND m.reversed_at IS NULL), 0) AS balance
  FROM money_account a`;

/**
 * Contas financeiras e o livro-razão (money_movement). Saldo = saldo
 * inicial + movimentos não estornados. Outros módulos (sync, contas a
 * pagar) lançam movimentos pelo `record`/`transfer` passando o client da
 * transação deles, pra o lançamento entrar ou sair junto com a operação.
 */
@Injectable()
export class MoneyAccountsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async list(storeId: string): Promise<MoneyAccount[]> {
    const { rows } = await this.pool.query<AccountRow>(
      `${ACCOUNT_SELECT} WHERE a.store_id = $1
       ORDER BY a.active DESC, array_position(ARRAY['drawer','owner','safe','bank','credit_card','other'], a.kind), a.name`,
      [storeId],
    );
    return rows.map(toAccount);
  }

  async get(storeId: string, id: string, db: Queryable = this.pool): Promise<MoneyAccount> {
    const { rows } = await db.query<AccountRow>(`${ACCOUNT_SELECT} WHERE a.store_id = $1 AND a.id = $2`, [storeId, id]);
    if (!rows[0]) throw new NotFoundException('Conta não encontrada');
    return toAccount(rows[0]);
  }

  async create(storeId: string, userId: string | null, dto: CreateMoneyAccountInput): Promise<MoneyAccount> {
    const { rows } = await this.pool
      .query<{ id: string }>(
        `INSERT INTO money_account (store_id, name, kind, opening_balance, opening_date)
         VALUES ($1, $2, $3, $4, COALESCE($5::date, current_date)) RETURNING id`,
        [storeId, dto.name, dto.kind, dto.openingBalance, dto.openingDate ?? null],
      )
      .catch((err: { code?: string }) => {
        if (err.code === '23505') throw new BadRequestException('Já existe uma conta com esse nome.');
        throw err;
      });
    const account = await this.get(storeId, rows[0].id);
    await this.audit.log({ storeId, userId, entityType: 'money_account', entityId: account.id, action: 'create', after: account });
    return account;
  }

  async update(storeId: string, userId: string | null, id: string, dto: UpdateMoneyAccountInput): Promise<MoneyAccount> {
    const before = await this.get(storeId, id);
    await this.pool
      .query(`UPDATE money_account SET name = COALESCE($3, name), active = COALESCE($4, active) WHERE store_id = $1 AND id = $2`, [
        storeId,
        id,
        dto.name ?? null,
        dto.active ?? null,
      ])
      .catch((err: { code?: string }) => {
        if (err.code === '23505') throw new BadRequestException('Já existe uma conta com esse nome.');
        throw err;
      });
    const after = await this.get(storeId, id);
    await this.audit.log({ storeId, userId, entityType: 'money_account', entityId: id, action: 'update', before, after });
    return after;
  }

  /** Extrato da conta, mais recente primeiro, com o saldo depois de cada movimento. */
  async statement(storeId: string, id: string, range: { from?: string; to?: string }): Promise<MoneyMovement[]> {
    await this.get(storeId, id);
    const { rows } = await this.pool.query<{
      id: string;
      account_id: string;
      amount: string;
      occurred_at: Date;
      kind: MoneyMovementKind;
      transfer_id: string | null;
      counterpart_name: string | null;
      reference_type: string | null;
      reference_id: string | null;
      description: string | null;
      created_by_name: string | null;
      reversed_at: Date | null;
      balance_after: string;
    }>(
      `WITH ledger AS (
         SELECT m.*,
                a.opening_balance + SUM(CASE WHEN m.reversed_at IS NULL THEN m.amount ELSE 0 END)
                  OVER (ORDER BY m.occurred_at, m.created_at, m.id) AS balance_after
         FROM money_movement m JOIN money_account a ON a.id = m.account_id
         WHERE m.account_id = $1
       )
       SELECT l.id, l.account_id, l.amount, l.occurred_at, l.kind, l.transfer_id, l.reference_type, l.reference_id,
              l.description, u.name AS created_by_name, l.reversed_at, l.balance_after,
              (SELECT ca.name FROM money_movement o JOIN money_account ca ON ca.id = o.account_id
               WHERE o.transfer_id = l.transfer_id AND o.id <> l.id LIMIT 1) AS counterpart_name
       FROM ledger l LEFT JOIN app_user u ON u.id = l.created_by
       WHERE ($2::timestamptz IS NULL OR l.occurred_at >= $2) AND ($3::timestamptz IS NULL OR l.occurred_at < $3)
       ORDER BY l.occurred_at DESC, l.created_at DESC
       LIMIT 500`,
      [id, range.from ?? null, range.to ?? null],
    );
    return rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      amount: Number(r.amount),
      occurredAt: r.occurred_at.toISOString(),
      kind: r.kind,
      transferId: r.transfer_id,
      counterpartAccountName: r.counterpart_name,
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      description: r.description,
      createdByName: r.created_by_name,
      reversedAt: r.reversed_at?.toISOString() ?? null,
      balanceAfter: Number(r.balance_after),
    }));
  }

  /** Lança um movimento. Idempotente pela referência (reprocessar o mesmo evento não duplica). */
  async record(db: Queryable, m: RecordMovementInput): Promise<void> {
    if (Math.abs(m.amount) < 0.005) return;
    await db.query(
      `INSERT INTO money_movement (store_id, account_id, amount, kind, occurred_at, transfer_id, reference_type, reference_id, description, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (reference_type, reference_id, kind, account_id) WHERE reference_id IS NOT NULL DO NOTHING`,
      [
        m.storeId,
        m.accountId,
        Math.round(m.amount * 100) / 100,
        m.kind,
        m.occurredAt,
        m.transferId ?? null,
        m.referenceType ?? null,
        m.referenceId ?? null,
        m.description ?? null,
        m.createdBy ?? null,
      ],
    );
  }

  /** Conta existe, é desta loja e está ativa — senão 400. */
  async assertUsable(db: Queryable, storeId: string, accountId: string): Promise<void> {
    const { rows } = await db.query<{ active: boolean }>(`SELECT active FROM money_account WHERE store_id = $1 AND id = $2`, [
      storeId,
      accountId,
    ]);
    if (!rows[0]) throw new BadRequestException('Conta financeira não encontrada');
    if (!rows[0].active) throw new BadRequestException('Essa conta está desativada');
  }

  /**
   * Transferência entre duas contas: um par de movimentos com o mesmo
   * transfer_id. `referenceType/Id` (opcionais, uso interno do sync)
   * tornam a transferência idempotente.
   */
  async transfer(
    storeId: string,
    userId: string | null,
    dto: TransferMoneyInput & { referenceType?: string; referenceId?: string },
    client?: PoolClient,
  ): Promise<{ transferId: string }> {
    if (dto.fromAccountId === dto.toAccountId) throw new BadRequestException('Origem e destino precisam ser contas diferentes');
    if (!(dto.amount > 0)) throw new BadRequestException('Valor precisa ser maior que zero');

    return this.inTransaction(client, async (db) => {
      await this.assertUsable(db, storeId, dto.fromAccountId);
      await this.assertUsable(db, storeId, dto.toAccountId);
      const transferId = randomUUID();
      const occurredAt = dto.occurredAt ?? new Date().toISOString();
      const common = {
        storeId,
        kind: 'transfer' as const,
        occurredAt,
        transferId,
        referenceType: dto.referenceType ?? null,
        referenceId: dto.referenceId ?? null,
        description: dto.description ?? null,
        createdBy: userId,
      };
      await this.record(db, { ...common, accountId: dto.fromAccountId, amount: -dto.amount });
      await this.record(db, { ...common, accountId: dto.toAccountId, amount: dto.amount });
      if (!client) {
        await this.audit.log({ storeId, userId, entityType: 'money_transfer', entityId: transferId, action: 'create', after: dto });
      }
      return { transferId };
    });
  }

  /** Acerto manual (ex.: contagem do cofre), sempre com motivo. */
  async adjust(storeId: string, userId: string | null, dto: AdjustMoneyInput): Promise<MoneyAccount> {
    await this.assertUsable(this.pool, storeId, dto.accountId);
    await this.record(this.pool, {
      storeId,
      accountId: dto.accountId,
      amount: dto.amount,
      kind: 'adjustment',
      occurredAt: new Date().toISOString(),
      description: dto.reason,
      createdBy: userId,
    });
    await this.audit.log({ storeId, userId, entityType: 'money_account', entityId: dto.accountId, action: 'update', after: dto });
    return this.get(storeId, dto.accountId);
  }

  /** Estorna os movimentos ligados a uma referência (ex.: pagamento estornado). */
  async reverseByReference(db: Queryable, referenceType: string, referenceId: string): Promise<void> {
    await db.query(
      `UPDATE money_movement SET reversed_at = now()
       WHERE reference_type = $1 AND reference_id = $2 AND reversed_at IS NULL`,
      [referenceType, referenceId],
    );
  }

  /** Gaveta do terminal; cria na primeira vez (terminal cadastrado depois da migration). */
  async ensureDrawer(db: Queryable, storeId: string, terminalId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM money_account WHERE terminal_id = $1`, [terminalId]);
    if (rows[0]) return rows[0].id;
    const { rows: created } = await db.query<{ id: string }>(
      `INSERT INTO money_account (store_id, name, kind, terminal_id)
       SELECT $1, 'Gaveta — ' || t.label ||
              CASE WHEN EXISTS (SELECT 1 FROM money_account WHERE store_id = $1 AND name = 'Gaveta — ' || t.label)
                   THEN ' (' || left(t.id::text, 4) || ')' ELSE '' END,
              'drawer', t.id
       FROM terminal t WHERE t.id = $2
       ON CONFLICT (terminal_id) WHERE terminal_id IS NOT NULL DO UPDATE SET terminal_id = EXCLUDED.terminal_id
       RETURNING id`,
      [storeId, terminalId],
    );
    return created[0].id;
  }

  /** Conta "Dinheiro com o dono" padrão: a primeira do tipo owner (cria se não houver). */
  async ownerAccountId(db: Queryable, storeId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM money_account WHERE store_id = $1 AND kind = 'owner' AND active ORDER BY created_at LIMIT 1`,
      [storeId],
    );
    if (rows[0]) return rows[0].id;
    const { rows: created } = await db.query<{ id: string }>(
      `INSERT INTO money_account (store_id, name, kind) VALUES ($1, 'Dinheiro com o dono', 'owner')
       ON CONFLICT (store_id, name) DO UPDATE SET active = true RETURNING id`,
      [storeId],
    );
    return created[0].id;
  }

  async ownerSummary(storeId: string): Promise<OwnerSummary> {
    const accountId = await this.ownerAccountId(this.pool, storeId);
    const account = await this.get(storeId, accountId);
    const { rows } = await this.pool.query<{ amount: string; occurred_at: Date; reversed_at: Date | null }>(
      `SELECT amount, occurred_at, reversed_at FROM money_movement WHERE account_id = $1`,
      [accountId],
    );
    const opening =
      account.openingBalance > 0 ? [{ amount: account.openingBalance, occurredAt: `${account.openingDate}T00:00:00.000Z`, reversedAt: null }] : [];
    const { outstanding, oldestDays } = ownerOutstanding(
      [
        ...opening,
        ...rows.map((r) => ({ amount: Number(r.amount), occurredAt: r.occurred_at.toISOString(), reversedAt: r.reversed_at?.toISOString() ?? null })),
      ],
      new Date(),
    );
    return { accountId, accountName: account.name, balance: account.balance, outstanding, oldestDays };
  }

  private async assertOwnerAccount(db: Queryable, storeId: string, accountId: string): Promise<void> {
    await this.assertUsable(db, storeId, accountId);
    const { rows } = await db.query<{ kind: string }>(`SELECT kind FROM money_account WHERE id = $1`, [accountId]);
    if (rows[0]?.kind !== 'owner') throw new BadRequestException('Essa ação é só para a conta do dono');
  }

  /** Uso pessoal do dono — sai da conta dele e fica fora das despesas do DRE ("Retiradas dos sócios"). */
  async ownerDraw(storeId: string, userId: string | null, dto: OwnerDrawInput): Promise<MoneyAccount> {
    await this.assertOwnerAccount(this.pool, storeId, dto.accountId);
    await this.record(this.pool, {
      storeId,
      accountId: dto.accountId,
      amount: -dto.amount,
      kind: 'owner_draw',
      occurredAt: dto.occurredAt ?? new Date().toISOString(),
      description: dto.description ?? 'Uso pessoal',
      createdBy: userId,
    });
    await this.audit.log({ storeId, userId, entityType: 'money_owner_draw', entityId: dto.accountId, action: 'create', after: dto });
    return this.get(storeId, dto.accountId);
  }

  /**
   * Dono pagou uma despesa da empresa com o dinheiro que estava com ele:
   * cria a conta a pagar já paga (grupo do DRE vem do plano de contas), o
   * pagamento com origem = conta do dono e o movimento — tudo junto.
   */
  async ownerPayExpense(storeId: string, userId: string | null, dto: OwnerPayExpenseInput): Promise<MoneyAccount> {
    await this.inTransaction(undefined, async (db) => {
      await this.assertOwnerAccount(db, storeId, dto.accountId);
      const { rows: chart } = await db.query<{ dre_group: string }>(
        `SELECT dre_group FROM chart_of_account WHERE store_id = $1 AND id = $2 AND active`,
        [storeId, dto.chartOfAccountId],
      );
      if (!chart[0]) throw new BadRequestException('Plano de contas não encontrado');
      const occurredAt = dto.occurredAt ?? new Date().toISOString();
      const { rows: payable } = await db.query<{ id: string }>(
        `INSERT INTO account_payable_receivable
           (store_id, type, counterparty_type, due_date, amount, paid_amount, status, dre_category, chart_of_account_id, description, origin_reference)
         VALUES ($1, 'payable', 'other', $2::date, $3, $3, 'paid', $4, $5, $6, 'owner_expense')
         RETURNING id`,
        [storeId, occurredAt, dto.amount, chart[0].dre_group, dto.chartOfAccountId, dto.description],
      );
      const { rows: ft } = await db.query<{ id: string }>(
        `INSERT INTO financial_transaction (account_id, amount, paid_at, method, money_account_id)
         VALUES ($1, $2, $3, 'dinheiro', $4) RETURNING id`,
        [payable[0].id, dto.amount, occurredAt, dto.accountId],
      );
      await this.record(db, {
        storeId,
        accountId: dto.accountId,
        amount: -dto.amount,
        kind: 'payment',
        occurredAt,
        referenceType: 'financial_transaction',
        referenceId: ft[0].id,
        description: dto.description,
        createdBy: userId,
      });
    });
    await this.audit.log({ storeId, userId, entityType: 'money_owner_expense', entityId: dto.accountId, action: 'create', after: dto });
    return this.get(storeId, dto.accountId);
  }

  private async inTransaction<T>(client: PoolClient | undefined, fn: (db: PoolClient) => Promise<T>): Promise<T> {
    if (client) return fn(client);
    const own = await this.pool.connect();
    try {
      await own.query('BEGIN');
      const result = await fn(own);
      await own.query('COMMIT');
      return result;
    } catch (err) {
      await own.query('ROLLBACK');
      throw err;
    } finally {
      own.release();
    }
  }
}
