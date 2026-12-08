use chrono::{SecondsFormat, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::models::{CustomerSummary, Product};
use crate::AppState;

/// Preço com a promoção vigente agora aplicada, se houver uma — pega sempre
/// a mais recente quando há mais de uma ativa pro mesmo produto. Cai pro
/// p.price_sale normal quando não há promoção (ou ela já venceu/não começou).
const PRICE_WITH_PROMOTION_SQL: &str = "
  COALESCE(
    (SELECT CASE pr.discount_type
       WHEN 'percent' THEN p.price_sale * (1 - pr.discount_value / 100.0)
       WHEN 'final_price' THEN pr.discount_value
       ELSE MAX(p.price_sale - pr.discount_value, 0)
     END
     FROM promotion pr
     WHERE pr.product_id = p.id AND pr.starts_at <= ?NOW AND (pr.ends_at IS NULL OR pr.ends_at >= ?NOW)
     ORDER BY pr.starts_at DESC
     LIMIT 1),
    p.price_sale
  )
";

/// Estoque mostrado no PDV: o que a nuvem disse no último pull (já com contagens,
/// compras e vendas de outros caixas) mais as movimentações deste caixa que ainda
/// não subiram. Sem número da nuvem (servidor antigo), soma o ledger local inteiro.
pub(crate) const STOCK_QTY_SQL: &str = "
  CASE WHEN p.stock_server IS NULL
    THEN COALESCE((SELECT SUM(quantity) FROM stock_movement WHERE product_id = p.id), 0)
    ELSE p.stock_server + COALESCE((
      SELECT SUM(sm.quantity) FROM stock_movement sm
      JOIN outbox_event o ON o.aggregate_type = 'stock_movement' AND o.aggregate_id = sm.id
      WHERE sm.product_id = p.id AND o.sync_status <> 'synced'), 0)
  END
";

fn now_param() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Matches first by exact barcode (what the USB/HID scanner sends), then
/// falls back to a name search — a single input field in the UI serves
/// both the scanner and manual typing.
#[tauri::command]
pub fn search_products(
    state: State<AppState>,
    query: String,
    include_hidden: Option<bool>,
) -> Result<Vec<Product>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_param();

    let sql = format!(
        "SELECT p.id, p.sku, p.name, p.unit, p.cost_avg, {} AS price_sale, p.is_combo,
                {} AS stock_qty
         FROM product p
         WHERE p.active = 1 AND (?3 = 1 OR p.pdv_hidden = 0) AND (
           p.id IN (SELECT product_id FROM product_barcode WHERE barcode = ?1)
           OR words_match(p.name, ?1)
           OR p.sku LIKE '%' || ?1 || '%'
         )
         ORDER BY p.name
         LIMIT 50",
        PRICE_WITH_PROMOTION_SQL.replace("?NOW", "?2"),
        STOCK_QTY_SQL
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![query, now, include_hidden.unwrap_or(false) as i64], |row| {
            Ok(Product {
                id: row.get(0)?,
                sku: row.get(1)?,
                name: row.get(2)?,
                unit: row.get(3)?,
                cost_avg: row.get(4)?,
                price_sale: row.get(5)?,
                is_combo: row.get::<_, i64>(6)? != 0,
                stock_qty: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Busca de cliente/funcionário pro seletor do pagamento "Fiado" — mesmo
/// cadastro serve pros dois casos, o funcionário só tem employee_user_id
/// preenchido (ver docs/ARCHITECTURE.md "consumo de funcionário").
#[tauri::command]
pub fn search_customers(state: State<AppState>, query: String) -> Result<Vec<CustomerSummary>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, balance_cached, employee_user_id FROM customer
             WHERE words_match(name, ?1)
             ORDER BY employee_user_id IS NOT NULL DESC, name
             LIMIT 30",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![query], |row| {
            Ok(CustomerSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                balance_cached: row.get(2)?,
                employee_user_id: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;

    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Grade de produtos rápidos (toque direto, sem precisar digitar/bipar) —
/// pensada pros itens mais vendidos de uma adega, onde boa parte da venda
/// não tem código de barras à mão (ex. copo avulso) ou o cliente só aponta.
/// Grade ordenada pelos mais vendidos de verdade (soma de SALE_OUT no
/// ledger), não por ordem alfabética — produto sem venda nenhuma ainda fica
/// no fim, mas continua aparecendo (senão a grade começaria vazia).
#[tauri::command]
pub fn list_quick_products(state: State<AppState>) -> Result<Vec<Product>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_param();

    let sql = format!(
        "SELECT p.id, p.sku, p.name, p.unit, p.cost_avg, {} AS price_sale, p.is_combo,
                {} AS stock_qty
         FROM product p
         LEFT JOIN (
           SELECT product_id, SUM(-quantity) AS sold
           FROM stock_movement WHERE type = 'SALE_OUT'
           GROUP BY product_id
         ) sales ON sales.product_id = p.id
         WHERE p.active = 1 AND p.pdv_hidden = 0
         ORDER BY COALESCE(sales.sold, 0) DESC, p.name
         LIMIT 60",
        PRICE_WITH_PROMOTION_SQL.replace("?NOW", "?1"),
        STOCK_QTY_SQL
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![now], |row| {
            Ok(Product {
                id: row.get(0)?,
                sku: row.get(1)?,
                name: row.get(2)?,
                unit: row.get(3)?,
                cost_avg: row.get(4)?,
                price_sale: row.get(5)?,
                is_combo: row.get::<_, i64>(6)? != 0,
                stock_qty: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AcquirerFeeInfo {
    pub acquirer_id: String,
    pub fee_percent: f64,
}

/// Taxa vigente agora pra essa forma+bandeira — usada no PDV pra já snapshotar
/// bruto/líquido/taxa no pagamento, sem o atendente ter que calcular nada.
/// Se houver mais de um adquirente cadastrado, pega a regra mais recente
/// (sem distinguir qual terminal usa qual adquirente — cenário raro pra loja pequena).
#[tauri::command]
pub fn get_acquirer_fee(
    state: State<AppState>,
    method: String,
    card_brand: Option<String>,
) -> Result<Option<AcquirerFeeInfo>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let payment_method = match method.as_str() {
        "debit" => "debit",
        "credit" => "credit_1x",
        "pix" => "pix",
        _ => return Ok(None),
    };
    let now = now_param();

    let mut stmt = conn
        .prepare(
            "SELECT acquirer_id, fee_percent FROM acquirer_fee_rule
             WHERE payment_method = ?1 AND card_brand IS ?2 AND valid_from <= ?3
             ORDER BY valid_from DESC
             LIMIT 1",
        )
        .map_err(|e| e.to_string())?;

    stmt.query_row(params![payment_method, card_brand, now], |row| {
        Ok(AcquirerFeeInfo { acquirer_id: row.get(0)?, fee_percent: row.get(1)? })
    })
    .optional()
    .map_err(|e| e.to_string())
}
