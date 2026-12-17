use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection, Transaction};
use serde::Serialize;
use serde_json::json;
use tauri::State;
use uuid::Uuid;

use crate::models::{CartItemInput, ComboChoice, CreateSaleRequest, PaymentInput, SaleSummary, TodaySummary};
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
    let (cost_avg, is_combo): (f64, i64) = tx
        .query_row(
            "SELECT cost_avg, is_combo FROM product WHERE id = ?1",
            params![item.product_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;

    let item_total = item.quantity * item.unit_price - item.discount;
    let now = now_iso();
    let choices = normalize_choices(item.choices.as_deref());
    let choices_json = choices_key(&choices);
    let choices_label = item.choices_label.clone().filter(|_| choices_json.is_some());

    let item_id = Uuid::now_v7();
    tx.execute(
        "INSERT INTO sale_item (id, sale_id, product_id, quantity, unit_price, discount, cost_at_sale_time, total, choices, choices_label)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            item_id.to_string(), sale_id, item.product_id, item.quantity, item.unit_price,
            item.discount, cost_avg, item_total, choices_json, choices_label,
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
                "choices": if choices.is_empty() { serde_json::Value::Null } else { json!(choices) },
                "choicesLabel": choices_label,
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

    if is_combo != 0 {
        expand_combo_components(tx, &item.product_id, item.quantity, sale_id, &now)?;
    }
    // Escolhas (sabor do gelo, energético...): baixa do que foi escolhido.
    for c in &choices {
        insert_component_out(tx, &c.product_id, -(c.qty * item.quantity), sale_id, &now)?;
    }

    Ok(item_total)
}

/// Junta escolhas repetidas e ordena: escolhas iguais viram a mesma chave
/// (mesma linha na comanda), em qualquer ordem que foram clicadas.
fn normalize_choices(choices: Option<&[ComboChoice]>) -> Vec<ComboChoice> {
    let mut out: Vec<ComboChoice> = Vec::new();
    for c in choices.unwrap_or(&[]) {
        if !(c.qty.is_finite() && c.qty > 0.0) {
            continue;
        }
        match out.iter_mut().find(|x| x.product_id == c.product_id) {
            Some(x) => x.qty += c.qty,
            None => out.push(c.clone()),
        }
    }
    for c in out.iter_mut() {
        c.qty = (c.qty * 1000.0).round() / 1000.0;
    }
    out.sort_by(|a, b| a.product_id.cmp(&b.product_id));
    out
}

fn choices_key(choices: &[ComboChoice]) -> Option<String> {
    if choices.is_empty() {
        None
    } else {
        serde_json::to_string(choices).ok()
    }
}

/// Lista de escolhas de um copão/combo pro caixa perguntar (vazia = combo comum).
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChoiceOption {
    pub product_id: String,
    pub name: String,
    pub quantity: f64,
    pub unit: String,
    pub stock: f64,
    /// Muda o preço do copão quando escolhida (+ acréscimo, − desconto).
    pub price_delta: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChoiceGroup {
    pub id: String,
    pub name: String,
    pub picks: i64,
    pub options: Vec<ChoiceOption>,
}

#[tauri::command]
pub fn get_combo_choices(state: State<AppState>, product_id: String) -> Result<Vec<ChoiceGroup>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    combo_choices(&conn, &product_id)
}

fn combo_choices(conn: &Connection, product_id: &str) -> Result<Vec<ChoiceGroup>, String> {
    let sql = format!(
        "SELECT g.id, g.name, g.picks, p.id, p.name, o.quantity, p.unit, {} AS stock, COALESCE(o.price_delta, 0)
         FROM combo_choice_group g
         JOIN combo_choice_option o ON o.group_id = g.id
         JOIN product p ON p.id = o.product_id
         WHERE g.combo_product_id = ?1 AND p.active = 1
         ORDER BY g.sort, o.sort, p.name",
        crate::commands::catalog::STOCK_QTY_SQL
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows: Vec<(String, String, i64, String, String, f64, String, f64, f64)> = stmt
        .query_map(params![product_id], |r| {
            Ok((
                r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?,
                r.get::<_, Option<String>>(6)?.unwrap_or_else(|| "un".into()),
                r.get::<_, Option<f64>>(7)?.unwrap_or(0.0),
                r.get::<_, Option<f64>>(8)?.unwrap_or(0.0),
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    let mut groups: Vec<ChoiceGroup> = Vec::new();
    for (gid, gname, picks, pid, pname, qty, unit, stock, price_delta) in rows {
        if groups.last().map(|g| g.id != gid).unwrap_or(true) {
            groups.push(ChoiceGroup { id: gid.clone(), name: gname, picks: picks.max(1), options: vec![] });
        }
        groups.last_mut().unwrap().options.push(ChoiceOption { product_id: pid, name: pname, quantity: qty, unit, stock, price_delta });
    }
    Ok(groups)
}

/// Combo virtual: não tem estoque próprio, então vender N unidades do
/// combo precisa dar baixa de N * quantidade de cada componente — mesma
/// regra de packages/domain-logic/src/stock.ts::expandComboSale, só que
/// aplicada aqui no Rust porque é no PDV que a venda realmente acontece.
fn expand_combo_components(
    tx: &Transaction,
    combo_product_id: &str,
    combo_quantity_sold: f64,
    sale_id: &str,
    now: &str,
) -> Result<(), String> {
    let mut stmt = tx
        .prepare("SELECT component_product_id, quantity FROM combo_item WHERE combo_product_id = ?1")
        .map_err(|e| e.to_string())?;
    let components: Vec<(String, f64)> = stmt
        .query_map(params![combo_product_id], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    drop(stmt);

    for (component_product_id, quantity_per_combo) in components {
        insert_component_out(tx, &component_product_id, -(quantity_per_combo * combo_quantity_sold), sale_id, now)?;
    }

    Ok(())
}

fn insert_component_out(tx: &Transaction, component_product_id: &str, delta: f64, sale_id: &str, now: &str) -> Result<(), String> {
    {
        let movement_id = Uuid::now_v7();
        tx.execute(
            "INSERT INTO stock_movement (id, product_id, type, quantity, reference_type, reference_id, created_at_client)
             VALUES (?1, ?2, 'COMBO_COMPONENT_OUT', ?3, 'sale', ?4, ?5)",
            params![movement_id.to_string(), component_product_id, delta, sale_id, now],
        )
        .map_err(|e| e.to_string())?;

        enqueue(
            tx,
            &OutboxEvent {
                id: Uuid::now_v7(),
                aggregate_type: "stock_movement".to_string(),
                aggregate_id: movement_id,
                payload: json!({
                    "productId": component_product_id, "terminalId": null, "type": "COMBO_COMPONENT_OUT",
                    "quantity": delta, "referenceType": "sale", "referenceId": sale_id,
                    "reason": null, "createdAtClient": now,
                }),
                idempotency_key: format!("{movement_id}:0"),
            },
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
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

    // Fiado: se a venda tem cliente vinculado (inclui funcionário — vale de
    // produto, ver docs/ARCHITECTURE.md), pagamento "on_account" também
    // lança a cobrança no fiado dele, com baixa de estoque já garantida
    // pelo insert_sale_item normal da venda.
    if payment.method == "on_account" {
        let customer_id: Option<String> = tx
            .query_row("SELECT customer_id FROM sale WHERE id = ?1", params![sale_id], |r| r.get(0))
            .map_err(|e| e.to_string())?;

        if let Some(customer_id) = customer_id {
            let ledger_id = Uuid::now_v7();
            let now = now_iso();

            tx.execute(
                "INSERT INTO customer_ledger (id, customer_id, type, amount, reference_sale_id, created_at)
                 VALUES (?1, ?2, 'charge', ?3, ?4, ?5)",
                params![ledger_id.to_string(), customer_id, payment.amount, sale_id, now],
            )
            .map_err(|e| e.to_string())?;

            tx.execute(
                "UPDATE customer SET balance_cached = balance_cached + ?2 WHERE id = ?1",
                params![customer_id, payment.amount],
            )
            .map_err(|e| e.to_string())?;

            enqueue(
                tx,
                &OutboxEvent {
                    id: Uuid::now_v7(),
                    aggregate_type: "customer_ledger".to_string(),
                    aggregate_id: ledger_id,
                    payload: json!({
                        "customerId": customer_id, "type": "charge", "amount": payment.amount,
                        "referenceSaleId": sale_id, "createdAt": now,
                    }),
                    idempotency_key: format!("{ledger_id}:0"),
                },
            )
            .map_err(|e| e.to_string())?;
        }
    }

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
    if request.close_now {
        validate_payments(total, &request.payments, request.customer_id.as_deref())?;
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

fn ensure_open(tx: &Transaction, sale_id: &str) -> Result<(), String> {
    let status: String = tx
        .query_row("SELECT status FROM sale WHERE id = ?1", params![sale_id], |r| r.get(0))
        .map_err(|_| "Comanda não encontrada".to_string())?;
    if status != "open" {
        return Err("Essa comanda já foi fechada".to_string());
    }
    Ok(())
}

/// Adds another item to an existing open comanda.
#[tauri::command]
pub fn add_item_to_sale(state: State<AppState>, sale_id: String, item: CartItemInput) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_open(&tx, &sale_id)?;
    insert_sale_item(&tx, &sale_id, &item)?;
    tx.commit().map_err(|e| e.to_string())
}

/// Muda a quantidade de um produto numa comanda aberta (0 = tirar). O que já
/// foi lançado não é apagado (pode até já ter subido pra nuvem): entra uma
/// linha de acerto com a diferença — negativa devolve ao estoque, igual ao
/// lançamento normal ao contrário (inclusive os componentes de combo/dose).
#[tauri::command]
pub fn set_sale_item_quantity(
    state: State<AppState>,
    sale_id: String,
    product_id: String,
    choices: Option<String>,
    quantity: f64,
) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_open(&tx, &sale_id)?;
    set_quantity_in_tx(&tx, &sale_id, &product_id, choices.as_deref(), quantity)?;
    tx.commit().map_err(|e| e.to_string())
}

/// Exclui uma comanda lançada por engano: zera cada item (o estoque volta,
/// inclusive componentes de combo/dose) e marca a venda como cancelada — ela
/// some da lista de comandas e não entra nas vendas do painel.
#[tauri::command]
pub fn cancel_sale(state: State<AppState>, sale_id: String) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_open(&tx, &sale_id)?;
    cancel_in_tx(&tx, &sale_id)?;
    tx.commit().map_err(|e| e.to_string())
}

/// Gerente/dono exclui uma venda já finalizada (ex.: venda de treino): o
/// estoque volta e ela sai do caixa e do painel. Só do turno atual (o que já
/// foi conferido num fechamento não muda) e não no fiado (a cobrança já foi
/// pro cliente: ajusta no painel).
#[tauri::command]
pub fn cancel_closed_sale(state: State<AppState>, sale_id: String, user_id: String) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    cancel_closed_in_tx(&tx, &sale_id, &user_id)?;
    tx.commit().map_err(|e| e.to_string())
}

/// Admin/gerente/dono pelo nome do cargo (igual ao painel e ao App.tsx).
pub(crate) fn is_manager_role(role: Option<&str>) -> bool {
    let r = crate::db::normalize(role.unwrap_or(""));
    ["admin", "gerente", "dono", "propriet", "socio", "gestor"].iter().any(|k| r.contains(k))
}

fn cancel_closed_in_tx(tx: &Transaction, sale_id: &str, user_id: &str) -> Result<(), String> {
    let role: Option<String> = tx
        .query_row("SELECT role_name FROM app_user WHERE id = ?1 AND active = 1", params![user_id], |r| r.get(0))
        .map_err(|_| "Só gerente ou dono pode excluir venda.".to_string())?;
    if !is_manager_role(role.as_deref()) {
        return Err("Só gerente ou dono pode excluir venda.".to_string());
    }
    let (status, in_shift): (String, bool) = tx
        .query_row(
            "SELECT status, closed_at > COALESCE((SELECT MAX(period_end) FROM cash_closing), '1970-01-01T00:00:00.000Z')
             FROM sale WHERE id = ?1",
            params![sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Venda não encontrada".to_string())?;
    if status != "closed" {
        return Err("Essa venda não está finalizada.".to_string());
    }
    if !in_shift {
        return Err("Essa venda é de um caixa já fechado: não dá mais para excluir aqui.".to_string());
    }
    let fiado: bool = tx
        .query_row("SELECT EXISTS (SELECT 1 FROM sale_payment WHERE sale_id = ?1 AND method = 'on_account')", params![sale_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if fiado {
        return Err("Venda no fiado: a cobrança já foi para o cliente. Ajuste no painel, em Clientes.".to_string());
    }
    cancel_in_tx(tx, sale_id)
}

fn cancel_in_tx(tx: &Transaction, sale_id: &str) -> Result<(), String> {
    let products: Vec<(String, Option<String>)> = {
        let mut stmt = tx
            .prepare(
                "SELECT product_id, choices FROM sale_item WHERE sale_id = ?1
                 GROUP BY product_id, COALESCE(choices, '') HAVING ABS(SUM(quantity)) > 0.0000001",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![sale_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for (product_id, choices) in products {
        set_quantity_in_tx(tx, sale_id, &product_id, choices.as_deref(), 0.0)?;
    }
    tx.execute("UPDATE sale SET status = 'cancelled', closed_at = ?2 WHERE id = ?1", params![sale_id, now_iso()])
        .map_err(|e| e.to_string())?;
    requeue_sale_update(tx, sale_id)
}

fn set_quantity_in_tx(tx: &Transaction, sale_id: &str, product_id: &str, choices: Option<&str>, quantity: f64) -> Result<(), String> {
    if !quantity.is_finite() || quantity < 0.0 {
        return Err("Quantidade inválida".to_string());
    }
    // Mesma linha = mesmo produto e mesmas escolhas (copão de gelo coco ≠ de gelo melancia).
    let key = choices.unwrap_or("");
    let (current, discount, unit_price, label): (f64, f64, Option<f64>, Option<String>) = tx
        .query_row(
            "SELECT COALESCE(SUM(quantity), 0), COALESCE(SUM(discount), 0),
                    (SELECT unit_price FROM sale_item WHERE sale_id = ?1 AND product_id = ?2 AND COALESCE(choices, '') = ?3 AND quantity > 0 ORDER BY rowid DESC LIMIT 1),
                    (SELECT choices_label FROM sale_item WHERE sale_id = ?1 AND product_id = ?2 AND COALESCE(choices, '') = ?3 ORDER BY rowid DESC LIMIT 1)
             FROM sale_item WHERE sale_id = ?1 AND product_id = ?2 AND COALESCE(choices, '') = ?3",
            params![sale_id, product_id, key],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|e| e.to_string())?;
    let parsed: Option<Vec<ComboChoice>> = if key.is_empty() { None } else { serde_json::from_str(key).ok() };
    let unit_price = unit_price.ok_or("Esse produto não está na comanda")?;
    let delta = quantity - current;
    if delta.abs() < 1e-9 {
        return Ok(());
    }
    // Tirando tudo, devolve também o desconto que havia, pra linha somar zero.
    let discount = if quantity == 0.0 { -discount } else { 0.0 };
    insert_sale_item(
        tx,
        sale_id,
        &CartItemInput {
            product_id: product_id.to_string(),
            quantity: delta,
            unit_price,
            discount,
            choices: parsed,
            choices_label: label,
        },
    )?;
    Ok(())
}

/// Fechar sem pagamento (ou pagando menos) deixava o caixa sem saber como
/// o dinheiro entrou — diferença garantida no fechamento.
fn validate_payments(total: f64, payments: &[PaymentInput], customer_id: Option<&str>) -> Result<(), String> {
    let paid: f64 = payments.iter().map(|p| p.amount).sum();
    if paid + 0.005 < total {
        return Err(format!("Pagamento incompleto: faltam R$ {:.2}", total - paid));
    }
    if payments.iter().any(|p| p.method == "on_account") && customer_id.is_none() {
        return Err("Fiado precisa de um cliente selecionado".to_string());
    }
    Ok(())
}

/// Settles an open comanda: records the payment(s) — com forma/bandeira de
/// verdade, que é o que o fechamento de caixa confere — and closes the
/// sale. `customer_id` é o cliente do fiado quando um dos pagamentos é
/// "on_account" (sem ele a cobrança não entra no fiado do cliente).
#[tauri::command]
pub fn close_sale(
    state: State<AppState>,
    sale_id: String,
    payments: Vec<PaymentInput>,
    customer_id: Option<String>,
) -> Result<SaleSummary, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_open(&tx, &sale_id)?;

    let total: f64 = tx
        .query_row("SELECT COALESCE(SUM(total), 0) FROM sale_item WHERE sale_id = ?1", params![sale_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    validate_payments(total, &payments, customer_id.as_deref())?;

    let now = now_iso();
    tx.execute(
        "UPDATE sale SET status = 'closed', closed_at = ?2, customer_id = COALESCE(?3, customer_id) WHERE id = ?1",
        params![sale_id, now, customer_id],
    )
    .map_err(|e| e.to_string())?;

    for payment in &payments {
        insert_sale_payment(&tx, &sale_id, payment)?;
    }
    requeue_sale_update(&tx, &sale_id)?;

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
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = date('now', 'localtime')",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    Ok(TodaySummary { total, sales_count })
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SaleItemDetail {
    pub product_id: String,
    /// Chave das escolhas do copão/combo (None nos produtos comuns).
    pub choices: Option<String>,
    pub product_name: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub total: f64,
}

/// Itens já lançados numa venda (pra conferir a comanda antes de fechar).
#[tauri::command]
pub fn get_sale_items(state: State<AppState>, sale_id: String) -> Result<Vec<SaleItemDetail>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    sale_items(&conn, &sale_id)
}

fn sale_items(conn: &Connection, sale_id: &str) -> Result<Vec<SaleItemDetail>, String> {
    let mut stmt = conn
        .prepare(
            // Um produto por linha: tirar/diminuir item da comanda grava uma linha
            // de estorno (quantidade negativa), então soma tudo do mesmo produto.
            "SELECT si.product_id,
                    COALESCE(p.name, '(produto removido)') || COALESCE(' (' || MAX(si.choices_label) || ')', ''),
                    SUM(si.quantity),
                    (SELECT x.unit_price FROM sale_item x WHERE x.sale_id = si.sale_id AND x.product_id = si.product_id
                       AND COALESCE(x.choices, '') = COALESCE(si.choices, '') AND x.quantity > 0 ORDER BY x.rowid DESC LIMIT 1),
                    SUM(si.total), si.choices
             FROM sale_item si LEFT JOIN product p ON p.id = si.product_id
             WHERE si.sale_id = ?1
             GROUP BY si.product_id, COALESCE(si.choices, '')
             HAVING ABS(SUM(si.quantity)) > 0.0000001
             ORDER BY MIN(si.rowid)",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![sale_id], |r| {
            Ok(SaleItemDetail {
                product_id: r.get(0)?,
                product_name: r.get(1)?,
                quantity: r.get(2)?,
                unit_price: r.get::<_, Option<f64>>(3)?.unwrap_or(0.0),
                total: r.get(4)?,
                choices: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClosedSalePayment {
    pub method: String,
    pub card_brand: Option<String>,
    pub amount: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClosedSale {
    pub id: String,
    #[serde(rename = "type")]
    pub sale_type: String,
    pub tab_label: Option<String>,
    pub opened_at: String,
    pub closed_at: String,
    pub employee_name: Option<String>,
    pub customer_name: Option<String>,
    pub total: f64,
    pub payments: Vec<ClosedSalePayment>,
    pub items: Vec<SaleItemDetail>,
}

/// Vendas efetuadas (avulsas + comandas fechadas), mais recentes primeiro,
/// com forma de pagamento — pra conferir ao longo do dia se foi tudo
/// lançado certo. scope "shift" = desde o último fechamento de caixa (o
/// que o próximo fechamento vai conferir); "today" = dia local inteiro.
#[tauri::command]
pub fn list_closed_sales(state: State<AppState>, scope: String) -> Result<Vec<ClosedSale>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    list_closed_sales_in(&conn, &scope)
}

fn list_closed_sales_in(conn: &Connection, scope: &str) -> Result<Vec<ClosedSale>, String> {
    let filter = match scope {
        "shift" => "s.closed_at > COALESCE((SELECT MAX(period_end) FROM cash_closing), '1970-01-01T00:00:00.000Z')",
        "today" => "date(s.closed_at, 'localtime') = date('now', 'localtime')",
        other => return Err(format!("Período inválido: {other}")),
    };
    let sql = format!(
        "SELECT s.id, s.type, s.tab_label, s.opened_at, s.closed_at, u.name, c.name,
                COALESCE((SELECT SUM(total) FROM sale_item WHERE sale_id = s.id), 0)
         FROM sale s
         LEFT JOIN app_user u ON u.id = s.employee_id
         LEFT JOIN customer c ON c.id = s.customer_id
         WHERE s.status = 'closed' AND {filter}
         ORDER BY s.closed_at DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mut sales = stmt
        .query_map([], |r| {
            Ok(ClosedSale {
                id: r.get(0)?,
                sale_type: r.get(1)?,
                tab_label: r.get(2)?,
                opened_at: r.get(3)?,
                closed_at: r.get(4)?,
                employee_name: r.get(5)?,
                customer_name: r.get(6)?,
                total: r.get(7)?,
                payments: Vec::new(),
                items: Vec::new(),
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut pay_stmt = conn
        .prepare("SELECT method, card_brand, amount FROM sale_payment WHERE sale_id = ?1 ORDER BY rowid")
        .map_err(|e| e.to_string())?;
    for sale in &mut sales {
        sale.payments = pay_stmt
            .query_map(params![sale.id], |r| {
                Ok(ClosedSalePayment { method: r.get(0)?, card_brand: r.get(1)?, amount: r.get(2)? })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        sale.items = sale_items(conn, &sale.id)?;
    }
    Ok(sales)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payment(method: &str, amount: f64) -> PaymentInput {
        serde_json::from_value(json!({ "method": method, "amount": amount })).unwrap()
    }

    #[test]
    fn comanda_item_can_be_reduced_or_removed() {
        let mut conn = crate::db::open(std::path::PathBuf::from(":memory:")).unwrap();
        conn.execute_batch(
            "INSERT INTO product (id, name, cost_avg, price_sale, updated_at) VALUES ('boa', 'BOA 350ML', 3, 5, 'x');
             INSERT INTO sale (id, status, type, tab_label, opened_at) VALUES ('s', 'open', 'comanda', 'Mesa 1', 'x');",
        )
        .unwrap();
        let tx = conn.transaction().unwrap();
        let item = CartItemInput { product_id: "boa".into(), quantity: 3.0, unit_price: 5.0, discount: 0.0, choices: None, choices_label: None };
        insert_sale_item(&tx, "s", &item).unwrap();
        set_quantity_in_tx(&tx, "s", "boa", None, 1.0).unwrap();
        tx.commit().unwrap();
        let items = sale_items(&conn, "s").unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!((items[0].quantity, items[0].unit_price, items[0].total), (1.0, 5.0, 5.0));
        let stock: f64 = conn.query_row("SELECT SUM(quantity) FROM stock_movement WHERE product_id = 'boa'", [], |r| r.get(0)).unwrap();
        assert_eq!(stock, -1.0);

        let tx = conn.transaction().unwrap();
        set_quantity_in_tx(&tx, "s", "boa", None, 0.0).unwrap();
        tx.commit().unwrap();
        assert!(sale_items(&conn, "s").unwrap().is_empty());
        let total: f64 = conn.query_row("SELECT SUM(total) FROM sale_item WHERE sale_id = 's'", [], |r| r.get(0)).unwrap();
        assert_eq!(total, 0.0);

        // Excluir comanda: devolve tudo e marca cancelada.
        conn.execute("INSERT INTO sale (id, status, type, tab_label, opened_at) VALUES ('018f0000-0000-7000-8000-000000000001', 'open', 'comanda', 'Mesa 2', 'x')", []).unwrap();
        let tx = conn.transaction().unwrap();
        let sid = "018f0000-0000-7000-8000-000000000001";
        insert_sale_item(&tx, sid, &CartItemInput { product_id: "boa".into(), quantity: 2.0, unit_price: 5.0, discount: 0.0, choices: None, choices_label: None }).unwrap();
        cancel_in_tx(&tx, sid).unwrap();
        tx.commit().unwrap();
        let status: String = conn.query_row("SELECT status FROM sale WHERE id = ?1", [sid], |r| r.get(0)).unwrap();
        assert_eq!(status, "cancelled");
        let stock: f64 = conn.query_row("SELECT SUM(quantity) FROM stock_movement WHERE product_id = 'boa'", [], |r| r.get(0)).unwrap();
        assert_eq!(stock, 0.0);
    }

    #[test]
    fn closing_requires_full_payment_and_customer_for_fiado() {
        assert!(validate_payments(50.0, &[], None).is_err(), "sem pagamento não fecha");
        assert!(validate_payments(50.0, &[payment("pix", 30.0)], None).is_err());
        assert!(validate_payments(50.0, &[payment("pix", 30.0), payment("debit", 20.0)], None).is_ok());
        assert!(validate_payments(50.0, &[payment("on_account", 50.0)], None).is_err());
        assert!(validate_payments(50.0, &[payment("on_account", 50.0)], Some("c1")).is_ok());
    }

    #[test]
    fn closed_sales_list_brings_payments_and_respects_shift() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../db/schema.sql")).unwrap();
        conn.execute_batch(
            "INSERT INTO sale (id, status, type, tab_label, opened_at, closed_at) VALUES
               ('old', 'closed', 'avulsa', NULL, '2026-11-18T10:00:00.000Z', '2026-11-18T10:00:00.000Z'),
               ('new', 'closed', 'comanda', 'Mesa 4', '2026-11-18T12:00:00.000Z', '2026-11-18T13:00:00.000Z'),
               ('open', 'open', 'comanda', 'Mesa 5', '2026-11-18T12:00:00.000Z', NULL);
             INSERT INTO sale_payment (id, sale_id, method, amount) VALUES ('p1', 'new', 'pix', 30.0), ('p2', 'new', 'cash', 20.0);
             INSERT INTO cash_closing (id, period_start, period_end, created_at)
               VALUES ('c1', '1970-01-01T00:00:00.000Z', '2026-11-18T11:00:00.000Z', '2026-11-18T11:00:00.000Z');",
        )
        .unwrap();

        let shift = list_closed_sales_in(&conn, "shift").unwrap();
        assert_eq!(shift.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), vec!["new"]);
        assert_eq!(shift[0].tab_label.as_deref(), Some("Mesa 4"));
        assert_eq!(shift[0].payments.len(), 2);
        assert_eq!(shift[0].payments[0].method, "pix");
    }

    #[test]
    fn combo_choices_deduct_chosen_flavors_and_split_lines() {
        let mut conn = crate::db::open(std::path::PathBuf::from(":memory:")).unwrap();
        conn.execute_batch(
            "INSERT INTO product (id, name, cost_avg, price_sale, is_combo, updated_at) VALUES ('copao', 'COPAO DE GIN', 0, 30, 1, 'x');
             INSERT INTO product (id, name, cost_avg, price_sale, updated_at) VALUES ('copo', 'COPO', 0, 0, 'x'), ('coco', 'GELO COCO', 0, 0, 'x'), ('mel', 'GELO MELANCIA', 0, 0, 'x');
             INSERT INTO combo_item (id, combo_product_id, component_product_id, quantity) VALUES ('ci', 'copao', 'copo', 1);
             INSERT INTO combo_choice_group (id, combo_product_id, name, picks, sort) VALUES ('g', 'copao', 'Sabor do gelo', 1, 0);
             INSERT INTO combo_choice_option (group_id, product_id, quantity, sort) VALUES ('g', 'coco', 1, 0), ('g', 'mel', 1, 1);
             INSERT INTO sale (id, status, type, tab_label, opened_at) VALUES ('018f0000-0000-7000-8000-0000000000c0', 'open', 'comanda', 'Mesa 1', 'x');",
        )
        .unwrap();
        assert_eq!(combo_choices(&conn, "copao").unwrap()[0].options.len(), 2);
        let pick = |id: &str| Some(vec![ComboChoice { product_id: id.into(), name: None, qty: 1.0 }]);
        let tx = conn.transaction().unwrap();
        insert_sale_item(&tx, "018f0000-0000-7000-8000-0000000000c0", &CartItemInput { product_id: "copao".into(), quantity: 2.0, unit_price: 30.0, discount: 0.0, choices: pick("coco"), choices_label: Some("Gelo Coco".into()) }).unwrap();
        insert_sale_item(&tx, "018f0000-0000-7000-8000-0000000000c0", &CartItemInput { product_id: "copao".into(), quantity: 1.0, unit_price: 30.0, discount: 0.0, choices: pick("mel"), choices_label: Some("Gelo Melancia".into()) }).unwrap();
        tx.commit().unwrap();
        let stock_of = |c: &Connection, id: &str| -> f64 {
            c.query_row("SELECT COALESCE(SUM(quantity), 0) FROM stock_movement WHERE product_id = ?1", [id], |r| r.get(0)).unwrap()
        };
        assert_eq!((stock_of(&conn, "copo"), stock_of(&conn, "coco"), stock_of(&conn, "mel")), (-3.0, -2.0, -1.0));
        let items = sale_items(&conn, "018f0000-0000-7000-8000-0000000000c0").unwrap();
        assert_eq!(items.len(), 2, "sabores diferentes = linhas diferentes");
        assert_eq!(items[0].product_name, "COPAO DE GIN (Gelo Coco)");

        // Tirar 1 copão de coco devolve 1 gelo coco e 1 copo.
        let key = items[0].choices.clone();
        let tx = conn.transaction().unwrap();
        set_quantity_in_tx(&tx, "018f0000-0000-7000-8000-0000000000c0", "copao", key.as_deref(), 1.0).unwrap();
        tx.commit().unwrap();
        assert_eq!((stock_of(&conn, "copo"), stock_of(&conn, "coco"), stock_of(&conn, "mel")), (-2.0, -1.0, -1.0));

        let tx = conn.transaction().unwrap();
        cancel_in_tx(&tx, "018f0000-0000-7000-8000-0000000000c0").unwrap();
        tx.commit().unwrap();
        assert_eq!((stock_of(&conn, "copo"), stock_of(&conn, "coco"), stock_of(&conn, "mel")), (0.0, 0.0, 0.0));
    }

    #[test]
    fn manager_can_cancel_closed_sale_of_current_shift() {
        let mut conn = crate::db::open(std::path::PathBuf::from(":memory:")).unwrap();
        let sid = "018f0000-0000-7000-8000-0000000000d0";
        conn.execute_batch(&format!(
            "INSERT INTO product (id, name, cost_avg, price_sale, updated_at) VALUES ('boa', 'BOA', 3, 5, 'x');
             INSERT INTO app_user (id, name, role_name, active) VALUES ('ger', 'Patrick', 'Admin', 1), ('at', 'Ana', 'Atendente', 1);
             INSERT INTO sale (id, status, type, opened_at, closed_at) VALUES ('{sid}', 'closed', 'avulsa', '2099-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z');
             INSERT INTO sale_payment (id, sale_id, method, amount) VALUES ('p', '{sid}', 'cash', 10);"
        ))
        .unwrap();
        let tx = conn.transaction().unwrap();
        insert_sale_item(&tx, sid, &CartItemInput { product_id: "boa".into(), quantity: 2.0, unit_price: 5.0, discount: 0.0, choices: None, choices_label: None }).unwrap();
        tx.commit().unwrap();

        let tx = conn.transaction().unwrap();
        assert!(cancel_closed_in_tx(&tx, sid, "at").unwrap_err().contains("gerente"));
        cancel_closed_in_tx(&tx, sid, "ger").unwrap();
        tx.commit().unwrap();
        let status: String = conn.query_row("SELECT status FROM sale WHERE id = ?1", [sid], |r| r.get(0)).unwrap();
        assert_eq!(status, "cancelled");
        let stock: f64 = conn.query_row("SELECT SUM(quantity) FROM stock_movement WHERE product_id = 'boa'", [], |r| r.get(0)).unwrap();
        assert_eq!(stock, 0.0);
        assert!(list_closed_sales_in(&conn, "shift").unwrap().is_empty());
    }
}
