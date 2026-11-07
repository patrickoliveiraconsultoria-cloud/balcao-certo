use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Transaction};
use serde::Serialize;
use serde_json::json;
use tauri::State;
use uuid::Uuid;

use crate::models::{CartItemInput, CreateSaleRequest, PaymentInput, SaleSummary, TodaySummary};
use crate::sync::outbox_worker::{enqueue, OutboxEvent};
use crate::AppState;

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Adds one cart line to an already-open sale: a sale_item row, its
/// stock_movement (always allowed — see docs/ARCHITECTURE.md on why the
/// PDV never blocks a sale for insufficient local stock), and the outbox
/// events for both. Shared by create_sale (new sale) and add_item_to_sale
/// (an existing open comanda).
fn insert_sale_item(tx: &Transaction, sale_id: &str, item: &CartItemInput) -> Result<f64, String> {
    let cost_avg: f64 = tx
        .query_row("SELECT cost_avg FROM product WHERE id = ?1", params![item.product_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    let item_total = item.quantity * item.unit_price - item.discount;
    let now = now_iso();

    let item_id = Uuid::now_v7();
    tx.execute(
        "INSERT INTO sale_item (id, sale_id, product_id, quantity, unit_price, discount, cost_at_sale_time, total)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            item_id.to_string(), sale_id, item.product_id, item.quantity, item.unit_price,
            item.discount, cost_avg, item_total,
        ],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "sale_item".to_string(),
            aggregate_id: item_id,
            payload: json!({
                "saleId": sale_id, "productId": item.product_id, "quantity": item.quantity,
                "unitPrice": item.unit_price, "discount": item.discount, "costAtSaleTime": cost_avg,
                "total": item_total,
            }),
            idempotency_key: format!("{item_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    let movement_id = Uuid::now_v7();
    tx.execute(
        "INSERT INTO stock_movement (id, product_id, type, quantity, reference_type, reference_id, created_at_client)
         VALUES (?1, ?2, 'SALE_OUT', ?3, 'sale', ?4, ?5)",
        params![movement_id.to_string(), item.product_id, -item.quantity, sale_id, now],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "stock_movement".to_string(),
            aggregate_id: movement_id,
            payload: json!({
                "productId": item.product_id, "terminalId": null, "type": "SALE_OUT",
                "quantity": -item.quantity, "referenceType": "sale", "referenceId": sale_id,
                "reason": null, "createdAtClient": now,
            }),
            idempotency_key: format!("{movement_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    Ok(item_total)
}

fn insert_sale_payment(tx: &Transaction, sale_id: &str, payment: &PaymentInput) -> Result<(), String> {
    let payment_id = Uuid::now_v7();
    tx.execute(
        "INSERT INTO sale_payment (id, sale_id, method, amount, acquirer_id, card_brand, installments, gross_amount, fee_percent_snapshot, net_amount)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            payment_id.to_string(), sale_id, payment.method, payment.amount, payment.acquirer_id,
            payment.card_brand, payment.installments, payment.gross_amount, payment.fee_percent_snapshot, payment.net_amount,
        ],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "sale_payment".to_string(),
            aggregate_id: payment_id,
            payload: json!({
                "saleId": sale_id, "method": payment.method, "amount": payment.amount,
                "acquirerId": payment.acquirer_id, "cardBrand": payment.card_brand, "installments": payment.installments,
                "grossAmount": payment.gross_amount, "feePercentSnapshot": payment.fee_percent_snapshot,
                "netAmount": payment.net_amount,
            }),
            idempotency_key: format!("{payment_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

/// Re-enqueues the current state of `sale` (e.g. after closing it). Uses a
/// time-based suffix for idempotency since this aggregate can be updated
/// more than once offline, unlike the create-once events above.
fn requeue_sale_update(tx: &Transaction, sale_id: &str) -> Result<(), String> {
    let (employee_id, customer_id, status, sale_type, tab_label, opened_at, closed_at): (
        Option<String>, Option<String>, String, String, Option<String>, String, Option<String>,
    ) = tx
        .query_row(
            "SELECT employee_id, customer_id, status, type, tab_label, opened_at, closed_at FROM sale WHERE id = ?1",
            params![sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        )
        .map_err(|e| e.to_string())?;

    let sequence = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "sale".to_string(),
            aggregate_id: Uuid::parse_str(sale_id).map_err(|e| e.to_string())?,
            payload: json!({
                "employeeId": employee_id, "customerId": customer_id, "status": status,
                "type": sale_type, "tabLabel": tab_label, "openedAt": opened_at, "closedAt": closed_at,
            }),
            idempotency_key: format!("{sale_id}:{sequence}"),
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_sale(state: State<AppState>, request: CreateSaleRequest) -> Result<SaleSummary, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let sale_id = Uuid::now_v7().to_string();
    let now = now_iso();
    let status = if request.close_now { "closed" } else { "open" };

    tx.execute(
        "INSERT INTO sale (id, employee_id, customer_id, status, type, tab_label, opened_at, closed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            sale_id, request.employee_id, request.customer_id, status, request.sale_type,
            request.tab_label, now, if request.close_now { Some(now.clone()) } else { None },
        ],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        &tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "sale".to_string(),
            aggregate_id: Uuid::parse_str(&sale_id).unwrap(),
            payload: json!({
                "employeeId": request.employee_id, "customerId": request.customer_id, "status": status,
                "type": request.sale_type, "tabLabel": request.tab_label, "openedAt": now,
                "closedAt": if request.close_now { Some(now.clone()) } else { None },
            }),
            idempotency_key: format!("{sale_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    let mut total = 0.0;
    for item in &request.items {
        total += insert_sale_item(&tx, &sale_id, item)?;
    }
    for payment in &request.payments {
        insert_sale_payment(&tx, &sale_id, payment)?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(SaleSummary { sale_id, total })
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenSaleSummary {
    pub id: String,
    pub tab_label: Option<String>,
    pub opened_at: String,
    pub running_total: f64,
}

/// Lists open comandas (consumo no local) so the cashier can keep adding
/// items under a customer's name and settle the full bill at the end.
#[tauri::command]
pub fn list_open_sales(state: State<AppState>) -> Result<Vec<OpenSaleSummary>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.tab_label, s.opened_at,
                    COALESCE((SELECT SUM(total) FROM sale_item WHERE sale_id = s.id), 0)
             FROM sale s WHERE s.status = 'open' ORDER BY s.opened_at",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(OpenSaleSummary {
                id: row.get(0)?,
                tab_label: row.get(1)?,
                opened_at: row.get(2)?,
                running_total: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Adds another item to an existing open comanda.
#[tauri::command]
pub fn add_item_to_sale(state: State<AppState>, sale_id: String, item: CartItemInput) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    insert_sale_item(&tx, &sale_id, &item)?;
    tx.commit().map_err(|e| e.to_string())
}

/// Settles an open comanda: records the payment(s) and closes the sale.
#[tauri::command]
pub fn close_sale(state: State<AppState>, sale_id: String, payments: Vec<PaymentInput>) -> Result<SaleSummary, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let now = now_iso();
    tx.execute(
        "UPDATE sale SET status = 'closed', closed_at = ?2 WHERE id = ?1",
        params![sale_id, now],
    )
    .map_err(|e| e.to_string())?;

    for payment in &payments {
        insert_sale_payment(&tx, &sale_id, payment)?;
    }
    requeue_sale_update(&tx, &sale_id)?;

    let total: f64 = tx
        .query_row("SELECT COALESCE(SUM(total), 0) FROM sale_item WHERE sale_id = ?1", params![sale_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(SaleSummary { sale_id, total })
}

#[tauri::command]
pub fn get_today_sales(state: State<AppState>) -> Result<TodaySummary, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let (total, sales_count): (f64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(si.total), 0), COUNT(DISTINCT s.id)
             FROM sale s JOIN sale_item si ON si.sale_id = s.id
             WHERE s.status = 'closed' AND date(s.closed_at) = date('now', 'localtime')",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    Ok(TodaySummary { total, sales_count })
}
