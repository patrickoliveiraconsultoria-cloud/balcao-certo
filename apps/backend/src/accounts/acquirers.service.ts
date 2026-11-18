import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateAcquirerFeeRuleInput, CreateAcquirerInput } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export interface AcquirerRow {
  id: string;
  name: string;
}

interface AcquirerFeeRuleRow {
  id: string;
  acquirer_id: string;
  payment_method: string;
  card_brand: string | null;
  fee_percent: string;
  valid_from: Date;
}

function toFeeRuleDto(row: AcquirerFeeRuleRow) {
  return {
    id: row.id,
    acquirerId: row.acquirer_id,
    paymentMethod: row.payment_method,
    cardBrand: row.card_brand,
    feePercent: Number(row.fee_percent),
    validFrom: row.valid_from.toISOString(),
  };
}

@Injectable()
export class AcquirersService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query<AcquirerRow>(`SELECT id, name FROM acquirer WHERE store_id = $1 ORDER BY name`, [
      storeId,
    ]);
    return rows;
  }

  async create(storeId: string, dto: CreateAcquirerInput) {
    const { rows } = await this.pool.query<AcquirerRow>(
      `INSERT INTO acquirer (store_id, name) VALUES ($1, $2) RETURNING id, name`,
      [storeId, dto.name],
    );
    return rows[0];
  }

  /** Taxas vigentes hoje — a mais recente valid_from por forma de pagamento, mesmo padrão usado no cálculo da venda. */
  async listFeeRules(storeId: string, acquirerId: string) {
    const { rows } = await this.pool.query<AcquirerFeeRuleRow>(
      `SELECT fr.id, fr.acquirer_id, fr.payment_method, fr.card_brand, fr.fee_percent, fr.valid_from
       FROM acquirer_fee_rule fr
       JOIN acquirer a ON a.id = fr.acquirer_id
       WHERE a.store_id = $1 AND fr.acquirer_id = $2
       ORDER BY fr.payment_method, fr.card_brand, fr.valid_from DESC`,
      [storeId, acquirerId],
    );
    return rows.map(toFeeRuleDto);
  }

  async createFeeRule(storeId: string, acquirerId: string, dto: CreateAcquirerFeeRuleInput) {
    const { rows: acquirerRows } = await this.pool.query(`SELECT id FROM acquirer WHERE store_id = $1 AND id = $2`, [
      storeId,
      acquirerId,
    ]);
    if (!acquirerRows[0]) throw new NotFoundException('Adquirente não encontrado');

    // Nova regra sempre com valid_from a partir de agora (ou da data informada) —
    // não sobrescreve a anterior, assim o histórico de taxa fica íntegro pra
    // vendas já lançadas que guardaram o fee_percent_snapshot vigente na hora.
    const { rows } = await this.pool.query<AcquirerFeeRuleRow>(
      `INSERT INTO acquirer_fee_rule (acquirer_id, payment_method, card_brand, fee_percent, valid_from)
       VALUES ($1, $2, $3, $4, COALESCE($5, now()))
       RETURNING id, acquirer_id, payment_method, card_brand, fee_percent, valid_from`,
      [acquirerId, dto.paymentMethod, dto.cardBrand ?? null, dto.feePercent, dto.validFrom ?? null],
    );
    return toFeeRuleDto(rows[0]);
  }
}
