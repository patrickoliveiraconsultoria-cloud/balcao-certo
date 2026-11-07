use rusqlite::params;
use tauri::State;

use crate::models::Product;
use crate::AppState;

/// Matches first by exact barcode (what the USB/HID scanner sends), then
/// falls back to a name search — a single input field in the UI serves
/// both the scanner and manual typing.
#[tauri::command]
pub fn search_products(state: State<AppState>, query: String) -> Result<Vec<Product>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.sku, p.name, p.unit, p.cost_avg, p.price_sale, p.is_combo,
                    COALESCE((SELECT SUM(quantity) FROM stock_movement WHERE product_id = p.id), 0) AS stock_qty
             FROM product p
             WHERE p.active = 1 AND (
               p.id IN (SELECT product_id FROM product_barcode WHERE barcode = ?1)
               OR p.name LIKE '%' || ?1 || '%'
               OR p.sku LIKE '%' || ?1 || '%'
             )
             ORDER BY p.name
             LIMIT 50",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![query], |row| {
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

/// Grade de produtos rápidos (toque direto, sem precisar digitar/bipar) —
/// pensada pros itens mais vendidos de uma adega, onde boa parte da venda
/// não tem código de barras à mão (ex. copo avulso) ou o cliente só aponta.
#[tauri::command]
pub fn list_quick_products(state: State<AppState>) -> Result<Vec<Product>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.sku, p.name, p.unit, p.cost_avg, p.price_sale, p.is_combo,
                    COALESCE((SELECT SUM(quantity) FROM stock_movement WHERE product_id = p.id), 0) AS stock_qty
             FROM product p
             WHERE p.active = 1
             ORDER BY p.name
             LIMIT 60",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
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
