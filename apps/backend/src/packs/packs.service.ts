import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { propagateCosts } from '../products/product-cost.js';
import { suggestDoses, suggestLoose, type CatalogItem } from './pack-suggestions.js';

export interface ApplyPacksInput {
  /** Fechado → solto: 1 productId vira qty de childProductId ao abrir. qty null/0 desfaz. */
  packs?: { productId: string; childProductId: string | null; qty: number | null }[];
  /** Dose → garrafa: a dose desconta ml da garrafa aberta. */
  doses?: { doseId: string; bottleId: string; ml: number; volumeMl: number }[];
  /** Garrafa que abre em ml (para copão/combo), mesmo sem produto de dose. */
  bottles?: { bottleId: string; volumeMl: number }[];
}

const OPEN_SUFFIX = ' — ABERTA (ml)';

@Injectable()
export class PacksService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  /** Tela "Abrir e doses": o que já está configurado e as sugestões pelos nomes. */
  async setup(storeId: string) {
    const { rows } = await this.pool.query<
      CatalogItem & { packChildProductId: string | null; packChildQty: number | null; unit: string; stock: number }
    >(
      `SELECT p.id, p.name, c.name AS "categoryName", p.is_combo AS "isCombo", p.pdv_hidden AS "pdvHidden", p.unit,
              p.stock_qty_cached::float8 AS stock,
              p.pack_child_product_id AS "packChildProductId", p.pack_child_qty::float8 AS "packChildQty"
       FROM product p LEFT JOIN product_category c ON c.id = p.category_id
       WHERE p.store_id = $1 AND p.active AND p.deleted_at IS NULL
       ORDER BY p.name`,
      [storeId],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));

    const { rows: comboRows } = await this.pool.query<{ doseId: string; childId: string; ml: number }>(
      `SELECT ci.combo_product_id AS "doseId", ci.component_product_id AS "childId", ci.quantity::float8 AS ml
       FROM combo_item ci JOIN product p ON p.id = ci.component_product_id
       WHERE p.store_id = $1 AND p.pdv_hidden AND p.unit = 'ml'`,
      [storeId],
    );
    const bottleOfOpen = new Map(rows.filter((r) => r.packChildProductId).map((r) => [r.packChildProductId!, r]));

    const packs = rows
      .filter((r) => r.packChildProductId && !byId.get(r.packChildProductId)?.pdvHidden)
      .map((r) => ({
        productId: r.id,
        name: r.name,
        childProductId: r.packChildProductId!,
        childName: byId.get(r.packChildProductId!)?.name ?? '?',
        qty: r.packChildQty ?? 0,
      }));
    const doses = comboRows.map((c) => {
      const bottle = bottleOfOpen.get(c.childId);
      return {
        doseId: c.doseId,
        doseName: byId.get(c.doseId)?.name ?? '?',
        ml: c.ml,
        bottleId: bottle?.id ?? null,
        bottleName: bottle?.name ?? byId.get(c.childId)?.name ?? '?',
        volumeMl: bottle?.packChildQty ?? null,
      };
    });

    const configuredClosed = new Set(rows.filter((r) => r.packChildProductId).map((r) => r.id));
    const configuredDoses = new Set(doses.map((d) => d.doseId));
    const catalog = rows.filter((r) => !r.pdvHidden);
    const looseSuggestions = suggestLoose(catalog)
      .map((s) => ({ ...s, candidates: s.candidates.filter((c) => !configuredClosed.has(c.productId)) }))
      .filter((s) => s.candidates.length > 0);
    const doseSuggestions = suggestDoses(catalog).filter((d) => !configuredDoses.has(d.doseId));

    // O que já vira solto/ml ao abrir: para informar o que já está aberto hoje.
    const openedIds = [...new Set(rows.filter((r) => r.packChildProductId).map((r) => r.packChildProductId!))];
    const opened = openedIds
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map((r) => ({
        productId: r.id,
        name: r.name,
        isBottle: r.pdvHidden && r.unit === 'ml',
        stock: r.stock,
        fullQty: bottleOfOpen.get(r.id)?.packChildQty ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      packs,
      doses,
      opened,
      suggestions: { loose: looseSuggestions, doses: doseSuggestions },
      products: catalog.map((r) => ({ id: r.id, name: r.name })),
    };
  }

  async apply(storeId: string, userId: string | undefined, input: ApplyPacksInput) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const p of input.packs ?? []) {
        const clear = !p.childProductId || !p.qty || p.qty <= 0;
        if (!clear && p.childProductId === p.productId) throw new BadRequestException('Um produto não pode virar ele mesmo.');
        const { rowCount } = await client.query(
          `UPDATE product SET pack_child_product_id = $3, pack_child_qty = $4, version = version + 1, updated_at = now()
           WHERE store_id = $1 AND id = $2`,
          [storeId, p.productId, clear ? null : p.childProductId, clear ? null : p.qty],
        );
        if (!rowCount) throw new NotFoundException('Produto não encontrado');
      }
      for (const b of input.bottles ?? []) {
        if (!(b.volumeMl > 0)) throw new BadRequestException('Informe quantos ml tem a garrafa.');
        await this.ensureOpenProduct(client, storeId, b.bottleId, b.volumeMl);
      }
      for (const d of input.doses ?? []) {
        if (!(d.ml > 0) || !(d.volumeMl > 0)) throw new BadRequestException('Dose e garrafa precisam ter ml maior que zero.');
        const openId = await this.ensureOpenProduct(client, storeId, d.bottleId, d.volumeMl);
        await client.query(`DELETE FROM combo_item WHERE combo_product_id = $1`, [d.doseId]);
        await client.query(`INSERT INTO combo_item (combo_product_id, component_product_id, quantity) VALUES ($1, $2, $3)`, [
          d.doseId,
          openId,
          d.ml,
        ]);
        // Custo da dose = ml × custo do ml (margem certa no DRE).
        await client.query(
          `UPDATE product dose SET is_combo = true, cost_last = round(o.cost_last * $3, 4), cost_avg = round(o.cost_avg * $3, 4),
                  version = dose.version + 1, updated_at = now()
           FROM product o WHERE dose.store_id = $1 AND dose.id = $2 AND o.id = $4`,
          [storeId, d.doseId, d.ml, openId],
        );
      }
      const linked = [...(input.packs ?? []).map((p) => p.productId), ...(input.bottles ?? []).map((b) => b.bottleId), ...(input.doses ?? []).map((d) => d.bottleId)];
      await propagateCosts(client, storeId, linked, userId);
      await client.query('COMMIT');
      await this.audit.log({ storeId, userId, entityType: 'product', entityId: storeId, action: 'update', after: { packSetup: input } });
      return this.setup(storeId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Garrafa → produto "ABERTA (ml)" escondido do PDV, criado na primeira vez. */
  private async ensureOpenProduct(client: PoolClient, storeId: string, bottleId: string, volumeMl: number) {
    const { rows } = await client.query<{
      id: string;
      name: string;
      category_id: string | null;
      cost_last: string;
      cost_avg: string;
      pack_child_product_id: string | null;
    }>(`SELECT id, name, category_id, cost_last, cost_avg, pack_child_product_id FROM product WHERE store_id = $1 AND id = $2 FOR UPDATE`, [
      storeId,
      bottleId,
    ]);
    const bottle = rows[0];
    if (!bottle) throw new NotFoundException('Garrafa não encontrada');

    let openId = bottle.pack_child_product_id;
    if (openId) {
      const { rows: child } = await client.query<{ pdv_hidden: boolean }>(`SELECT pdv_hidden FROM product WHERE id = $1`, [openId]);
      if (!child[0]?.pdv_hidden) openId = null; // estava ligada a um solto comum: troca pela aberta
    }
    const costPerMl = (c: string) => Math.round((Number(c) / volumeMl) * 1e4) / 1e4;
    if (!openId) {
      const { rows: created } = await client.query<{ id: string }>(
        `INSERT INTO product (store_id, name, category_id, unit, cost_last, cost_avg, price_sale, stock_min, no_barcode, pdv_hidden,
                              cost_changed_at, price_changed_at)
         VALUES ($1, $2, $3, 'ml', $4, $5, 0, 0, true, true, now(), now()) RETURNING id`,
        [storeId, `${bottle.name}${OPEN_SUFFIX}`, bottle.category_id, costPerMl(bottle.cost_last), costPerMl(bottle.cost_avg)],
      );
      openId = created[0].id;
    } else {
      await client.query(`UPDATE product SET cost_last = $2, cost_avg = $3, updated_at = now() WHERE id = $1`, [
        openId,
        costPerMl(bottle.cost_last),
        costPerMl(bottle.cost_avg),
      ]);
    }
    await client.query(
      `UPDATE product SET pack_child_product_id = $2, pack_child_qty = $3, version = version + 1, updated_at = now() WHERE id = $1`,
      [bottleId, openId, volumeMl],
    );
    return openId;
  }

  /**
   * Abre 1 fechado pelo painel (o PDV faz o mesmo offline). Garrafa: o que o
   * sistema ainda achava que tinha na aberta anterior vira OPEN_DIFF e a
   * aberta recomeça cheia — assim cada garrafa mostra se rendeu o que devia.
   */
  async open(storeId: string, userId: string | undefined, productId: string, userName?: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ name: string; child: string | null; qty: string | null }>(
        `SELECT name, pack_child_product_id AS child, pack_child_qty AS qty FROM product WHERE store_id = $1 AND id = $2 FOR UPDATE`,
        [storeId, productId],
      );
      const p = rows[0];
      if (!p) throw new NotFoundException('Produto não encontrado');
      if (!p.child || !p.qty) throw new BadRequestException(`"${p.name}" não tem configurado o que vira ao abrir.`);
      const { rows: childRows } = await client.query<{ name: string; pdv_hidden: boolean; stock: string }>(
        `SELECT name, pdv_hidden, stock_qty_cached AS stock FROM product WHERE id = $1 FOR UPDATE`,
        [p.child],
      );
      const child = childRows[0];
      const reason = userName ? `Aberto por ${userName}` : 'Aberto pelo painel';
      const move = async (pid: string, type: string, qty: number) => {
        if (qty === 0) return;
        await client.query(
          `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reference_id, reason, created_at_client)
           VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, now())`,
          [randomUUID(), storeId, pid, type, qty, productId, reason],
        );
        await client.query(`UPDATE product SET stock_qty_cached = stock_qty_cached + $2 WHERE id = $1`, [pid, qty]);
      };
      await move(productId, 'OPEN_OUT', -1);
      const leftover = Number(child.stock);
      // Abriu um novo = o anterior acabou: zera o que o sistema achava que sobrava.
      await move(p.child, 'OPEN_DIFF', -leftover);
      await move(p.child, 'OPEN_IN', Number(p.qty));
      await client.query('COMMIT');
      await this.audit.log({ storeId, userId, entityType: 'product', entityId: productId, action: 'update', after: { opened: true, reason } });
      return { productName: p.name, childName: child.name, added: Number(p.qty), leftoverBefore: leftover };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Rendimento das garrafas no período: cada abertura de garrafa nova mostra
   * quantos ml o sistema ainda achava que tinham sobrado na anterior.
   * Sobra positiva = saiu mais bebida do que as doses vendidas (dose grande ou
   * dose não lançada); negativa = vendeu mais doses do que cabem (dose pequena
   * ou garrafa aberta sem registrar).
   */
  async bottleReport(storeId: string, from?: string, to?: string) {
    const { rows } = await this.pool.query<{
      openProductId: string;
      name: string;
      volumeMl: number | null;
      openings: number;
      diffMl: number;
      soldMl: number;
      currentMl: number;
    }>(
      `SELECT o.id AS "openProductId", replace(o.name, $4, '') AS name,
              (SELECT b.pack_child_qty::float8 FROM product b WHERE b.pack_child_product_id = o.id LIMIT 1) AS "volumeMl",
              count(*) FILTER (WHERE m.type = 'OPEN_IN')::int AS openings,
              COALESCE(-sum(m.quantity) FILTER (WHERE m.type = 'OPEN_DIFF'), 0)::float8 AS "diffMl",
              COALESCE(-sum(m.quantity) FILTER (WHERE m.type = 'COMBO_COMPONENT_OUT'), 0)::float8 AS "soldMl",
              o.stock_qty_cached::float8 AS "currentMl"
       FROM product o
       LEFT JOIN stock_movement m ON m.product_id = o.id
            AND m.created_at_client >= COALESCE($2::date, '-infinity') AND m.created_at_client < COALESCE($3::date + 1, 'infinity')
       WHERE o.store_id = $1 AND o.pdv_hidden AND o.unit = 'ml'
       GROUP BY o.id
       ORDER BY abs(COALESCE(-sum(m.quantity) FILTER (WHERE m.type = 'OPEN_DIFF'), 0)) DESC, o.name`,
      [storeId, from ?? null, to ?? null, OPEN_SUFFIX],
    );
    return rows;
  }

  /**
   * Rendimento dos maços/pacotes (soltos por unidade, não garrafa): ao abrir
   * um novo, o que o sistema ainda achava que tinha solto vira "diferença".
   * Sobra = soltos que saíram sem venda lançada neste item (vendido como outro
   * produto, dado, perdido); falta = vendeu mais soltos do que tinha (maço
   * aberto na prateleira sem apertar "Abrir"). Também mostra quanto foi
   * vendido desde a última abertura: solto parado na quantidade da abertura
   * quase sempre é venda de solto lançada em outro produto.
   */
  async packReport(storeId: string, days = 30) {
    const { rows } = await this.pool.query<{
      looseId: string;
      looseName: string;
      packName: string;
      packStock: number;
      unitsPerPack: number;
      looseStock: number;
      openings: number;
      diff: number;
      sold: number;
      lastOpenedAt: string | null;
      soldSinceLastOpen: number;
      lastSaleAt: string | null;
    }>(
      `WITH packs AS (
         SELECT b.pack_child_product_id AS loose_id, string_agg(b.name, ' / ' ORDER BY b.name) AS names,
                sum(b.stock_qty_cached)::float8 AS stock, max(b.pack_child_qty)::float8 AS per_pack
         FROM product b
         WHERE b.store_id = $1 AND b.deleted_at IS NULL AND b.active AND b.pack_child_product_id IS NOT NULL
         GROUP BY b.pack_child_product_id
       )
       SELECT c.id AS "looseId", c.name AS "looseName", pk.names AS "packName", pk.stock AS "packStock",
              pk.per_pack AS "unitsPerPack", c.stock_qty_cached::float8 AS "looseStock",
              count(m.*) FILTER (WHERE m.type = 'OPEN_IN')::int AS openings,
              COALESCE(-sum(m.quantity) FILTER (WHERE m.type = 'OPEN_DIFF'), 0)::float8 AS diff,
              COALESCE(-sum(m.quantity) FILTER (WHERE m.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT')), 0)::float8 AS sold,
              lo.at AS "lastOpenedAt",
              COALESCE((SELECT -sum(s.quantity) FROM stock_movement s
                         WHERE s.product_id = c.id AND s.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT') AND s.created_at_client >= lo.at), 0)::float8
                AS "soldSinceLastOpen",
              (SELECT max(s.created_at_client) FROM stock_movement s WHERE s.product_id = c.id AND s.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT'))
                AS "lastSaleAt"
       FROM packs pk
       JOIN product c ON c.id = pk.loose_id AND NOT (c.pdv_hidden AND c.unit = 'ml')
       LEFT JOIN stock_movement m ON m.product_id = c.id AND m.created_at_client >= now() - ($2::int || ' days')::interval
       LEFT JOIN LATERAL (
         SELECT o.created_at_client AS at FROM stock_movement o
         WHERE o.product_id = c.id AND o.type = 'OPEN_IN' ORDER BY o.created_at_client DESC LIMIT 1
       ) lo ON true
       GROUP BY c.id, pk.names, pk.stock, pk.per_pack, lo.at
       ORDER BY abs(COALESCE(-sum(m.quantity) FILTER (WHERE m.type = 'OPEN_DIFF'), 0)) DESC, c.name`,
      [storeId, days],
    );
    return rows;
  }

  /**
   * Conferências feitas no caixa ("ainda tenho aberto"): o operador viu na
   * prateleira um número diferente do sistema. Junto vai a análise: quanto foi
   * vendido desde a última abertura daquele solto/garrafa, pra ajudar a achar
   * onde está a falha (venda não lançada, dose maior, item lançado errado, perda).
   */
  async checks(storeId: string, days = 30) {
    const { rows } = await this.pool.query<{
      id: string;
      productId: string;
      name: string;
      isBottle: boolean;
      delta: number;
      reason: string | null;
      at: string;
      openedAt: string | null;
      soldSince: number;
      openedQty: number | null;
    }>(
      `SELECT m.id, m.product_id AS "productId", replace(p.name, $3, '') AS name,
              (p.pdv_hidden AND p.unit = 'ml') AS "isBottle",
              m.quantity::float8 AS delta, m.reason, m.created_at_client AS at,
              op.at AS "openedAt", op.qty AS "openedQty",
              COALESCE((SELECT -sum(s.quantity) FROM stock_movement s
                         WHERE s.product_id = m.product_id AND s.type IN ('SALE_OUT', 'COMBO_COMPONENT_OUT')
                           AND s.created_at_client >= COALESCE(op.at, m.created_at_client - interval '1 day')
                           AND s.created_at_client < m.created_at_client), 0)::float8 AS "soldSince"
       FROM stock_movement m
       JOIN product p ON p.id = m.product_id
       LEFT JOIN LATERAL (
         SELECT o.created_at_client AS at, o.quantity::float8 AS qty FROM stock_movement o
         WHERE o.product_id = m.product_id AND o.type = 'OPEN_IN' AND o.created_at_client < m.created_at_client
         ORDER BY o.created_at_client DESC LIMIT 1
       ) op ON true
       WHERE p.store_id = $1 AND m.reference_type = 'pdv_check'
         AND m.created_at_client >= now() - ($2::int || ' days')::interval
       ORDER BY m.created_at_client DESC`,
      [storeId, days, OPEN_SUFFIX],
    );
    return rows;
  }
}
