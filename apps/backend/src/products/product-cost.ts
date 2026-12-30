import type { PoolClient } from 'pg';

type Db = Pick<PoolClient, 'query'>;

export type CostEvent =
  /** Custo digitado no cadastro: substitui o médio. */
  | { kind: 'set'; cost: number }
  /** Entrada de compra. `otherStock` = estoque naquele momento sem contar as compras. */
  | { kind: 'buy'; purchaseId: string; qty: number; cost: number; otherStock: number };

/**
 * Refaz o custo médio e o último custo passando por todas as entradas em ordem.
 * É o que permite corrigir ou excluir uma compra antiga e chegar no custo que
 * o produto teria se ela tivesse sido lançada certa desde o começo.
 */
export function replayCost(baseline: number, events: CostEvent[]) {
  let last = baseline;
  let avg = baseline;
  let bought = 0;
  /** Último custo que valia antes de cada compra. */
  const lastBefore = new Map<string, number>();
  for (const e of events) {
    if (e.kind === 'set') {
      last = e.cost;
      avg = e.cost;
      continue;
    }
    if (!lastBefore.has(e.purchaseId)) lastBefore.set(e.purchaseId, last);
    const stock = e.otherStock + bought;
    avg = stock > 0 ? (stock * avg + e.qty * e.cost) / (stock + e.qty) : e.cost;
    last = e.cost;
    bought += e.qty;
  }
  return { last, avg: Math.round(avg * 1e4) / 1e4, lastBefore };
}

/** Custo antes da primeira mudança registrada no histórico (ou o atual, se nunca mudou). */
export async function costBaseline(db: Db, productId: string): Promise<number> {
  const { rows } = await db.query<{ base: string | null }>(
    `SELECT COALESCE((SELECT COALESCE(h.old_value, 0) FROM product_price_history h
                      WHERE h.product_id = p.id AND h.field = 'cost' ORDER BY h.created_at LIMIT 1), p.cost_last) AS base
     FROM product p WHERE p.id = $1`,
    [productId],
  );
  return Number(rows[0]?.base ?? 0);
}

export async function costEvents(db: Db, productId: string): Promise<CostEvent[]> {
  const { rows } = await db.query<{ kind: 'set' | 'buy'; purchase_id: string | null; qty: string | null; cost: string; other_stock: string | null }>(
    `WITH moves AS (
       SELECT quantity, received_at_server AS at FROM stock_movement
       WHERE product_id = $1 AND COALESCE(reference_type, '') NOT IN ('purchase', 'purchase_edit')
     ), opening AS (
       -- estoque que já existia sem movimento registrado (importação do catálogo)
       SELECT p.stock_qty_cached - COALESCE((SELECT SUM(quantity) FROM stock_movement WHERE product_id = $1), 0) AS qty
       FROM product p WHERE p.id = $1
     )
     SELECT * FROM (
       SELECT 'buy' AS kind, pu.id AS purchase_id, pi.quantity AS qty, pi.unit_cost AS cost,
              (SELECT qty FROM opening) + COALESCE((SELECT SUM(m.quantity) FROM moves m WHERE m.at < pu.created_at), 0) AS other_stock,
              pu.created_at AS at
       FROM purchase_item pi JOIN purchase pu ON pu.id = pi.purchase_id
       WHERE pi.product_id = $1 AND pu.status = 'confirmed'
       UNION ALL
       SELECT 'set', NULL, NULL, h.new_value, NULL, h.created_at
       FROM product_price_history h
       WHERE h.product_id = $1 AND h.field = 'cost' AND h.source IN ('manual', 'create')
     ) e ORDER BY e.at`,
    [productId],
  );
  return rows.map((r) =>
    r.kind === 'set'
      ? { kind: 'set', cost: Number(r.cost) }
      : { kind: 'buy', purchaseId: r.purchase_id!, qty: Number(r.qty), cost: Number(r.cost), otherStock: Number(r.other_stock) },
  );
}

/**
 * Item em ml com menos de 10 ml é receita preenchida errado (o "1" que veio de
 * fábrica): não dá para confiar no custo, então conta como item sem custo.
 */
const MIN_RECIPE_ML = 10;
/** Garrafa que "vira" menos de 50 ml também é cadastro errado. */
const MIN_BOTTLE_ML = 50;

