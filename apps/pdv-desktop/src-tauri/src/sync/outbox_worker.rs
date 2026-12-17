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

pub(crate) struct TerminalConfig {
    pub terminal_id: String,
    pub api_key: String,
    pub backend_url: String,
}

/// Endereço da nuvem sempre em https (fora da rede local). Com "http://" o
/// servidor redireciona: o pull (GET) segue normal, mas o envio (POST) vira GET
/// no redirecionamento e as vendas nunca chegavam — nenhum erro aparecia.
pub fn normalize_backend_url(url: &str) -> String {
    let url = url.trim().trim_end_matches('/');
    if let Some(rest) = url.strip_prefix("http://") {
        let host = rest.split(['/', ':']).next().unwrap_or("");
        let local = host == "localhost"
            || host.starts_with("127.")
            || host.starts_with("192.168.")
            || host.starts_with("10.")
            || host.ends_with(".local");
        if !local {
            return format!("https://{rest}");
        }
    }
    url.to_string()
}

pub(crate) fn load_terminal_config(conn: &Connection) -> Option<TerminalConfig> {
    conn.query_row(
        "SELECT terminal_id, api_key, backend_url FROM terminal_config WHERE id = 1",
        [],
        |row| {
            Ok(TerminalConfig {
                terminal_id: row.get(0)?,
                api_key: row.get(1)?,
                backend_url: normalize_backend_url(&row.get::<_, String>(2)?),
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
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("envio recusado ({status}): {}", body.chars().take(300).collect::<String>()));
    }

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
        conn.execute(
            "UPDATE product SET pack_child_product_id = ?2, pack_child_qty = ?3, pdv_hidden = ?4 WHERE id = ?1",
            params![
                p["id"].as_str(), p["packChildProductId"].as_str(), p["packChildQty"].as_f64(),
                p["pdvHidden"].as_bool().unwrap_or(false) as i64,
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

    // combo_item sempre vem como snapshot completo (não filtrado por
    // `since`, igual barcodes) — zera e reinsere pra refletir corretamente
    // combos cuja composição foi editada (o backend substitui a lista toda
    // em vez de fazer diff, ver products.service.ts setComboItems).
    if let Some(combo_items) = body.get("comboItems").and_then(|v| v.as_array()) {
        conn.execute("DELETE FROM combo_item", []).map_err(|e| e.to_string())?;
        for c in combo_items {
            conn.execute(
                "INSERT INTO combo_item (id, combo_product_id, component_product_id, quantity) VALUES (?1, ?2, ?3, ?4)",
                params![
                    c["id"].as_str(), c["comboProductId"].as_str(), c["componentProductId"].as_str(),
                    c["quantity"].as_f64(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    // Escolhas de copão/combo (sabor do gelo...): snapshot completo, igual combo_item.
    if let Some(groups) = body.get("comboGroups").and_then(|v| v.as_array()) {
        conn.execute("DELETE FROM combo_choice_option", []).map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM combo_choice_group", []).map_err(|e| e.to_string())?;
        for g in groups {
            conn.execute(
                "INSERT INTO combo_choice_group (id, combo_product_id, name, picks, sort) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    g["id"].as_str(), g["comboProductId"].as_str(), g["name"].as_str(),
                    g["picks"].as_i64().unwrap_or(1), g["sort"].as_i64().unwrap_or(0),
                ],
            )
            .map_err(|e| e.to_string())?;
            if let Some(options) = g["options"].as_array() {
                for (i, o) in options.iter().enumerate() {
                    conn.execute(
                        "INSERT INTO combo_choice_option (group_id, product_id, quantity, sort, price_delta) VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![
                            g["id"].as_str(), o["productId"].as_str(), o["quantity"].as_f64(), i as i64,
                            o["priceDelta"].as_f64().unwrap_or(0.0),
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
        }
    }

    // Adquirentes e taxas — snapshot completo, mesma lógica. Zera e reinsere
    // pra refletir corretamente uma taxa que mudou de valor no painel. A
    // tabela filha (fee_rule) tem que ser zerada ANTES da mãe (acquirer) —
    // senão o DELETE FROM acquirer esbarra na própria FK que acquirer_fee_rule
    // ainda aponta pras linhas antigas.
    conn.execute("DELETE FROM acquirer_fee_rule", []).map_err(|e| e.to_string())?;
    if let Some(acquirers) = body.get("acquirers").and_then(|v| v.as_array()) {
        conn.execute("DELETE FROM acquirer", []).map_err(|e| e.to_string())?;
        for a in acquirers {
            conn.execute(
                "INSERT INTO acquirer (id, name) VALUES (?1, ?2)",
                params![a["id"].as_str(), a["name"].as_str()],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(fee_rules) = body.get("acquirerFeeRules").and_then(|v| v.as_array()) {
        for fr in fee_rules {
            conn.execute(
                "INSERT INTO acquirer_fee_rule (id, acquirer_id, payment_method, card_brand, fee_percent, valid_from) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    fr["id"].as_str(), fr["acquirerId"].as_str(), fr["paymentMethod"].as_str(),
                    fr["cardBrand"].as_str(), fr["feePercent"].as_f64(), fr["validFrom"].as_str(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    // Contas financeiras — snapshot completo (sem gavetas): destino/origem
    // oferecidos na troca de turno, aporte e retirada.
    if let Some(accounts) = body.get("moneyAccounts").and_then(|v| v.as_array()) {
        conn.execute("DELETE FROM money_account", []).map_err(|e| e.to_string())?;
        for a in accounts {
            conn.execute(
                "INSERT INTO money_account (id, name, kind) VALUES (?1, ?2, ?3)",
                params![a["id"].as_str(), a["name"].as_str(), a["kind"].as_str()],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    // promotion também é snapshot completo — uma promoção desativada no
    // painel simplesmente some da lista e deixa de existir aqui.
    if let Some(promotions) = body.get("promotions").and_then(|v| v.as_array()) {
        conn.execute("DELETE FROM promotion", []).map_err(|e| e.to_string())?;
        for pr in promotions {
            conn.execute(
                "INSERT INTO promotion (id, product_id, discount_type, discount_value, starts_at, ends_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    pr["id"].as_str(), pr["productId"].as_str(), pr["discountType"].as_str(),
                    pr["discountValue"].as_f64(), pr["startsAt"].as_str(), pr["endsAt"].as_str(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    for c in body.get("customers").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            "INSERT INTO customer (id, name, document, phone, credit_limit, balance_cached, employee_user_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, document = excluded.document, phone = excluded.phone,
               credit_limit = excluded.credit_limit, balance_cached = excluded.balance_cached,
               employee_user_id = excluded.employee_user_id",
            params![
                c["id"].as_str(), c["name"].as_str(), c["document"].as_str(), c["phone"].as_str(),
                c["creditLimit"].as_f64(), c["balanceCached"].as_f64().unwrap_or(0.0), c["employeeUserId"].as_str(),
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    for u in body.get("users").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            "INSERT INTO app_user (id, name, login, password_hash, pin_hash, role_name, active, must_change_password)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, login = excluded.login,
               password_hash = excluded.password_hash, pin_hash = excluded.pin_hash,
               role_name = excluded.role_name, active = excluded.active,
               must_change_password = excluded.must_change_password",
            params![
                u["id"].as_str(), u["name"].as_str(), u["login"].as_str(), u["passwordHash"].as_str(),
                u["pinHash"].as_str(), u["roleName"].as_str(), u["active"].as_bool().unwrap_or(true) as i64,
                u["mustChangePassword"].as_bool().unwrap_or(false) as i64,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    // Estoque da nuvem (snapshot completo). O PDV soma por cima só as próprias
    // movimentações ainda não enviadas — ver STOCK_QTY_SQL em commands/catalog.rs.
    for s in body.get("stock").and_then(|v| v.as_array()).unwrap_or(&vec![]) {
        conn.execute(
            // só grava o que mudou: o snapshot vem inteiro a cada 10 s
            "UPDATE product SET stock_server = ?2 WHERE id = ?1 AND stock_server IS NOT ?2",
            params![s["productId"].as_str(), s["stockQty"].as_f64()],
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

#[cfg(test)]
mod url_tests {
    use super::normalize_backend_url as n;

    #[test]
    fn nuvem_sempre_https() {
        assert_eq!(n("http://backend-production-0dcab004.up.railway.app/"), "https://backend-production-0dcab004.up.railway.app");
        assert_eq!(n(" https://x.up.railway.app "), "https://x.up.railway.app");
        assert_eq!(n("http://localhost:3001"), "http://localhost:3001");
        assert_eq!(n("http://192.168.0.10:3001"), "http://192.168.0.10:3001");
    }
}
