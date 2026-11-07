//! Outbox pattern: every domain write (sale, stock_movement, ...) is paired,
//! in the same SQLite transaction, with a row in `outbox_event` (see the
//! `enqueue` calls in commands::sales). This module drains that table
//! against POST /sync/push whenever the terminal is online, and pulls the
//! catalog/user cache down via GET /sync/pull. See plan
//! §"Estratégia de sincronização offline-first".

use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{params, Connection};
use serde_json::{json, Value};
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
         VALUES (?1, ?2, ?3, ?4, ?5, 'pending', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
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

struct TerminalConfig {
    terminal_id: String,
    api_key: String,
    backend_url: String,
}

fn load_terminal_config(conn: &Connection) -> Option<TerminalConfig> {
    conn.query_row(
        "SELECT terminal_id, api_key, backend_url FROM terminal_config WHERE id = 1",
        [],
        |row| {
            Ok(TerminalConfig {
                terminal_id: row.get(0)?,
                api_key: row.get(1)?,
                backend_url: row.get(2)?,
            })
        },
    )
    .ok()
    .filter(|c: &TerminalConfig| !c.terminal_id.is_empty() && !c.api_key.is_empty() && !c.backend_url.is_empty())
}

/// Background loop — not started until the terminal has been configured
/// (see terminal_config). Runs for the lifetime of the app; errors are
/// logged and retried on the next tick rather than crashing the PDV.
pub async fn run_forever(db: Arc<Mutex<Connection>>) {
    let client = reqwest::Client::new();
    loop {
        let config = {
            let conn = db.lock().expect("db mutex poisoned");
            load_terminal_config(&conn)
        };

        if let Some(cfg) = config {
            if let Err(err) = push_pending(&db, &client, &cfg).await {
                eprintln!("[sync] push falhou: {err}");
            }
            if let Err(err) = pull_catalog(&db, &client, &cfg).await {
                eprintln!("[sync] pull falhou: {err}");
            }
        }

        tokio::time::sleep(Duration::from_secs(10)).await;
    }
}

async fn push_pending(
    db: &Arc<Mutex<Connection>>,
    client: &reqwest::Client,
    cfg: &TerminalConfig,
) -> Result<(), String> {
    let pending: Vec<(String, String, String, String, String)> = {
        let conn = db.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT aggregate_type, aggregate_id, payload_json, idempotency_key, created_at
                 FROM outbox_event WHERE sync_status = 'pending' ORDER BY created_at LIMIT 200",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?))
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    if pending.is_empty() {
        return Ok(());
    }

    let events: Vec<Value> = pending
        .iter()
        .map(|(aggregate_type, aggregate_id, payload_json, idempotency_key, created_at)| {
            json!({
                "idempotencyKey": idempotency_key,
                "aggregateType": aggregate_type,
                "aggregateId": aggregate_id,
                "payload": serde_json::from_str::<Value>(payload_json).unwrap_or(Value::Null),
                "createdAtClient": created_at,
            })
        })
        .collect();

    let response = client
        .post(format!("{}/sync/push", cfg.backend_url))
        .header("X-Terminal-Id", &cfg.terminal_id)
        .header("X-Terminal-Key", &cfg.api_key)
        .json(&json!({ "events": events }))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let results: Vec<Value> = response.json().await.map_err(|e| e.to_string())?;

    let conn = db.lock().map_err(|e| e.to_string())?;
    for result in results {
        let key = result.get("idempotencyKey").and_then(|v| v.as_str()).unwrap_or_default();
        let status = result.get("status").and_then(|v| v.as_str()).unwrap_or_default();
        if status == "applied" || status == "duplicate" {
            conn.execute(
                "UPDATE outbox_event SET sync_status = 'synced' WHERE idempotency_key = ?1",
                params![key],
            )
            .map_err(|e| e.to_string())?;
        } else {
            conn.execute(
                "UPDATE outbox_event SET retry_count = retry_count + 1 WHERE idempotency_key = ?1",
                params![key],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

async fn pull_catalog(
    db: &Arc<Mutex<Connection>>,
    client: &reqwest::Client,
    cfg: &TerminalConfig,
) -> Result<(), String> {
    let since: Option<String> = {
        let conn = db.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT last_pulled_at FROM sync_cursor WHERE id = 1", [], |row| row.get(0))
            .ok()
    };

    let mut url = format!("{}/sync/pull", cfg.backend_url);
    if let Some(since) = &since {
        url = format!("{url}?since={since}");
    }

    let response = client
        .get(url)
        .header("X-Terminal-Id", &cfg.terminal_id)
        .header("X-Terminal-Key", &cfg.api_key)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let body: Value = response.json().await.map_err(|e| e.to_string())?;

    let conn = db.lock().map_err(|e| e.to_string())?;

    for p in body.get("products").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            "INSERT INTO product (id, sku, name, category_id, unit, cost_last, cost_avg, price_sale, stock_min, is_combo, active, version, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT (id) DO UPDATE SET
               sku = excluded.sku, name = excluded.name, category_id = excluded.category_id,
               unit = excluded.unit, cost_last = excluded.cost_last, cost_avg = excluded.cost_avg,
               price_sale = excluded.price_sale, stock_min = excluded.stock_min, is_combo = excluded.is_combo,
               active = excluded.active, version = excluded.version, updated_at = excluded.updated_at,
               deleted_at = excluded.deleted_at",
            params![
                p["id"].as_str(), p["sku"].as_str(), p["name"].as_str(), p["categoryId"].as_str(),
                p["unit"].as_str(), p["costLast"].as_f64(), p["costAvg"].as_f64(), p["priceSale"].as_f64(),
                p["stockMin"].as_f64(), p["isCombo"].as_bool().unwrap_or(false) as i64,
                p["active"].as_bool().unwrap_or(true) as i64, p["version"].as_i64(),
                p["updatedAt"].as_str(), p["deletedAt"].as_str(),
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    for b in body.get("barcodes").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            "INSERT INTO product_barcode (id, product_id, barcode, is_primary)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (id) DO UPDATE SET barcode = excluded.barcode, is_primary = excluded.is_primary",
            params![
                b["id"].as_str(), b["productId"].as_str(), b["barcode"].as_str(),
                b["isPrimary"].as_bool().unwrap_or(false) as i64,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    for u in body.get("users").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            "INSERT INTO app_user (id, name, login, password_hash, pin_hash, role_name, active)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, login = excluded.login,
               password_hash = excluded.password_hash, pin_hash = excluded.pin_hash,
               role_name = excluded.role_name, active = excluded.active",
            params![
                u["id"].as_str(), u["name"].as_str(), u["login"].as_str(), u["passwordHash"].as_str(),
                u["pinHash"].as_str(), u["roleName"].as_str(), u["active"].as_bool().unwrap_or(true) as i64,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    if let Some(server_time) = body.get("serverTime").and_then(|v| v.as_str()) {
        conn.execute(
            "INSERT INTO sync_cursor (id, last_pulled_at) VALUES (1, ?1)
             ON CONFLICT (id) DO UPDATE SET last_pulled_at = excluded.last_pulled_at",
            params![server_time],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}