/**
 * Custo de copões, combos e doses pela receita: itens fixos + a 1ª opção
 * (padrão) de cada escolha. `missing` = algum item da receita está sem custo.
 */
const COMBO_COST_SQL = `
  SELECT combo_id, ROUND(SUM(avg_cost), 4) AS avg_cost, ROUND(SUM(last_cost), 4) AS last_cost, bool_or(missing) AS missing
  FROM (
    SELECT ci.combo_product_id AS combo_id, ci.quantity * c.cost_avg AS avg_cost, ci.quantity * c.cost_last AS last_cost,
           (c.cost_avg <= 0 OR (c.unit = 'ml' AND ci.quantity < ${MIN_RECIPE_ML})) AS missing
    FROM combo_item ci JOIN product c ON c.id = ci.component_product_id
    UNION ALL
    SELECT g.combo_product_id, g.picks * o.quantity * c.cost_avg, g.picks * o.quantity * c.cost_last,
           (c.cost_avg <= 0 OR (c.unit = 'ml' AND g.picks * o.quantity < ${MIN_RECIPE_ML}))
    FROM combo_choice_group g
    JOIN LATERAL (SELECT product_id, quantity FROM combo_choice_option WHERE group_id = g.id ORDER BY sort LIMIT 1) o ON true
    JOIN product c ON c.id = o.product_id
  ) parts GROUP BY combo_id`;

/** O que abre em outro (caixa → maço → solto, garrafa → ml): custo do fechado ÷ quantidade. Produto comprado direto fica com o custo da compra. */
const CHILD_COST_SQL = `
  SELECT DISTINCT ON (c.id) c.id, p.id AS parent_id,
         ROUND(p.cost_avg / p.pack_child_qty, 4) AS avg_cost, ROUND(p.cost_last / p.pack_child_qty, 4) AS last_cost
  FROM product p JOIN product c ON c.id = p.pack_child_product_id
  WHERE p.store_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND p.pack_child_qty > 0 AND p.cost_avg > 0
    AND NOT (c.unit = 'ml' AND p.pack_child_qty < ${MIN_BOTTLE_ML})
    AND NOT EXISTS (SELECT 1 FROM purchase_item pi WHERE pi.product_id = c.id)
  ORDER BY c.id, p.cost_changed_at DESC NULLS LAST`;

/**
 * Leva o custo novo adiante: do fechado para o solto/ml e daí para doses,
 * copões e combos. Sem `productIds`, vale para a loja toda. Combo com item sem
 * custo na receita não perde um custo já digitado à mão.
 */
export async function propagateCosts(db: Db, storeId: string, productIds?: string[], userId?: string): Promise<number> {
  let changed = 0;
  let wave: string[] | null = productIds ? [...new Set(productIds)] : null;
  const touched = new Set<string>(wave ?? []);
  if (wave && wave.length === 0) return 0;

  for (let level = 0; level < 4; level++) {
    const { rows } = await db.query<{ id: string; old_last: string; new_last: string }>(
      `WITH calc AS (${CHILD_COST_SQL})
       UPDATE product c SET cost_avg = calc.avg_cost, cost_last = calc.last_cost, version = c.version + 1, updated_at = now(),
              cost_changed_at = CASE WHEN c.cost_last <> calc.last_cost THEN now() ELSE c.cost_changed_at END
       FROM calc JOIN product old ON old.id = calc.id
       WHERE c.id = calc.id AND ($2::uuid[] IS NULL OR calc.parent_id = ANY($2))
         AND (c.cost_avg <> calc.avg_cost OR c.cost_last <> calc.last_cost)
       RETURNING c.id, old.cost_last AS old_last, c.cost_last AS new_last`,
      [storeId, wave],
    );
    for (const r of rows) {
      touched.add(r.id);
      await recordDerivedCost(db, storeId, r, userId);
    }
    changed += rows.length;
    if (rows.length === 0) break;
    wave = rows.map((r) => r.id);
  }

  const { rows: combos } = await db.query<{ id: string; old_last: string; new_last: string }>(
    `WITH calc AS (${COMBO_COST_SQL})
     UPDATE product c SET cost_avg = calc.avg_cost, cost_last = calc.last_cost, version = c.version + 1, updated_at = now(),
            cost_changed_at = CASE WHEN c.cost_last <> calc.last_cost THEN now() ELSE c.cost_changed_at END
     FROM calc JOIN product old ON old.id = calc.combo_id
     WHERE c.id = calc.combo_id AND c.store_id = $1 AND c.is_combo AND NOT c.pdv_hidden AND c.deleted_at IS NULL AND calc.avg_cost > 0
       AND (NOT calc.missing OR c.cost_avg <= 0)
       AND (c.cost_avg <> calc.avg_cost OR c.cost_last <> calc.last_cost)
       AND ($2::uuid[] IS NULL OR c.id = ANY($2)
            OR EXISTS (SELECT 1 FROM combo_item ci WHERE ci.combo_product_id = c.id AND ci.component_product_id = ANY($2))
            OR EXISTS (SELECT 1 FROM combo_choice_group g JOIN combo_choice_option o ON o.group_id = g.id
                       WHERE g.combo_product_id = c.id AND o.product_id = ANY($2)))
     RETURNING c.id, old.cost_last AS old_last, c.cost_last AS new_last`,
    [storeId, productIds ? [...touched] : null],
  );
  for (const r of combos) await recordDerivedCost(db, storeId, r, userId);
  return changed + combos.length;
}

