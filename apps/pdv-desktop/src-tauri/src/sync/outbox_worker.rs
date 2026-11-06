//! Outbox pattern: every domain write (sale, stock_movement, ...) is paired,
//! in the same SQLite transaction, with a row in `outbox_event`. This module
//! drains that table against POST /sync/push whenever the terminal is online.
//!
//! Scaffolded in Fase 0; the actual HTTP push/pull loop (reqwest + backoff)
//! is implemented in Fase 1 alongside the first synced entities (sale,
//! sale_item, sale_payment, stock_movement). See plan §"Estratégia de
//! sincronização offline-first".

use rusqlite::{params, Connection};
use serde_json::Value;
use uuid::Uuid;

pub struct OutboxEvent {
    pub id: Uuid,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub payload: Value,
    pub idempotency_key: String,
}

/// Writes a domain row's outbox event. Caller is responsible for wrapping
/// this and the domain write in the same SQLite transaction.
pub fn enqueue(conn: &Connection, event: &OutboxEvent) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO outbox_event (id, aggregate_type, aggregate_id, payload_json, idempotency_key, sync_status, retry_count, created_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', 0, datetime('now'))",
        params![
            event.id.to_string(),
            event.aggregate_type,
            event.aggregate_id.to_string(),
            event.payload.to_string(),
            event.idempotency_key,
        ],
    )?;
    Ok(())
}

/// Fase 1 TODO: background loop — poll pending rows, POST in batches to
/// `/sync/push` with exponential backoff, mark `synced` on ack, bump
/// `retry_count` on failure. Also runs the `/sync/pull` side to refresh
/// the local product/price/combo cache.
pub async fn run_forever(_conn: std::sync::Arc<std::sync::Mutex<Connection>>, _backend_url: String) {
    // Intentionally left as a stub for Fase 0 — see module docs above.
}
