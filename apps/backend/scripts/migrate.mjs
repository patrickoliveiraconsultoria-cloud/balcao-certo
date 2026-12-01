// Aplica as migrações de infra/migrations em ordem, uma vez cada.
//
//   node scripts/migrate.mjs              aplica as pendentes
//   node scripts/migrate.mjs --status     só mostra o que falta
//   node scripts/migrate.mjs --baseline   marca TODAS como aplicadas sem rodar
//                                         (banco que já veio de um pg_dump/restore)
//
// Lê DATABASE_URL do ambiente (ou do .env do backend). Cada migração roda numa
// transação própria junto com o registro em schema_migrations: ou entra
// inteira, ou não entra.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const here = import.meta.dirname;
const migrationsDir = process.env.MIGRATIONS_DIR ?? path.resolve(here, '../../../infra/migrations');

function loadEnv() {
  if (process.env.DATABASE_URL) return;
  const envFile = path.resolve(here, '../.env');
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

loadEnv();
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL não definida.');
  process.exit(1);
}

const mode = process.argv.includes('--baseline') ? 'baseline' : process.argv.includes('--status') ? 'status' : 'apply';
const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => /^\d+_.+\.sql$/.test(f))
  .sort();

const ssl = /sslmode=require|neon\.tech|supabase\.co|railway/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl });
await client.connect();
try {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await client.query('SELECT filename FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.filename));
  const pending = files.filter((f) => !applied.has(f));

  if (mode === 'status') {
    console.log(`${applied.size} aplicadas, ${pending.length} pendentes`);
    for (const f of pending) console.log('  pendente:', f);
  } else if (mode === 'baseline') {
    for (const f of pending) await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [f]);
    console.log(`Baseline: ${pending.length} migrações marcadas como aplicadas (nada foi executado).`);
  } else {
    if (pending.length === 0) console.log('Banco em dia: nenhuma migração pendente.');
    for (const f of pending) {
      const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
      process.stdout.write(`Aplicando ${f}... `);
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [f]);
        await client.query('COMMIT');
        console.log('ok');
      } catch (err) {
        await client.query('ROLLBACK');
        console.log('FALHOU');
        throw err;
      }
    }
  }
} finally {
  await client.end();
}
