use rusqlite::Connection;
use std::path::PathBuf;

const SCHEMA: &str = include_str!("schema.sql");

/// Opens (creating if needed) the PDV's local SQLite database in WAL mode.
/// WAL matters here specifically so the sync worker thread (sync::outbox_worker)
/// never blocks the sale UI thread on a write lock — see schema.sql header.
pub fn open(db_path: PathBuf) -> rusqlite::Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(SCHEMA)?;
    run_migrations(&conn)?;
    Ok(conn)
}

/// `CREATE TABLE IF NOT EXISTS` in schema.sql only applies to a brand-new
/// database — an existing pdv.sqlite from before a column was added needs
/// an explicit ALTER. SQLite has no "ADD COLUMN IF NOT EXISTS", so each
/// migration here just ignores the "duplicate column" error on a re-run.
fn run_migrations(conn: &Connection) -> rusqlite::Result<()> {
    let migrations = [
        "ALTER TABLE sale_payment ADD COLUMN card_brand TEXT",
        "ALTER TABLE app_user ADD COLUMN login TEXT",
        "ALTER TABLE app_user ADD COLUMN password_hash TEXT",
        "ALTER TABLE customer ADD COLUMN employee_user_id TEXT",
        "ALTER TABLE acquirer_fee_rule ADD COLUMN card_brand TEXT",
        "ALTER TABLE cash_closing ADD COLUMN opening_id TEXT REFERENCES cash_opening(id)",
        "ALTER TABLE cash_closing ADD COLUMN note TEXT",
        // Estoque vindo da nuvem (contagens, compras, outros caixas). NULL = servidor antigo.
        "ALTER TABLE product ADD COLUMN stock_server REAL",
    ];
    for sql in migrations {
        if let Err(err) = conn.execute(sql, []) {
            if !err.to_string().contains("duplicate column name") {
                return Err(err);
            }
        }
    }
    Ok(())
}
