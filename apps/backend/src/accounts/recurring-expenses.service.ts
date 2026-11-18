import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateRecurringExpenseInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';

function toDto(row: {
  id: string;
  description: string;
  counterparty_type: string;
  counterparty_id: string | null;
  amount: string;
  due_day: number;
  dre_category: string;
  active: boolean;
}) {
  return {
    id: row.id,
    description: row.description,
    counterpartyType: row.counterparty_type,
    counterpartyId: row.counterparty_id,
    amount: Number(row.amount),
    dueDay: row.due_day,
    dreCategory: row.dre_category,
    active: row.active,
  };
}

@Injectable()
export class RecurringExpensesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT id, description, counterparty_type, counterparty_id, amount, due_day, dre_category, active
       FROM recurring_expense WHERE store_id = $1 ORDER BY description`,
      [storeId],
    );
    return rows.map(toDto);
  }

  /** Cria o molde e já lança a primeira ocorrência — nesse mês, se o dia ainda não passou, senão no mês seguinte. */
  async create(storeId: string, dto: CreateRecurringExpenseInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: templateRows } = await client.query<{ id: string }>(
        `INSERT INTO recurring_expense (store_id, description, counterparty_type, counterparty_id, amount, due_day, dre_category)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [storeId, dto.description, dto.counterpartyType, dto.counterpartyId ?? null, dto.amount, dto.dueDay, dto.dreCategory],
      );
      const templateId = templateRows[0].id;

      const today = new Date();
      const firstDue =
        today.getDate() <= dto.dueDay
          ? new Date(today.getFullYear(), today.getMonth(), dto.dueDay)
          : new Date(today.getFullYear(), today.getMonth() + 1, dto.dueDay);

      await client.query(
        `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, counterparty_id, due_date, amount, dre_category, origin_reference, recurring_expense_id)
         VALUES ($1, 'payable', $2, $3, $4, $5, $6, $7, $8)`,
        [
          storeId,
          dto.counterpartyType,
          dto.counterpartyId ?? null,
          firstDue.toISOString().slice(0, 10),
          dto.amount,
          dto.dreCategory,
          `recurring:${templateId}`,
          templateId,
        ],
      );

      await client.query('COMMIT');
      const result = { id: templateId, description: dto.description, counterpartyType: dto.counterpartyType, counterpartyId: dto.counterpartyId ?? null, amount: dto.amount, dueDay: dto.dueDay, dreCategory: dto.dreCategory, active: true };
      await this.audit.log({ storeId, userId, entityType: 'recurring_expense', entityId: templateId, action: 'create', after: result });
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deactivate(storeId: string, id: string, userId?: string) {
    const { rows } = await this.pool.query(
      `UPDATE recurring_expense SET active = false WHERE store_id = $1 AND id = $2
       RETURNING id, description, counterparty_type, counterparty_id, amount, due_day, dre_category, active`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Despesa recorrente não encontrada');
    const dtoResult = toDto(rows[0]);
    await this.audit.log({ storeId, userId, entityType: 'recurring_expense', entityId: id, action: 'update', after: dtoResult });
    return dtoResult;
  }
}