async function recordDerivedCost(db: Db, storeId: string, r: { id: string; old_last: string; new_last: string }, userId?: string) {
  if (Number(r.old_last) === Number(r.new_last)) return;
  await db.query(
    `INSERT INTO product_price_history (store_id, product_id, field, old_value, new_value, source, user_id)
     VALUES ($1, $2, 'cost', $3, $4, 'derived', $5)`,
    [storeId, r.id, r.old_last, r.new_last, userId ?? null],
  );
}

/** Quantos soltos/doses/copões estão com custo diferente do que a compra e a receita dizem. */
export async function staleDerivedCosts(db: Db, storeId: string) {
  const { rows } = await db.query<{ id: string; name: string; current: number; expected: number }>(
    `WITH child AS (${CHILD_COST_SQL}), combo AS (${COMBO_COST_SQL})
     SELECT p.id, p.name, p.cost_avg::float8 AS current, x.avg_cost::float8 AS expected
     FROM (SELECT id, avg_cost, false AS missing FROM child
           UNION ALL SELECT combo_id, avg_cost, missing FROM combo JOIN product cp ON cp.id = combo_id AND cp.is_combo AND NOT cp.pdv_hidden) x
     JOIN product p ON p.id = x.id
     WHERE p.store_id = $1 AND p.deleted_at IS NULL AND x.avg_cost > 0 AND (NOT x.missing OR p.cost_avg <= 0) AND p.cost_avg <> x.avg_cost
     ORDER BY p.name`,
    [storeId],
  );
  return rows;
}

/**
 * Custo de UM copão/combo/dose na venda, com o que o cliente escolheu de
 * verdade. Null = não é combo ou a receita não tem custo nenhum.
 */
export async function comboSaleCost(
  db: Db,
  comboId: string,
  choices: { productId: string; qty: number }[] | null | undefined,
): Promise<{ cost: number; missing: boolean } | null> {
  const picked = choices ?? [];
  const { rows } = await db.query<{ cost: string | null; missing: boolean | null }>(
    `SELECT SUM(x.qty * p.cost_avg) AS cost, bool_or(p.cost_avg <= 0 OR (p.unit = 'ml' AND x.qty < ${MIN_RECIPE_ML})) AS missing
     FROM (SELECT component_product_id AS id, quantity AS qty FROM combo_item WHERE combo_product_id = $1
           UNION ALL SELECT * FROM unnest($2::uuid[], $3::numeric[])) x
     JOIN product p ON p.id = x.id
     WHERE (SELECT is_combo FROM product WHERE id = $1)`,
    [comboId, picked.map((c) => c.productId), picked.map((c) => c.qty)],
  );
  const cost = Number(rows[0]?.cost ?? 0);
  return cost > 0 ? { cost: Math.round(cost * 1e4) / 1e4, missing: !!rows[0].missing } : null;
}
