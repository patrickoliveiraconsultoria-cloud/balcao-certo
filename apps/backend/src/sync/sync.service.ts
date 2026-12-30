import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  CashClosingEventPayloadSchema,
  CashMovementEventPayloadSchema,
  CashOpeningEventPayloadSchema,
  CustomerLedgerEventPayloadSchema,
  SaleEventPayloadSchema,
  SaleItemEventPayloadSchema,
  SalePaymentEventPayloadSchema,
  StockMovementEventPayloadSchema,
  type SyncPullRequest,
  type SyncPullResponse,
  type SyncPushRequest,
  type SyncPushResult,
} from '@pata-beer/shared-types';
import type { PoolClient, Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { MoneyAccountsService } from '../money-accounts/money-accounts.service.js';
import { comboSaleCost } from '../products/product-cost.js';
import { handoverTransfer } from './cash-ledger.js';

/**
 * Real push/pull implementation for Fase 1. Covers the aggregate types that
 * exist by Fase 1: sale, sale_item, sale_payment, stock_movement. Later
 * phases (purchase, customer_ledger, inventory_count) add their own cases
 * to applyEvent below — see plan §"Estratégia de sincronização offline-first".
 */
@Injectable()
export class SyncService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly money: MoneyAccountsService,
  ) {}

  /**
   * Conta indicada pelo PDV, se ainda existir e estiver ativa; senão a
   * conta do dono. Nunca falha: um id velho no PDV não pode travar a fila
   * de sincronização do caixa.
   */
  private async accountOrOwner(client: PoolClient, storeId: string, accountId: string | null | undefined): Promise<string> {
    if (accountId) {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM money_account WHERE store_id = $1 AND id = $2 AND active AND kind <> 'drawer'`,
        [storeId, accountId],
      );
      if (rows[0]) return rows[0].id;
    }
    return this.money.ownerAccountId(client, storeId);
  }

  async push(request: SyncPushRequest): Promise<SyncPushResult[]> {
    const results: SyncPushResult[] = [];

    for (const event of request.events) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');

        const { rows: existing } = await client.query(
          `SELECT 1 FROM sync_processed_event WHERE terminal_id = $1 AND idempotency_key = $2`,
          [request.terminalId, event.idempotencyKey],
        );

        if (existing.length > 0) {
          await client.query('ROLLBACK');
          results.push({ idempotencyKey: event.idempotencyKey, status: 'duplicate' });
          continue;
        }

        await this.applyEvent(client, request.terminalId, event);

        await client.query(
          `INSERT INTO sync_processed_event (terminal_id, idempotency_key) VALUES ($1, $2)`,
          [request.terminalId, event.idempotencyKey],
        );

        await client.query(
          `UPDATE terminal SET last_sync_at = now() WHERE id = $1`,
          [request.terminalId],
        );

        await client.query('COMMIT');
        results.push({ idempotencyKey: event.idempotencyKey, status: 'applied' });
      } catch (err) {
        await client.query('ROLLBACK');
        results.push({
          idempotencyKey: event.idempotencyKey,
          status: 'error',
          error: `${event.aggregateType}: ${err instanceof Error ? err.message : 'unknown error'}`,
        });
      } finally {
        client.release();
      }
    }

    const failed = results.filter((r) => r.status === 'error');
    if (failed.length > 0) console.warn(`[sync] terminal ${request.terminalId}: ${failed.length} evento(s) recusado(s) — ${failed[0].error}`);
    await this.recordPush(request.terminalId, failed.length, failed[0]?.error ?? null);
    return results;
  }

  /** Guarda na tela Terminais quando o caixa enviou e por que algo foi recusado. */
  async recordPush(terminalId: string, failed: number, error: string | null) {
    await this.pool
      .query(`UPDATE terminal SET last_push_at = now(), last_push_failed = $2, last_push_error = $3 WHERE id = $1`, [
        terminalId,
        failed,
        error?.slice(0, 500) ?? null,
      ])
      .catch(() => {});
  }

  private async applyEvent(
    client: PoolClient,
    terminalId: string,
    event: SyncPushRequest['events'][number],
  ): Promise<void> {
    switch (event.aggregateType) {
      case 'sale': {
        const p = SaleEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO sale (id, store_id, terminal_id, employee_id, customer_id, status, type, tab_label, opened_at, closed_at)
           SELECT $1, t.store_id, $2, $3, $4, $5, $6, $7, $8, $9 FROM terminal t WHERE t.id = $2
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, closed_at = EXCLUDED.closed_at,
             customer_id = COALESCE(EXCLUDED.customer_id, sale.customer_id)`,
          [event.aggregateId, terminalId, p.employeeId, p.customerId, p.status, p.type, p.tabLabel, p.openedAt, p.closedAt],
        );
        return;
      }
      case 'sale_item': {
        const p = SaleItemEventPayloadSchema.parse(event.payload);
        // Copão/combo/dose: o custo é o da receita com o que foi escolhido, não o do cadastro do combo.
        const recipe = await comboSaleCost(client, p.productId, p.choices);
        const cost = !recipe ? p.costAtSaleTime : recipe.missing ? Math.max(recipe.cost, p.costAtSaleTime) : recipe.cost;
        await client.query(
          `INSERT INTO sale_item (id, sale_id, product_id, quantity, unit_price, discount, cost_at_sale_time, total, choices, choices_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            p.saleId,
            p.productId,
            p.quantity,
            p.unitPrice,
            p.discount,
            cost,
            p.total,
            p.choices ? JSON.stringify(p.choices) : null,
            p.choicesLabel ?? null,
          ],
        );
        return;
      }
      case 'sale_payment': {
        const p = SalePaymentEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO sale_payment (id, sale_id, method, amount, acquirer_id, card_brand, installments, gross_amount, fee_percent_snapshot, net_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            p.saleId,
            p.method,
            p.amount,
            p.acquirerId,
            p.cardBrand ?? null,
            p.installments,
            p.grossAmount,
            p.feePercentSnapshot,
            p.netAmount,
          ],
        );
        return;
      }
      case 'stock_movement': {
        const p = StockMovementEventPayloadSchema.parse(event.payload);
        await client.query(
          `INSERT INTO stock_movement (id, store_id, product_id, terminal_id, type, quantity, reference_type, reference_id, reason, created_at_client,
                                      note, created_by, unit_cost)
           SELECT $1, t.store_id, $2, $3, $4, $5, $6, $7, $8, $9,
                  $10, (SELECT u.id FROM app_user u WHERE u.id = $11::uuid AND u.store_id = t.store_id),
                  -- avaria: guarda o custo do dia para valer em R$ no painel e no DRE
                  CASE WHEN $4 = 'LOSS' THEN (SELECT pr.cost_last FROM product pr WHERE pr.id = $2) END
           FROM terminal t WHERE t.id = $3
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            p.productId,
            p.terminalId ?? terminalId,
            p.type,
            p.quantity,
            p.referenceType,
            p.referenceId,
            p.reason,
            p.createdAtClient,
            p.note ?? null,
            p.createdBy ?? null,
          ],
        );
        // Venda que chegou atrasada (caixa sem enviar) mas aconteceu antes de uma
        // contagem ou ajuste manual desse produto: a prateleira contada já não
        // tinha essas unidades. Fica no histórico, com um acerto que anula o
        // desconto, em vez de baixar o estoque duas vezes.
        if (p.quantity < 0 && (p.type === 'SALE_OUT' || p.type === 'COMBO_COMPONENT_OUT')) {
          const { rows: cut } = await client.query<{ at: Date | null }>(
            `SELECT GREATEST(
               (SELECT max(COALESCE(ici.counted_at, ic.finished_at)) FROM inventory_count_item ici
                  JOIN inventory_count ic ON ic.id = ici.inventory_count_id
                 WHERE ici.product_id = $1 AND ic.status = 'finished'),
               (SELECT max(created_at_client) FROM stock_movement
                 WHERE product_id = $1 AND reference_type = 'manual_adjustment')
             ) AS at`,
            [p.productId],
          );
          const cutoff = cut[0]?.at;
          if (cutoff && new Date(p.createdAtClient) < cutoff) {
            await client.query(
              `INSERT INTO stock_movement (id, store_id, product_id, terminal_id, type, quantity, reference_type, reference_id, reason, created_at_client)
               SELECT $1, t.store_id, $2, $3, 'INVENTORY_ADJUST', $4, 'late_sync', $5, $6, $7 FROM terminal t WHERE t.id = $3`,
              [
                randomUUID(),
                p.productId,
                p.terminalId ?? terminalId,
                -p.quantity,
                event.aggregateId,
                'Venda anterior à contagem/ajuste que chegou depois: estoque contado já não tinha essas unidades',
                p.createdAtClient,
              ],
            );
            return;
          }
        }
        // stock_qty_cached is a read-optimization projection, never the source of truth (see docs/ARCHITECTURE.md).
        await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [
          p.productId,
          p.quantity,
        ]);
        return;
      }
      case 'cash_closing': {
        const p = CashClosingEventPayloadSchema.parse(event.payload);
        const { rows: terminalRows } = await client.query<{ store_id: string }>(
          `SELECT store_id FROM terminal WHERE id = $1`,
          [terminalId],
        );
        const storeId = terminalRows[0]?.store_id;
        if (!storeId) throw new Error(`Terminal ${terminalId} não encontrado`);

        await client.query(
          `INSERT INTO cash_closing (id, store_id, terminal_id, employee_id, period_start, period_end, created_at, opening_id, opening_amount, note)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            storeId,
            terminalId,
            p.employeeId,
            p.periodStart,
            p.periodEnd,
            p.createdAt,
            p.openingId ?? null,
            p.openingAmount ?? null,
            p.note ?? null,
          ],
        );

        for (const line of p.lines) {
          await client.query(
            `INSERT INTO cash_closing_line (id, cash_closing_id, method, card_brand, expected_amount, counted_amount, difference)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO NOTHING`,
            [line.id, event.aggregateId, line.method, line.cardBrand, line.expectedAmount, line.countedAmount, line.difference],
          );
        }

        // Livro-razão: vendas em dinheiro do turno + sobra/falta contada no
        // dinheiro entram na gaveta — depois disso, saldo da gaveta = contado.
        const drawerId = await this.money.ensureDrawer(client, storeId, terminalId);
        const ref = { storeId, accountId: drawerId, occurredAt: p.createdAt, referenceType: 'cash_closing', referenceId: event.aggregateId };
        await this.money.record(client, { ...ref, kind: 'cash_sales', amount: p.cashSales ?? 0, description: 'Vendas em dinheiro do turno' });
        const cashLine = p.lines.find((l) => l.method === 'cash' && !l.cardBrand);
        await this.money.record(client, {
          ...ref,
          kind: 'closing_difference',
          amount: cashLine?.difference ?? 0,
          description: (cashLine?.difference ?? 0) < 0 ? 'Falta no fechamento' : 'Sobra no fechamento',
        });
        return;
      }
      case 'cash_opening': {
        const p = CashOpeningEventPayloadSchema.parse(event.payload);
        const { rows: terminalRows } = await client.query<{ store_id: string }>(
          `SELECT store_id FROM terminal WHERE id = $1`,
          [terminalId],
        );
        const storeId = terminalRows[0]?.store_id;
        if (!storeId) throw new Error(`Terminal ${terminalId} não encontrado`);

        await client.query(
          `INSERT INTO cash_opening (id, store_id, terminal_id, employee_id, amount, suggested_amount, opened_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [event.aggregateId, storeId, terminalId, p.employeeId, p.amount, p.suggestedAmount, p.openedAt],
        );

        // Troca de turno: a diferença entre o contado no fechamento anterior e
        // a abertura saiu (ou entrou) da gaveta — vira transferência registrada.
        const handover = handoverTransfer(p.suggestedAmount, p.amount);
        if (handover.direction) {
          const drawerId = await this.money.ensureDrawer(client, storeId, terminalId);
          const otherId = await this.accountOrOwner(client, storeId, p.handoverAccountId);
          await this.money.transfer(
            storeId,
            p.employeeId,
            {
              fromAccountId: handover.direction === 'out' ? drawerId : otherId,
              toAccountId: handover.direction === 'out' ? otherId : drawerId,
              amount: handover.amount,
              occurredAt: p.openedAt,
              description: handover.direction === 'out' ? 'Retirado da gaveta na troca de turno' : 'Colocado na gaveta na troca de turno',
              referenceType: 'cash_opening',
              referenceId: event.aggregateId,
            },
            client,
          );
        }
        return;
      }
      case 'customer_ledger': {
        const p = CustomerLedgerEventPayloadSchema.parse(event.payload);
        const delta = p.type === 'charge' ? p.amount : -p.amount;

        await client.query(
          `INSERT INTO customer_ledger (id, customer_id, type, amount, reference_sale_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
          [event.aggregateId, p.customerId, p.type, p.amount, p.referenceSaleId, p.createdAt],
        );
        // balance_cached é projeção — mesmo padrão do stock_qty_cached (ver caso 'stock_movement' acima).
        await client.query(`UPDATE customer SET balance_cached = balance_cached + $2 WHERE id = $1`, [
          p.customerId,
          delta,
        ]);
        return;
      }
      case 'cash_movement': {
        const p = CashMovementEventPayloadSchema.parse(event.payload);
        const { rows: terminalRows } = await client.query<{ store_id: string }>(
          `SELECT store_id FROM terminal WHERE id = $1`,
          [terminalId],
        );
        const storeId = terminalRows[0]?.store_id;
        if (!storeId) throw new Error(`Terminal ${terminalId} não encontrado`);

        // Retirada com descrição já é uma despesa: nasce paga (saiu do
        // caixa agora) e entra no financeiro sozinha, sem o lojista
        // precisar lançar de novo — mesma ideia do "cadastrar despesa a
        // partir de uma linha do extrato" na conciliação bancária.
        const drawerId = await this.money.ensureDrawer(client, storeId, terminalId);
        const purpose = p.purpose ?? (p.type === 'withdrawal' && p.description && !p.counterpartAccountId ? 'expense' : 'transfer');
        let accountId: string | null = null;
        if (p.type === 'withdrawal' && purpose === 'expense' && p.description) {
          // origin_reference segue o mesmo padrão usado em conciliação/recorrência
          // ("bank_line:<id>", "recurring:<id>") — a descrição livre do caixa fica
          // no campo description, não na dre_category (que é só a classificação fixa).
          const { rows: accountRows } = await client.query<{ id: string }>(
            `INSERT INTO account_payable_receivable (store_id, type, counterparty_type, due_date, amount, paid_amount, status, origin_reference, dre_category, description)
             VALUES ($1, 'payable', 'other', $2::date, $3, $3, 'paid', $4, 'variable_expense', $5)
             RETURNING id`,
            [storeId, p.createdAt, p.amount, `cash_movement:${event.aggregateId}`, p.description],
          );
          accountId = accountRows[0].id;
          const { rows: ftRows } = await client.query<{ id: string }>(
            `INSERT INTO financial_transaction (account_id, amount, paid_at, method, money_account_id)
             VALUES ($1, $2, $3, 'cash', $4) RETURNING id`,
            [accountId, p.amount, p.createdAt, drawerId],
          );
          await this.money.record(client, {
            storeId,
            accountId: drawerId,
            amount: -p.amount,
            kind: 'payment',
            occurredAt: p.createdAt,
            referenceType: 'financial_transaction',
            referenceId: ftRows[0].id,
            description: p.description,
            createdBy: p.employeeId,
          });
        } else {
          // Aporte (veio de outra conta) ou retirada entregue a outra conta: transferência.
          const otherId = await this.accountOrOwner(client, storeId, p.counterpartAccountId);
          await this.money.transfer(
            storeId,
            p.employeeId,
            {
              fromAccountId: p.type === 'deposit' ? otherId : drawerId,
              toAccountId: p.type === 'deposit' ? drawerId : otherId,
              amount: p.amount,
              occurredAt: p.createdAt,
              description: p.description ?? (p.type === 'deposit' ? 'Aporte no caixa' : 'Retirada do caixa'),
              referenceType: 'cash_movement',
              referenceId: event.aggregateId,
            },
            client,
          );
        }

        await client.query(
          `INSERT INTO cash_movement (id, store_id, terminal_id, employee_id, type, amount, description, account_payable_receivable_id, created_at, purpose)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            event.aggregateId,
            storeId,
            terminalId,
            p.employeeId,
            p.type,
            p.amount,
            p.description,
            accountId,
            p.createdAt,
            p.type === 'withdrawal' ? (accountId ? 'expense' : 'transfer') : null,
          ],
        );
        return;
      }
      default:
        throw new Error(`Aggregate type "${event.aggregateType}" ainda não suportado (fora da Fase 1)`);
    }
  }

  async pull(request: SyncPullRequest): Promise<SyncPullResponse> {
    await this.pool.query(`UPDATE terminal SET last_pull_at = now() WHERE id = $1`, [request.terminalId]).catch(() => {});
    const { rows: terminalRows } = await this.pool.query<{ store_id: string }>(
      `SELECT store_id FROM terminal WHERE id = $1`,
      [request.terminalId],
    );
    const storeId = terminalRows[0]?.store_id;
    if (!storeId) {
      return {
        serverTime: new Date().toISOString(),
        products: [],
        barcodes: [],
        users: [],
        comboItems: [],
        comboGroups: [],
        customers: [],
        promotions: [],
        acquirers: [],
        acquirerFeeRules: [],
        moneyAccounts: [],
        stock: [],
      };
    }

    const since = request.since;

    // Numeric columns are cast to float8 — node-postgres returns NUMERIC as
    // string by default (to avoid float precision loss on write), but the
    // PDV's JSON parsing on the Rust side expects real numbers.
    const { rows: products } = await this.pool.query(
      `SELECT id, sku, name, category_id AS "categoryId", unit,
              cost_last::float8 AS "costLast", cost_avg::float8 AS "costAvg", price_sale::float8 AS "priceSale",
              stock_min::float8 AS "stockMin", is_combo AS "isCombo", active, version,
              pack_child_product_id AS "packChildProductId", pack_child_qty::float8 AS "packChildQty", pdv_hidden AS "pdvHidden",
              updated_at AS "updatedAt", deleted_at AS "deletedAt"
       FROM product
       WHERE store_id = $1 AND ($2::timestamptz IS NULL OR updated_at > $2)`,
      [storeId, since],
    );

    const { rows: barcodes } = await this.pool.query(
      `SELECT b.id, b.product_id AS "productId", b.barcode, b.is_primary AS "isPrimary"
       FROM product_barcode b
       JOIN product p ON p.id = b.product_id
       WHERE p.store_id = $1`,
      [storeId],
    );

    const { rows: comboItems } = await this.pool.query(
      `SELECT ci.id, ci.combo_product_id AS "comboProductId", ci.component_product_id AS "componentProductId",
              ci.quantity::float8 AS "quantity"
       FROM combo_item ci
       JOIN product p ON p.id = ci.combo_product_id
       WHERE p.store_id = $1`,
      [storeId],
    );

    // Grupos de escolha do copão/combo (sabor do gelo...): snapshot completo, igual comboItems.
    const { rows: comboGroupRows } = await this.pool.query(
      `SELECT g.id, g.combo_product_id AS "comboProductId", g.name, g.picks, g.sort,
              o.product_id AS "productId", o.quantity::float8 AS "quantity", o.sort AS "optionSort",
              o.price_delta::float8 AS "priceDelta"
       FROM combo_choice_group g
       JOIN product p ON p.id = g.combo_product_id
       JOIN combo_choice_option o ON o.group_id = g.id
       WHERE p.store_id = $1
       ORDER BY g.sort, o.sort`,
      [storeId],
    );
    const comboGroups: {
      id: string;
      comboProductId: string;
      name: string;
      picks: number;
      sort: number;
      options: { productId: string; quantity: number; priceDelta: number }[];
    }[] = [];
    for (const r of comboGroupRows) {
      let g = comboGroups.find((x) => x.id === r.id);
      if (!g) comboGroups.push((g = { id: r.id, comboProductId: r.comboProductId, name: r.name, picks: r.picks, sort: r.sort, options: [] }));
      g.options.push({ productId: r.productId, quantity: r.quantity, priceDelta: r.priceDelta ?? 0 });
    }

    const { rows: customers } = await this.pool.query(
      `SELECT id, name, document, phone, credit_limit::float8 AS "creditLimit",
              balance_cached::float8 AS "balanceCached", employee_user_id AS "employeeUserId"
       FROM customer WHERE store_id = $1`,
      [storeId],
    );

    // login/passwordHash viajam pro PDV pra que o login usuário+senha
    // funcione 100% offline (mesma lógica de "nunca depender da rede pra
    // operações do dia a dia" que já vale pro catálogo e pro PIN).
    const { rows: users } = await this.pool.query(
      `SELECT u.id, u.name, u.login, u.password_hash AS "passwordHash", u.pin_hash AS "pinHash", r.name AS "roleName", u.active,
              u.must_change_password AS "mustChangePassword"
       FROM app_user u
       JOIN role r ON r.id = u.role_id
       WHERE u.store_id = $1`,
      [storeId],
    );

    // Snapshot completo das promoções ativas — mesma lógica do comboItems:
    // o PDV zera e reinsere, então uma promoção desativada desaparece no
    // próximo pull sem precisar de soft-delete explícito aqui.
    const { rows: promotions } = await this.pool.query(
      `SELECT id, product_id AS "productId", discount_type AS "discountType",
              discount_value::float8 AS "discountValue", starts_at AS "startsAt", ends_at AS "endsAt"
       FROM promotion
       WHERE store_id = $1 AND active = true`,
      [storeId],
    );

    // Adquirentes e taxas — snapshot completo, igual promotions/comboItems.
    // O PDV calcula bruto/líquido/taxa sozinho na hora da venda, sem
    // depender de ida e volta ao servidor.
    const { rows: acquirers } = await this.pool.query(`SELECT id, name FROM acquirer WHERE store_id = $1`, [storeId]);
    const { rows: acquirerFeeRules } = await this.pool.query(
      `SELECT fr.id, fr.acquirer_id AS "acquirerId", fr.payment_method AS "paymentMethod", fr.card_brand AS "cardBrand",
              fr.fee_percent::float8 AS "feePercent", fr.valid_from AS "validFrom"
       FROM acquirer_fee_rule fr
       JOIN acquirer a ON a.id = fr.acquirer_id
       WHERE a.store_id = $1`,
      [storeId],
    );

    // Contas financeiras ativas (sem gavetas): o PDV oferece como destino/origem
    // na troca de turno, aporte e retirada. Snapshot completo, como acquirers.
    const { rows: moneyAccounts } = await this.pool.query(
      `SELECT id, name, kind FROM money_account
       WHERE store_id = $1 AND active AND kind NOT IN ('drawer', 'credit_card')
       ORDER BY array_position(ARRAY['owner','safe','bank','other'], kind), name`,
      [storeId],
    );

    // Estoque de todos os produtos, sempre completo: vendas, compras e contagens
    // mudam o estoque sem mexer no updated_at, então não dá para mandar só o que mudou.
    const { rows: stock } = await this.pool.query<{ productId: string; stockQty: number }>(
      `SELECT id AS "productId", stock_qty_cached::float8 AS "stockQty" FROM product WHERE store_id = $1`,
      [storeId],
    );

    return {
      serverTime: new Date().toISOString(),
      products,
      barcodes,
      users,
      comboItems,
      comboGroups,
      customers,
      promotions,
      acquirers,
      acquirerFeeRules,
      moneyAccounts,
      stock,
    };
  }
}
