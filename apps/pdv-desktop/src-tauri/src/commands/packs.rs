//! "Abrir" no caixa: o operador abriu um maço/pacote/garrafa na prateleira.
//! Sai 1 do fechado e entram os soltos (ou os ml da garrafa). Mesma regra do
//! servidor (apps/backend/src/packs/packs.service.ts `open`): quando o solto é
//! uma garrafa aberta (produto interno, pdv_hidden), o que o sistema ainda
//! achava que sobrava na garrafa anterior vira OPEN_DIFF — é o número que o
//! relatório "As garrafas estão rendendo?" do painel mostra.

use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::json;
use tauri::State;
use uuid::Uuid;

use crate::commands::catalog::STOCK_QTY_SQL;
use crate::sync::outbox_worker::{enqueue, OutboxEvent};
use crate::AppState;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenablePack {
    pub product_id: String,
    pub name: String,
    pub stock_qty: f64,
    pub child_id: String,
    pub child_name: String,
    pub child_qty: f64,
    pub child_stock: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenNeeded {
    pub child_name: String,
    pub needed: f64,
    pub available: f64,
    pub sources: Vec<OpenablePack>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenResult {
    pub product_name: String,
    pub child_name: String,
    pub added: f64,
    pub leftover_before: Option<f64>,
}

fn stock_of(conn: &Connection, product_id: &str) -> Result<f64, String> {
    conn.query_row(
        &format!("SELECT {STOCK_QTY_SQL} FROM product p WHERE p.id = ?1"),
        params![product_id],
        |row| row.get::<_, Option<f64>>(0),
    )
    .optional()
    .map_err(|e| e.to_string())
    .map(|v| v.flatten().unwrap_or(0.0))
}

/// Fechados ativos que viram algo ao abrir; `child` filtra pelos que viram aquele produto.
fn openable(conn: &Connection, child: Option<&str>) -> Result<Vec<OpenablePack>, String> {
    let sql = format!(
        "SELECT p.id, p.name, {STOCK_QTY_SQL} AS stock, c.id, c.name, p.pack_child_qty
         FROM product p JOIN product c ON c.id = p.pack_child_product_id
         WHERE p.active = 1 AND p.pack_child_qty > 0 AND (?1 IS NULL OR c.id = ?1)
         ORDER BY p.name"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows: Vec<(String, String, f64, String, String, f64)> = stmt
        .query_map(params![child], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get::<_, Option<f64>>(2)?.unwrap_or(0.0),
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    drop(stmt);

    rows.into_iter()
        .map(|(product_id, name, stock_qty, child_id, child_name, child_qty)| {
            let child_stock = stock_of(conn, &child_id)?;
            Ok(OpenablePack { product_id, name, stock_qty, child_id, child_name, child_qty, child_stock })
        })
        .collect()
}

#[tauri::command]
pub fn list_openable(state: State<AppState>) -> Result<Vec<OpenablePack>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    openable(&conn, None)
}

/// Antes de lançar `quantity` (total no carrinho) de um produto: falta solto
/// (ou ml na garrafa aberta, no caso de dose) e existe fechado para abrir?
#[tauri::command]
pub fn open_needed(
    state: State<AppState>,
    product_id: String,
    quantity: f64,
    choices: Option<Vec<crate::models::ComboChoice>>,
) -> Result<Vec<OpenNeeded>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    open_needed_impl(&conn, &product_id, quantity, choices.as_deref().unwrap_or(&[]))
}

fn open_needed_impl(
    conn: &Connection,
    product_id: &str,
    quantity: f64,
    choices: &[crate::models::ComboChoice],
) -> Result<Vec<OpenNeeded>, String> {
    let is_combo: bool = conn
        .query_row("SELECT is_combo FROM product WHERE id = ?1", params![product_id], |r| r.get::<_, i64>(0))
        .optional()
        .map_err(|e| e.to_string())?
        .map(|v| v != 0)
        .unwrap_or(false);

    let mut needs: Vec<(String, f64)> = if is_combo {
        let mut stmt = conn
            .prepare("SELECT component_product_id, quantity FROM combo_item WHERE combo_product_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![product_id], |row| Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)? * quantity)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    } else {
        vec![(product_id.to_string(), quantity)]
    };
    // Copão: o gin/energético escolhido também sai da garrafa aberta.
    for c in choices {
        match needs.iter_mut().find(|(id, _)| *id == c.product_id) {
            Some((_, q)) => *q += c.qty * quantity,
            None => needs.push((c.product_id.clone(), c.qty * quantity)),
        }
    }

    let mut out = Vec::new();
    for (child_id, needed) in needs {
        let available = stock_of(conn, &child_id)?;
        if available + 1e-9 >= needed {
            continue;
        }
        let sources = openable(conn, Some(&child_id))?;
        if sources.is_empty() {
            continue;
        }
        let child_name = sources[0].child_name.clone();
        out.push(OpenNeeded { child_name, needed, available, sources });
    }
    Ok(out)
}

#[tauri::command]
pub fn open_package(state: State<AppState>, product_id: String, employee_name: Option<String>) -> Result<OpenResult, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    open_impl(&mut conn, &product_id, employee_name.as_deref())
}

fn open_impl(conn: &mut Connection, product_id: &str, employee_name: Option<&str>) -> Result<OpenResult, String> {

    let (product_name, child_id, child_qty): (String, Option<String>, Option<f64>) = conn
        .query_row(
            "SELECT name, pack_child_product_id, pack_child_qty FROM product WHERE id = ?1",
            params![product_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("Produto não encontrado")?;
    let (child_id, child_qty) = match (child_id, child_qty) {
        (Some(c), Some(q)) if q > 0.0 => (c, q),
        _ => return Err(format!("\"{product_name}\" não tem configurado o que vira ao abrir (painel → Abrir e doses).")),
    };
    let child_name: String = conn
        .query_row("SELECT name FROM product WHERE id = ?1", params![child_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let leftover = stock_of(conn, &child_id)?;

    let reason = match employee_name.map(str::trim) {
        Some(n) if !n.is_empty() => format!("Aberto por {n} no caixa"),
        _ => "Aberto no caixa".to_string(),
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut moves: Vec<(&str, &str, f64)> = vec![(product_id, "OPEN_OUT", -1.0)];
    // Abriu um novo = o anterior acabou: o que o sistema ainda achava que
    // sobrava (ou faltava) é zerado e registrado como diferença. Assim
    // seda/garrafa que não dá pra contar "recomeça do zero" a cada abertura.
    if leftover.abs() > 1e-9 {
        moves.push((child_id.as_str(), "OPEN_DIFF", -leftover));
    }
    moves.push((child_id.as_str(), "OPEN_IN", child_qty));

    for (pid, kind, qty) in moves {
        let movement_id = Uuid::now_v7();
        tx.execute(
            "INSERT INTO stock_movement (id, product_id, type, quantity, reference_type, reference_id, reason, created_at_client)
             VALUES (?1, ?2, ?3, ?4, 'open', ?5, ?6, ?7)",
            params![movement_id.to_string(), pid, kind, qty, product_id, reason, now],
        )
        .map_err(|e| e.to_string())?;
        enqueue(
            &tx,
            &OutboxEvent {
                id: Uuid::now_v7(),
                aggregate_type: "stock_movement".to_string(),
                aggregate_id: movement_id,
                payload: json!({
                    "productId": pid, "terminalId": null, "type": kind, "quantity": qty,
                    "referenceType": "open", "referenceId": product_id, "reason": reason, "createdAtClient": now,
                }),
                idempotency_key: format!("{movement_id}:0"),
            },
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;

    Ok(OpenResult {
        product_name,
        child_name,
        added: child_qty,
        leftover_before: Some(leftover),
    })
}

/// "Ainda tenho aberto": o sistema dizia que acabou (ou que tinha outro
/// número), mas na prateleira ainda tem. Acerta o estoque do solto/garrafa
/// aberta para o que o operador informou e registra a conferência — o painel
/// mostra essas diferenças em "Conferências no caixa" para investigar.
#[tauri::command]
pub fn report_open_count(
    state: State<AppState>,
    product_id: String,
    quantity: f64,
    employee_name: Option<String>,
) -> Result<f64, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    report_count_impl(&mut conn, &product_id, quantity, employee_name.as_deref())
}

fn report_count_impl(conn: &mut Connection, product_id: &str, quantity: f64, employee_name: Option<&str>) -> Result<f64, String> {
    if !quantity.is_finite() || quantity < 0.0 {
        return Err("Quantidade inválida".to_string());
    }
    let system = stock_of(conn, product_id)?;
    let delta = quantity - system;
    if delta.abs() < 1e-9 {
        return Ok(0.0);
    }
    let who = employee_name.map(str::trim).filter(|n| !n.is_empty()).unwrap_or("caixa");
    let fmt = |v: f64| if v.fract() == 0.0 { format!("{v:.0}") } else { format!("{v:.1}") };
    let reason = format!("Conferido no caixa por {who}: sistema dizia {}, tinha {}", fmt(system), fmt(quantity));
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let kind = if delta > 0.0 { "ADJUSTMENT_IN" } else { "ADJUSTMENT_OUT" };
    let movement_id = Uuid::now_v7();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO stock_movement (id, product_id, type, quantity, reference_type, reference_id, reason, created_at_client)
         VALUES (?1, ?2, ?3, ?4, 'pdv_check', NULL, ?5, ?6)",
        params![movement_id.to_string(), product_id, kind, delta, reason, now],
    )
    .map_err(|e| e.to_string())?;
    enqueue(
        &tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "stock_movement".to_string(),
            aggregate_id: movement_id,
            payload: json!({
                "productId": product_id, "terminalId": null, "type": kind, "quantity": delta,
                "referenceType": "pdv_check", "referenceId": null, "reason": reason, "createdAtClient": now,
            }),
            idempotency_key: format!("{movement_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(delta)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = crate::db::open(std::path::PathBuf::from(":memory:")).unwrap();
        for (id, name, child, qty, hidden, combo) in [
            ("box", "EIGHT BOX", Some("solto"), Some(20.0), 0, 0),
            ("solto", "EIGHT SOLTO", None, None, 0, 0),
            ("old", "OLD STAR 1L", Some("aberta"), Some(1000.0), 0, 0),
            ("aberta", "OLD STAR 1L — ABERTA (ml)", None, None, 1, 0),
            ("dose", "DOSE OLD STAR 125ML", None, None, 0, 1),
        ] {
            conn.execute(
                "INSERT INTO product (id, sku, name, unit, cost_last, cost_avg, price_sale, stock_min, is_combo, active, version, updated_at, pack_child_product_id, pack_child_qty, pdv_hidden, stock_server)
                 VALUES (?1, NULL, ?2, 'un', 0, 0, 10, 0, ?6, 1, 1, '2026-01-01', ?3, ?4, ?5, NULL)",
                params![id, name, child, qty, hidden, combo],
            )
            .unwrap();
        }
        conn.execute("INSERT INTO combo_item (id, combo_product_id, component_product_id, quantity) VALUES ('ci', 'dose', 'aberta', 125)", []).unwrap();
        conn
    }

    #[test]
    fn copao_pede_abrir_garrafa_escolhida() {
        let conn = db();
        // Copão sem itens fixos: o gin escolhido (150 ml da garrafa aberta, que está em 0) pede abrir.
        conn.execute("UPDATE product SET is_combo = 1 WHERE id = 'box'", []).unwrap();
        let gin = crate::models::ComboChoice { product_id: "aberta".into(), name: None, qty: 150.0 };
        let need = open_needed_impl(&conn, "box", 1.0, &[gin]).unwrap();
        assert_eq!(need.len(), 1);
        assert_eq!(need[0].needed, 150.0);
        assert_eq!(need[0].sources[0].product_id, "old");
    }

    #[test]
    fn abrir_maco_e_garrafa() {
        let mut conn = db();
        // Sem solto: vender 2 soltos sugere abrir o maço; dose sugere abrir a garrafa.
        let need = open_needed_impl(&conn, "solto", 2.0, &[]).unwrap();
        assert_eq!(need.len(), 1);
        assert_eq!(need[0].sources[0].product_id, "box");
        assert_eq!(open_needed_impl(&conn, "dose", 1.0, &[]).unwrap()[0].sources[0].product_id, "old");

        let r = open_impl(&mut conn, "box", Some("Ana")).unwrap();
        assert_eq!(r.added, 20.0);
        assert_eq!(r.leftover_before, Some(0.0));
        assert_eq!(stock_of(&conn, "solto").unwrap(), 20.0);
        assert_eq!(stock_of(&conn, "box").unwrap(), -1.0);
        assert!(open_needed_impl(&conn, "solto", 2.0, &[]).unwrap().is_empty());

        // Garrafa: abre, "vende" 875 ml, abre outra → sobra de 125 ml vira OPEN_DIFF.
        open_impl(&mut conn, "old", None).unwrap();
        assert!(open_needed_impl(&conn, "dose", 1.0, &[]).unwrap().is_empty());
        conn.execute(
            "INSERT INTO stock_movement (id, product_id, type, quantity, created_at_client) VALUES ('v', 'aberta', 'COMBO_COMPONENT_OUT', -875, '2026-01-01')",
            [],
        )
        .unwrap();
        let r = open_impl(&mut conn, "old", None).unwrap();
        assert_eq!(r.leftover_before, Some(125.0));
        assert_eq!(stock_of(&conn, "aberta").unwrap(), 1000.0);
        let events: i64 = conn.query_row("SELECT COUNT(*) FROM outbox_event", [], |r| r.get(0)).unwrap();
        assert_eq!(events, 2 + 2 + 3);

        // Conferência: sistema diz 20 soltos, operador vê 5.
        assert_eq!(report_count_impl(&mut conn, "solto", 5.0, Some("Ana")).unwrap(), -15.0);
        assert_eq!(stock_of(&conn, "solto").unwrap(), 5.0);
    }
}
