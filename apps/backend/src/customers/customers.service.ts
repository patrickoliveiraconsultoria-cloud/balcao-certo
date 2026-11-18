import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateCustomerInput, CreateLedgerEntryInput, UpdateCustomerInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';

const SELECT_COLUMNS = 'id, name, document, phone, credit_limit, balance_cached, employee_user_id';

interface CustomerRow {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  credit_limit: string | null;
  balance_cached: string;
  employee_user_id: string | null;
}

function toCustomerDto(row: CustomerRow) {
  return {
    id: row.id,
    name: row.name,
    document: row.document,
    phone: row.phone,
    creditLimit: row.credit_limit != null ? Number(row.credit_limit) : null,
    balanceCached: Number(row.balance_cached),
    employeeUserId: row.employee_user_id,
  };
}

@Injectable()
export class CustomersService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async findAll(storeId: string, search?: string) {
    const { rows } = await this.pool.query<CustomerRow>(
      `SELECT ${SELECT_COLUMNS} FROM customer
       WHERE store_id = $1 AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%')
       ORDER BY name`,
      [storeId, search ?? null],
    );
    return rows.map(toCustomerDto);
  }

  async findOne(storeId: string, id: string) {
    const { rows } = await this.pool.query<CustomerRow>(
      `SELECT ${SELECT_COLUMNS} FROM customer WHERE store_id = $1 AND id = $2`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Cliente não encontrado');
    return toCustomerDto(rows[0]);
  }

  async create(storeId: string, dto: CreateCustomerInput, userId?: string) {
    const { rows } = await this.pool.query<CustomerRow>(
      `INSERT INTO customer (id, store_id, name, document, phone, credit_limit, employee_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${SELECT_COLUMNS}`,
      [randomUUID(), storeId, dto.name, dto.document ?? null, dto.phone ?? null, dto.creditLimit ?? null, dto.employeeUserId ?? null],
    );
    const dtoResult = toCustomerDto(rows[0]);
    await this.audit.log({ storeId, userId, entityType: 'customer', entityId: dtoResult.id, action: 'create', after: dtoResult });
    return dtoResult;
  }

  async update(storeId: string, id: string, dto: UpdateCustomerInput, userId?: string) {
    const before = await this.findOne(storeId, id).catch(() => null);
    const { rows } = await this.pool.query<CustomerRow>(
      `UPDATE customer SET
         name = COALESCE($3, name),
         document = COALESCE($4, document),
         phone = COALESCE($5, phone),
         credit_limit = COALESCE($6, credit_limit),
         employee_user_id = COALESCE($7, employee_user_id)
       WHERE store_id = $1 AND id = $2
       RETURNING ${SELECT_COLUMNS}`,
      [storeId, id, dto.name ?? null, dto.document ?? null, dto.phone ?? null, dto.creditLimit ?? null, dto.employeeUserId ?? null],
    );
    if (!rows[0]) throw new NotFoundException('Cliente não encontrado');
    const dtoResult = toCustomerDto(rows[0]);
    await this.audit.log({ storeId, userId, entityType: 'customer', entityId: id, action: 'update', before, after: dtoResult });
    return dtoResult;
  }

  async remove(storeId: string, id: string, userId?: string) {
    const before = await this.findOne(storeId, id).catch(() => null);
    const { rowCount } = await this.pool.query(`DELETE FROM customer WHERE store_id = $1 AND id = $2`, [storeId, id]);
    if (!rowCount) throw new NotFoundException('Cliente não encontrado');
    await this.audit.log({ storeId, userId, entityType: 'customer', entityId: id, action: 'delete', before });
    return { id };
  }

  async ledger(storeId: string, customerId: string) {
    const { rows } = await this.pool.query(
      `SELECT l.id, l.customer_id AS "customerId", l.type, l.amount, l.reference_sale_id AS "referenceSaleId", l.created_at AS "createdAt"
       FROM customer_ledger l JOIN customer c ON c.id = l.customer_id
       WHERE c.store_id = $1 AND l.customer_id = $2
       ORDER BY l.created_at DESC`,
      [storeId, customerId],
    );
    return rows.map((r) => ({ ...r, amount: Number(r.amount), createdAt: r.createdAt.toISOString() }));
  }

  /**
   * Fiado: 'charge' aumenta o saldo devedor (venda fiada), 'payment' reduz
   * (cliente pagou). balance_cached é projeção — mesmo padrão de ledger
   * usado no estoque (ver packages/domain-logic/src/stock.ts).
   */
  async addLedgerEntry(storeId: string, customerId: string, dto: CreateLedgerEntryInput, userId?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: customerRows } = await client.query<CustomerRow>(
        `SELECT ${SELECT_COLUMNS} FROM customer WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, customerId],
      );
      if (!customerRows[0]) throw new NotFoundException('Cliente não encontrado');

      const delta = dto.type === 'charge' ? dto.amount : -dto.amount;

      const { rows: ledgerRows } = await client.query<{ id: string }>(
        `INSERT INTO customer_ledger (id, customer_id, type, amount) VALUES ($1, $2, $3, $4) RETURNING id`,
        [randomUUID(), customerId, dto.type, dto.amount],
      );

      const { rows: updated } = await client.query<CustomerRow>(
        `UPDATE customer SET balance_cached = balance_cached + $2 WHERE id = $1
         RETURNING ${SELECT_COLUMNS}`,
        [customerId, delta],
      );

      await client.query('COMMIT');
      await this.audit.log({
        storeId,
        userId,
        entityType: 'customer_ledger',
        entityId: ledgerRows[0].id,
        action: 'create',
        after: { customerId, type: dto.type, amount: dto.amount },
      });
      return toCustomerDto(updated[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
