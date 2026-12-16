//! Avarias e perdas registradas no caixa (quebrou, furou, venceu...).
//! Sai do estoque na hora (movimento LOSS) e vai para o painel pela fila de
//! envio, com o motivo, a observação e quem registrou — aparece em
//! "Avarias e perdas" no painel e entra no custo da mercadoria do DRE.

use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::json;
use tauri::State;
use uuid::Uuid;

use crate::sync::outbox_worker::{enqueue, OutboxEvent};
use crate::AppState;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LossEntry {
    pub id: String,
    pub product_name: String,
    pub quantity: f64,
    pub reason: String,
    pub created_at: String,
}

#[tauri::command]
pub fn register_loss(
    state: State<AppState>,
    product_id: String,
    quantity: f64,
    reason: String,
    note: Option<String>,
    employee_id: Option<String>,
    employee_name: Option<String>,
) -> Result<String, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    register_loss_impl(
        &mut conn,
        &product_id,
        quantity,
        &reason,
        note.as_deref(),
        employee_id.as_deref(),
        employee_name.as_deref(),
    )
}

fn register_loss_impl(
    conn: &mut Connection,
    product_id: &str,
    quantity: f64,
    reason: &str,
    note: Option<&str>,
    employee_id: Option<&str>,
    employee_name: Option<&str>,
) -> Result<String, String> {
    if !quantity.is_finite() || quantity <= 0.0 {
        return Err("Informe a quantidade.".to_string());
    }
    let reason = reason.trim();
    if reason.is_empty() {
        return Err("Escolha o motivo.".to_string());
    }
    let note = note.map(str::trim).filter(|n| !n.is_empty());
    if reason == "Outro" && note.is_none() {
        return Err("Conte o que aconteceu na observação.".to_string());
    }
    let (name, is_combo): (String, i64) = conn
        .query_row("SELECT name, is_combo FROM product WHERE id = ?1", params![product_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("Produto não encontrado")?;
    if is_combo != 0 {
        return Err("Combo não tem estoque próprio: registre a perda de cada item (a garrafa, a lata...).".to_string());
    }

    // No caixa fica o motivo com quem registrou; a observação vai junto para o painel.
    let who = employee_name.map(str::trim).filter(|n| !n.is_empty());
    let local_reason = match (who, note) {
        (Some(w), Some(n)) => format!("{reason} — {n} ({w})"),
        (Some(w), None) => format!("{reason} ({w})"),
        (None, Some(n)) => format!("{reason} — {n}"),
        (None, None) => reason.to_string(),
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let movement_id = Uuid::now_v7();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO stock_movement (id, product_id, type, quantity, reference_type, reference_id, reason, created_at_client)
         VALUES (?1, ?2, 'LOSS', ?3, 'loss', NULL, ?4, ?5)",
        params![movement_id.to_string(), product_id, -quantity, local_reason, now],
    )
    .map_err(|e| e.to_string())?;
    enqueue(
        &tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "stock_movement".to_string(),
            aggregate_id: movement_id,
            payload: json!({
                "productId": product_id, "terminalId": null, "type": "LOSS", "quantity": -quantity,
                "referenceType": "loss", "referenceId": null, "reason": reason, "note": note,
                "createdBy": employee_id, "createdAtClient": now,
            }),
            idempotency_key: format!("{movement_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(name)
}

/// Avarias registradas neste caixa nos últimos dias (para conferir o que já foi lançado).
#[tauri::command]
pub fn list_recent_losses(state: State<AppState>, days: Option<i64>) -> Result<Vec<LossEntry>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let since = (Utc::now() - Duration::days(days.unwrap_or(7).clamp(1, 60))).to_rfc3339_opts(SecondsFormat::Millis, true);
    let mut stmt = conn
        .prepare(
            "SELECT sm.id, p.name, -sm.quantity, COALESCE(sm.reason, ''), sm.created_at_client
             FROM stock_movement sm JOIN product p ON p.id = sm.product_id
             WHERE sm.type = 'LOSS' AND sm.created_at_client >= ?1
             ORDER BY sm.created_at_client DESC LIMIT 50",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![since], |r| {
            Ok(LossEntry {
                id: r.get(0)?,
                product_name: r.get(1)?,
                quantity: r.get(2)?,
                reason: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = crate::db::open(std::path::PathBuf::from(":memory:")).unwrap();
        for (id, combo) in [("lata", 0), ("combo", 1)] {
            conn.execute(
                "INSERT INTO product (id, sku, name, unit, cost_last, cost_avg, price_sale, stock_min, is_combo, active, version, updated_at, pdv_hidden, stock_server)
                 VALUES (?1, NULL, ?1, 'un', 3, 3, 6, 0, ?2, 1, 1, '2026-01-01', 0, 10)",
                params![id, combo],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn loss_reduces_stock_and_queues_event() {
        let mut conn = db();
        register_loss_impl(&mut conn, "lata", 2.0, "Furou / vazou", Some("caiu"), None, Some("Ana")).unwrap();
        let qty: f64 = conn
            .query_row("SELECT SUM(quantity) FROM stock_movement WHERE product_id = 'lata' AND type = 'LOSS'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(qty, -2.0);
        let payload: String = conn
            .query_row("SELECT payload_json FROM outbox_event WHERE aggregate_type = 'stock_movement'", [], |r| r.get(0))
            .unwrap();
        assert!(payload.contains("\"note\":\"caiu\""));
        assert!(payload.contains("\"reason\":\"Furou / vazou\""));
    }

    #[test]
    fn rejects_combo_and_missing_note() {
        let mut conn = db();
        assert!(register_loss_impl(&mut conn, "combo", 1.0, "Quebrou", None, None, None).is_err());
        assert!(register_loss_impl(&mut conn, "lata", 1.0, "Outro", None, None, None).is_err());
        assert!(register_loss_impl(&mut conn, "lata", 0.0, "Quebrou", None, None, None).is_err());
    }
}
