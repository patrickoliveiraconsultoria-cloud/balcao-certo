use rusqlite::Connection;
use std::path::PathBuf;

const SCHEMA: &str = include_str!("schema.sql");

/// Opens (creating if needed) the PDV's local SQLite database in WAL mode.
/// WAL matters here specifically so the sync worker thread (sync::outbox_worker)
/// never blocks the sale UI thread on a write lock — see schema.sql header.
pub fn open(db_path: PathBuf) -> rusqlite::Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}
