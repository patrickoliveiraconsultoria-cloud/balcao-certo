// Catálogo de teste realista de adega/mercearia, pra validar o PDV de
// ponta a ponta (venda, grade de produtos rápidos, baixa de estoque).
// Idempotente: roda sobre a loja já criada pelo seed.mjs e não duplica
// produtos se o barcode já existir.
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const PRODUCTS = [
  { name: 'Cerveja Skol Lata 350ml', barcode: '7891991010101', cost: 2.9, price: 4.5, category: 'Cerveja' },
  { name: 'Cerveja Brahma Lata 350ml', barcode: '7891991010102', cost: 2.95, price: 4.5, category: 'Cerveja' },
  { name: 'Cerveja Budweiser Long Neck 330ml', barcode: '7891991010103', cost: 4.2, price: 7.0, category: 'Cerveja' },
  { name: 'Cerveja Original Long Neck 300ml', barcode: '7891991010104', cost: 4.5, price: 7.5, category: 'Cerveja' },
  { name: 'Cerveja Spaten 600ml', barcode: '7891991010105', cost: 8.0, price: 14.0, category: 'Cerveja' },
  { name: 'Refrigerante Coca-Cola 2L', barcode: '7891991010201', cost: 7.0, price: 11.0, category: 'Refrigerante' },
  { name: 'Refrigerante Guaraná Antarctica Lata', barcode: '7891991010202', cost: 2.6, price: 4.5, category: 'Refrigerante' },
  { name: 'Água Mineral com Gás 500ml', barcode: '7891991010301', cost: 1.1, price: 2.5, category: 'Água' },
  { name: 'Água de Coco 1L', barcode: '7891991010302', cost: 4.0, price: 7.0, category: 'Água' },
  { name: 'Energético Red Bull 250ml', barcode: '7891991010401', cost: 6.5, price: 11.0, category: 'Energético' },
  { name: 'Whisky Red Label 1L', barcode: '7891991010501', cost: 55.0, price: 89.9, category: 'Destilados' },
  { name: 'Vodka Smirnoff 998ml', barcode: '7891991010502', cost: 28.0, price: 45.0, category: 'Destilados' },
  { name: 'Cachaça 51 965ml', barcode: '7891991010503', cost: 9.0, price: 15.0, category: 'Destilados' },
  { name: 'Gelo em Cubos 2kg', barcode: '7891991010601', cost: 4.0, price: 8.0, category: 'Gelo' },
  { name: 'Amendoim Torrado 150g', barcode: '7891991010701', cost: 2.0, price: 4.0, category: 'Petiscos' },
  { name: 'Batata Chips 100g', barcode: '7891991010702', cost: 4.5, price: 8.5, category: 'Petiscos' },
  { name: 'Carvão para Churrasco 3kg', barcode: '7891991010801', cost: 6.0, price: 12.0, category: 'Churrasco' },
  { name: 'Copo Descartável 300ml (pacote)', barcode: '7891991010901', cost: 3.0, price: 6.0, category: 'Descartáveis' },
  { name: 'Limão (unidade)', barcode: '7891991011001', cost: 0.3, price: 0.8, category: 'Gelo' },
  { name: 'Cigarro Marlboro (carteira)', barcode: '7891991011101', cost: 7.5, price: 10.0, category: 'Tabacaria' },
];

async function main() {
  const { rows: storeRows } = await pool.query(`SELECT id FROM store ORDER BY created_at LIMIT 1`);
  const storeId = storeRows[0]?.id;
  if (!storeId) throw new Error('Nenhuma loja encontrada — rode primeiro "pnpm --filter backend seed".');

  const categoryIds = new Map();
  let created = 0;
  let skipped = 0;

  for (const p of PRODUCTS) {
    const { rows: existing } = await pool.query(
      `SELECT 1 FROM product_barcode WHERE barcode = $1`,
      [p.barcode],
    );
    if (existing.length > 0) {
      skipped++;
      continue;
    }

    if (!categoryIds.has(p.category)) {
      const { rows } = await pool.query(
        `INSERT INTO product_category (store_id, name) VALUES ($1, $2) RETURNING id`,
        [storeId, p.category],
      );
      categoryIds.set(p.category, rows[0].id);
    }

    const { rows: productRows } = await pool.query(
      `INSERT INTO product (store_id, name, category_id, unit, cost_last, cost_avg, price_sale, stock_qty_cached)
       VALUES ($1, $2, $3, 'un', $4, $4, $5, 50) RETURNING id`,
      [storeId, p.name, categoryIds.get(p.category), p.cost, p.price],
    );
    await pool.query(
      `INSERT INTO product_barcode (product_id, barcode, is_primary) VALUES ($1, $2, true)`,
      [productRows[0].id, p.barcode],
    );
    // Entrada de estoque real (ledger), não só o cache, pra bater com o estoque de verdade.
    await pool.query(
      `INSERT INTO stock_movement (id, store_id, product_id, type, quantity, reference_type, reason, created_at_client)
       VALUES (gen_random_uuid(), $1, $2, 'ADJUSTMENT_IN', 50, 'seed', 'carga inicial de teste', now())`,
      [storeId, productRows[0].id],
    );
    created++;
  }

  console.log(`Produtos de teste: ${created} criados, ${skipped} já existiam (pulados).`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
