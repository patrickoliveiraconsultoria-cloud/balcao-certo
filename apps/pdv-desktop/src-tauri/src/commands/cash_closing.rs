use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};
use tauri::State;
use uuid::Uuid;

use crate::models::{
    CashClosingLineResult, CashLine, CashSummary, CloseRegisterInput, CloseRegisterResult,
};
use crate::AppState;

/// Início do período a conferir: logo após o fim do último fechamento
/// deste caixa, ou "desde sempre" (épico) se nunca fechou — cada
/// fechamento consome exatamente as vendas ainda não conferidas.
fn period_start(conn: &Connection) -> Result<String, String> {
    conn.query_row(
        "SELECT period_end FROM cash_closing ORDER BY period_end DESC LIMIT 1",
        [],
        |row| row.get(0),
    )
    .or_else(|e| {
        if matches!(e, rusqlite::Error::QueryReturnedNoRows) {
            Ok("1970-01-01T00:00:00.000Z".to_string())
        } else {
            Err(e)
        }
    })
    .map_err(|e| e.to_string())
}

fn expected_lines(conn: &Connection, since: &str, until: &str) -> Result<Vec<CashLine>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT sp.method, sp.card_brand, SUM(sp.amount) AS total
             FROM sale_payment sp
             JOIN sale s ON s.id = sp.sale_id
             WHERE s.status = 'closed' AND s.closed_at > ?1 AND s.closed_at <= ?2
             GROUP BY sp.method, sp.card_brand
             ORDER BY sp.method, sp.card_brand",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![since, until], |row| {
            Ok(CashLine {
                method: row.get(0)?,
                card_brand: row.get(1)?,
                expected_amount: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;

    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// O que o sistema espera encontrar no caixa, desde o último fechamento —
/// base pra conferência antes de efetivamente fechar (get_cash_summary não
/// grava nada, só mostra).
#[tauri::command]
pub fn get_cash_summary(state: State<AppState>) -> Result<CashSummary, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let since = period_start(&conn)?;
    let until = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let lines = expected_lines(&conn, &since, &until)?;
    Ok(CashSummary { period_start: since, period_end: until, lines })
}

/// Fecha o caixa de verdade: compara o contado informado com o esperado
/// (recalculado no mesmo período, pra não haver corrida com uma venda
/// feita entre a conferência e o fechamento) e grava o resultado —
/// zerando o período pro próximo fechamento começar do zero.
#[tauri::command]
pub fn close_register(state: State<AppState>, input: CloseRegisterInput) -> Result<CloseRegisterResult, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let since = period_start(&tx)?;
    let until = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let expected = expected_lines(&tx, &since, &until)?;

    let find_counted = |method: &str, brand: Option<&str>| -> f64 {
        input
            .lines
            .iter()
            .find(|l| l.method == method && l.card_brand.as_deref() == brand)
            .map(|l| l.counted_amount)
            .unwrap_or(0.0)
    };

    // Cobre tanto as linhas esperadas quanto formas que o caixa contou mas
    // o sistema não esperava nada (ex.: sobrou dinheiro de um troco errado).
    let mut keys: Vec<(String, Option<String>)> = expected
        .iter()
        .map(|l| (l.method.clone(), l.card_brand.clone()))
        .collect();
    for l in &input.lines {
        let key = (l.method.clone(), l.card_brand.clone());
        if !keys.contains(&key) {
            keys.push(key);
        }
    }

    let closing_id = Uuid::now_v7().to_string();
    tx.execute(
        "INSERT INTO cash_closing (id, period_start, period_end, employee_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![closing_id, since, until, input.employee_id, until],
    )
    .map_err(|e| e.to_string())?;

    let mut result_lines = Vec::new();
    for (method, brand) in keys {
        let expected_amount = expected
            .iter()
            .find(|l| l.method == method && l.card_brand == brand)
            .map(|l| l.expected_amount)
            .unwrap_or(0.0);
        let counted_amount = find_counted(&method, brand.as_deref());
        let difference = counted_amount - expected_amount;

        tx.execute(
            "INSERT INTO cash_closing_line (id, cash_closing_id, method, card_brand, expected_amount, counted_amount, difference)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![Uuid::now_v7().to_string(), closing_id, method, brand, expected_amount, counted_amount, difference],
        )
        .map_err(|e| e.to_string())?;

        result_lines.push(CashClosingLineResult {
            method,
            card_brand: brand,
            expected_amount,
            counted_amount,
            difference,
        });
    }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(CloseRegisterResult { id: closing_id, period_start: since, period_end: until, lines: result_lines })
}
