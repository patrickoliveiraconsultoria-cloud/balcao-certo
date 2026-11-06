// Dev seed: one store, one Admin role (with every permission) and one
// admin user, so the web panel login and the PDV sync pull have something
// to authenticate against. Run with:
//   node --env-file=.env scripts/seed.mjs
import bcrypt from 'bcryptjs';
import pg from 'pg';

const ADMIN_LOGIN = 'admin';
const ADMIN_PASSWORD = 'admin123'; // dev only — change before any real use

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const PERMISSIONS = [
  'product.manage',
  'sale.create',
  'stock.manage',
  'financial.view',
  'financial.manage',
  'terminal.manage',
  'user.manage',
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: storeRows } = await client.query(
      `INSERT INTO store (name, logo_url, primary_color, accent_color) VALUES ($1, $2, $3, $4) RETURNING id`,
      ['Pata Beer', '/static/branding/pata-beer-logo.jpg', '#3C1D00', '#F3B500'],
    );
    const storeId = storeRows[0].id;

    for (const code of PERMISSIONS) {
      await client.query(`INSERT INTO permission (code) VALUES ($1) ON CONFLICT (code) DO NOTHING`, [code]);
    }

    const { rows: roleRows } = await client.query(
      `INSERT INTO role (store_id, name) VALUES ($1, 'Admin') RETURNING id`,
      [storeId],
    );
    const roleId = roleRows[0].id;

    await client.query(
      `INSERT INTO role_permission (role_id, permission_id)
       SELECT $1, id FROM permission WHERE code = ANY($2)`,
      [roleId, PERMISSIONS],
    );

    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await client.query(
      `INSERT INTO app_user (store_id, name, login, password_hash, role_id)
       VALUES ($1, 'Administrador', $2, $3, $4)`,
      [storeId, ADMIN_LOGIN, passwordHash, roleId],
    );

    await client.query('COMMIT');
    console.log(`Seed ok. Store: ${storeId}`);
    console.log(`Login web: usuário "${ADMIN_LOGIN}", senha "${ADMIN_PASSWORD}" (troque depois).`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
