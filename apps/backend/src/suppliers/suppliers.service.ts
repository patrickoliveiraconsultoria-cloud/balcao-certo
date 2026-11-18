import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CnpjLookupResult, CreateSupplierInput, UpdateSupplierInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';

const SUPPLIER_COLUMNS = `id, name, document, phone, default_payment_terms AS "defaultPaymentTerms",
  state_registration AS "stateRegistration", contact_name AS "contactName", salesperson_name AS "salespersonName"`;

@Injectable()
export class SuppliersService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async findAll(storeId: string, search?: string) {
    const { rows } = await this.pool.query(
      `SELECT ${SUPPLIER_COLUMNS}
       FROM supplier
       WHERE store_id = $1 AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%')
       ORDER BY name`,
      [storeId, search ?? null],
    );
    return rows;
  }

  async findOne(storeId: string, id: string) {
    const { rows } = await this.pool.query(
      `SELECT ${SUPPLIER_COLUMNS} FROM supplier WHERE store_id = $1 AND id = $2`,
      [storeId, id],
    );
    if (!rows[0]) throw new NotFoundException('Fornecedor não encontrado');
    return rows[0];
  }

  /**
   * Dados públicos da Receita Federal (via BrasilAPI) — só o que é
   * federal e único no Brasil: razão social, nome fantasia e telefone.
   * Inscrição estadual é cadastro estadual (27 sistemas diferentes, sem
   * API unificada) e contato/vendedor não são dado público — ficam manuais.
   */
  async lookupCnpj(cnpj: string): Promise<CnpjLookupResult> {
    const digits = cnpj.replace(/\D/g, '');
    if (digits.length !== 14) throw new BadRequestException('CNPJ inválido — precisa ter 14 dígitos');

    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
    if (!response.ok) throw new BadRequestException('CNPJ não encontrado na Receita Federal');
    const data = (await response.json()) as {
      razao_social?: string;
      nome_fantasia?: string | null;
      ddd_telefone_1?: string | null;
      descricao_situacao_cadastral?: string;
    };

    return {
      name: data.razao_social ?? '',
      tradeName: data.nome_fantasia || null,
      phone: data.ddd_telefone_1 || null,
      active: data.descricao_situacao_cadastral === 'ATIVA',
    };
  }

  async create(storeId: string, dto: CreateSupplierInput, userId?: string) {
    const { rows } = await this.pool.query(
      `INSERT INTO supplier (store_id, name, document, phone, default_payment_terms, state_registration, contact_name, salesperson_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${SUPPLIER_COLUMNS}`,
      [
        storeId,
        dto.name,
        dto.document,
        dto.phone ?? null,
        dto.defaultPaymentTerms ?? null,
        dto.stateRegistration ?? null,
        dto.contactName ?? null,
        dto.salespersonName ?? null,
      ],
    );
    await this.audit.log({ storeId, userId, entityType: 'supplier', entityId: rows[0].id, action: 'create', after: rows[0] });
    return rows[0];
  }

  async update(storeId: string, id: string, dto: UpdateSupplierInput, userId?: string) {
    const before = await this.pool.query(`SELECT * FROM supplier WHERE store_id = $1 AND id = $2`, [storeId, id]);
    const { rows } = await this.pool.query(
      `UPDATE supplier SET
         name = COALESCE($3, name),
         document = COALESCE($4, document),
         phone = COALESCE($5, phone),
         default_payment_terms = COALESCE($6, default_payment_terms),
         state_registration = COALESCE($7, state_registration),
         contact_name = COALESCE($8, contact_name),
         salesperson_name = COALESCE($9, salesperson_name)
       WHERE store_id = $1 AND id = $2
       RETURNING ${SUPPLIER_COLUMNS}`,
      [
        storeId,
        id,
        dto.name ?? null,
        dto.document ?? null,
        dto.phone ?? null,
        dto.defaultPaymentTerms ?? null,
        dto.stateRegistration ?? null,
        dto.contactName ?? null,
        dto.salespersonName ?? null,
      ],
    );
    if (!rows[0]) throw new NotFoundException('Fornecedor não encontrado');
    await this.audit.log({ storeId, userId, entityType: 'supplier', entityId: id, action: 'update', before: before.rows[0], after: rows[0] });
    return rows[0];
  }

  async remove(storeId: string, id: string, userId?: string) {
    const before = await this.pool.query(`SELECT * FROM supplier WHERE store_id = $1 AND id = $2`, [storeId, id]);
    const { rowCount } = await this.pool.query(`DELETE FROM supplier WHERE store_id = $1 AND id = $2`, [
      storeId,
      id,
    ]);
    if (!rowCount) throw new NotFoundException('Fornecedor não encontrado');
    await this.audit.log({ storeId, userId, entityType: 'supplier', entityId: id, action: 'delete', before: before.rows[0] });
    return { id };
  }
}
