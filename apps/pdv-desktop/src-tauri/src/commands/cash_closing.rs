use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde_json::json;
use tauri::State;
use uuid::Uuid;

use crate::models::{
    CashBreakdown, CashClosingLineResult, CashLine, CashMovementRow, CashOpening, CashSessionState, CashSummary,
    CloseRegisterInput, CloseRegisterResult, CreateCashMovementInput, MoneyAccountOption, OpenRegisterInput,
};
use crate::sync::outbox_worker::{enqueue, OutboxEvent};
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

/// Turno aberto = a abertura mais recente que nenhum fechamento consumiu.
fn open_session(conn: &Connection) -> Result<Option<CashOpening>, String> {
    conn.query_row(
        "SELECT o.id, o.employee_id, u.name, o.amount, o.opened_at
         FROM cash_opening o
         LEFT JOIN app_user u ON u.id = o.employee_id
         WHERE NOT EXISTS (SELECT 1 FROM cash_closing c WHERE c.opening_id = o.id)
         ORDER BY o.opened_at DESC LIMIT 1",
        [],
        |row| {
            Ok(CashOpening {
                id: row.get(0)?,
                employee_id: row.get(1)?,
                employee_name: row.get(2)?,
                amount: row.get(3)?,
                opened_at: row.get(4)?,
            })
        },
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
    .map_err(|e| e.to_string())
}

/// Dinheiro contado no último fechamento — é o que ficou na gaveta, então
/// vira a sugestão de valor da próxima abertura (editável pelo atendente).
fn last_counted_cash(conn: &Connection) -> Result<Option<f64>, String> {
    conn.query_row(
        "SELECT l.counted_amount FROM cash_closing c
         JOIN cash_closing_line l ON l.cash_closing_id = c.id AND l.method = 'cash' AND l.card_brand IS NULL
         ORDER BY c.period_end DESC LIMIT 1",
        [],
        |row| row.get(0),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(other),
    })
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_cash_session(state: State<AppState>) -> Result<CashSessionState, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    Ok(CashSessionState { open: open_session(&conn)?, suggested_amount: last_counted_cash(&conn)? })
}

/// Abre o turno com o troco inicial. Só um turno aberto por vez neste
/// caixa — trocar de funcionário no meio do turno não reabre, só o
/// fechamento encerra.
#[tauri::command]
pub fn open_register(state: State<AppState>, input: OpenRegisterInput) -> Result<CashOpening, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let opening = open_register_in(&tx, &input)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(opening)
}

pub(crate) fn open_register_in(tx: &Connection, input: &OpenRegisterInput) -> Result<CashOpening, String> {
    if !input.amount.is_finite() || input.amount < 0.0 {
        return Err("Valor de abertura inválido".to_string());
    }
    if let Some(existing) = open_session(tx)? {
        return Ok(existing);
    }

    let suggested = last_counted_cash(tx)?;
    let id = Uuid::now_v7();
    let id_str = id.to_string();
    let opened_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);

    tx.execute(
        "INSERT INTO cash_opening (id, employee_id, amount, suggested_amount, opened_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id_str, input.employee_id, input.amount, suggested, opened_at],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "cash_opening".to_string(),
            aggregate_id: id,
            payload: json!({
                "employeeId": input.employee_id,
                "amount": input.amount,
                "suggestedAmount": suggested,
                "openedAt": opened_at,
                "handoverAccountId": input.handover_account_id,
            }),
            idempotency_key: format!("{id_str}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    Ok(open_session(tx)?.ok_or("Falha ao abrir o caixa")?)
}

/// Contas financeiras sincronizadas do painel, dono primeiro (é o padrão).
#[tauri::command]
pub fn list_money_accounts(state: State<AppState>) -> Result<Vec<MoneyAccountOption>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    list_money_accounts_in(&conn)
}

pub(crate) fn list_money_accounts_in(conn: &Connection) -> Result<Vec<MoneyAccountOption>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, kind FROM money_account
             ORDER BY CASE kind WHEN 'owner' THEN 0 WHEN 'safe' THEN 1 WHEN 'bank' THEN 2 ELSE 3 END, name",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(MoneyAccountOption { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)? }))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Aporte entra como esperado a mais, retirada como esperado a menos — o
/// dinheiro que devia estar na gaveta reflete os dois tanto quanto reflete
/// as vendas em espécie.
fn cash_movement_net(conn: &Connection, since: &str, until: &str) -> Result<f64, String> {
    conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount WHEN type = 'withdrawal' THEN -amount ELSE 0 END), 0)
         FROM cash_movement
         WHERE created_at > ?1 AND created_at <= ?2",
        params![since, until],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}

/// `opening_amount` (troco inicial do turno) soma na linha "cash" junto
/// com aportes/retiradas — sem isso todo fechamento acusava "sobra" igual
/// ao troco deixado na gaveta.
fn expected_lines(conn: &Connection, since: &str, until: &str, opening_amount: f64) -> Result<Vec<CashLine>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT sp.method, sp.card_brand, SUM(sp.amount) AS total
             FROM sale_payment sp
             JOIN sale s ON s.id = sp.sale_id
             WHERE s.status = 'closed' AND s.closed_at > ?1 AND s.closed_at <= ?2
               AND sp.method <> 'on_account' -- fiado não entra no caixa físico: fica só informativo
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

    let mut lines = rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;

    let movement_net = cash_movement_net(conn, since, until)? + opening_amount;
    if movement_net != 0.0 {
        match lines.iter_mut().find(|l| l.method == "cash" && l.card_brand.is_none()) {
            Some(cash_line) => cash_line.expected_amount += movement_net,
            None => lines.push(CashLine { method: "cash".to_string(), card_brand: None, expected_amount: movement_net }),
        }
    }

    Ok(lines)
}

/// Aportes/retiradas do turno, um por um — o atendente confere na tela de
/// fechamento se cada um foi lançado certo antes de fechar.
fn shift_movements(conn: &Connection, since: &str, until: &str) -> Result<Vec<CashMovementRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT m.type, m.amount, m.description, m.created_at, u.name
             FROM cash_movement m LEFT JOIN app_user u ON u.id = m.employee_id
             WHERE m.created_at > ?1 AND m.created_at <= ?2
             ORDER BY m.created_at",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![since, until], |r| {
            Ok(CashMovementRow {
                movement_type: r.get(0)?,
                amount: r.get(1)?,
                description: r.get(2)?,
                created_at: r.get(3)?,
                employee_name: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

fn sum_payments(conn: &Connection, since: &str, until: &str, method: &str) -> Result<f64, String> {
    conn.query_row(
        "SELECT COALESCE(SUM(sp.amount), 0) FROM sale_payment sp JOIN sale s ON s.id = sp.sale_id
         WHERE s.status = 'closed' AND s.closed_at > ?1 AND s.closed_at <= ?2 AND sp.method = ?3",
        params![since, until, method],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

fn build_summary(conn: &Connection, since: String, until: String) -> Result<CashSummary, String> {
    let opening_amount = open_session(conn)?.map(|o| o.amount).unwrap_or(0.0);
    let lines = expected_lines(conn, &since, &until, opening_amount)?;
    let movements = shift_movements(conn, &since, &until)?;
    let sum_type = |t: &str| movements.iter().filter(|m| m.movement_type == t).map(|m| m.amount).sum::<f64>();
    let cash_breakdown = CashBreakdown {
        opening: opening_amount,
        cash_sales: sum_payments(conn, &since, &until, "cash")?,
        deposits: sum_type("deposit"),
        withdrawals: sum_type("withdrawal"),
    };
    let on_account_total = sum_payments(conn, &since, &until, "on_account")?;
    Ok(CashSummary {
        period_start: since,
        period_end: until,
        lines,
        opening_amount,
        cash_breakdown,
        movements,
        on_account_total,
    })
}

/// O que o sistema espera encontrar no caixa, desde o último fechamento —
/// base pra conferência antes de efetivamente fechar (get_cash_summary não
/// grava nada, só mostra).
#[tauri::command]
pub fn get_cash_summary(state: State<AppState>) -> Result<CashSummary, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let since = period_start(&conn)?;
    let until = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    build_summary(&conn, since, until)
}

/// Fechar com diferença é permitido (o turno precisa terminar), mas não
/// em silêncio: sobra ou falta exige uma justificativa, que vai junto pro
/// painel (alerta de quebra de caixa).
fn require_note_on_difference(lines: &[CashClosingLineResult], note: Option<&str>) -> Result<(), String> {
    let has_difference = lines.iter().any(|l| l.difference.abs() >= 0.005);
    let has_note = note.map(|n| !n.trim().is_empty()).unwrap_or(false);
    if has_difference && !has_note {
        return Err("O caixa tem diferença: escreva uma justificativa antes de fechar.".to_string());
    }
    Ok(())
}

/// Fecha o caixa de verdade: compara o contado informado com o esperado
/// (recalculado no mesmo período, pra não haver corrida com uma venda
/// feita entre a conferência e o fechamento) e grava o resultado —
/// zerando o período pro próximo fechamento começar do zero.
#[tauri::command]
pub fn close_register(state: State<AppState>, input: CloseRegisterInput) -> Result<CloseRegisterResult, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let result = close_register_in(&tx, &input)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
}

pub(crate) fn close_register_in(tx: &Connection, input: &CloseRegisterInput) -> Result<CloseRegisterResult, String> {
    let since = period_start(tx)?;
    let until = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let opening = open_session(tx)?;
    let opening_amount = opening.as_ref().map(|o| o.amount).unwrap_or(0.0);
    let opening_id = opening.as_ref().map(|o| o.id.clone());
    let expected = expected_lines(tx, &since, &until, opening_amount)?;
    let cash_sales = sum_payments(tx, &since, &until, "cash")?;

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

    let result_lines: Vec<CashClosingLineResult> = keys
        .into_iter()
        .map(|(method, brand)| {
            let expected_amount = expected
                .iter()
                .find(|l| l.method == method && l.card_brand == brand)
                .map(|l| l.expected_amount)
                .unwrap_or(0.0);
            let counted_amount = find_counted(&method, brand.as_deref());
            CashClosingLineResult {
                method,
                card_brand: brand,
                expected_amount,
                counted_amount,
                difference: counted_amount - expected_amount,
            }
        })
        .collect();

    let note = input.note.as_deref().map(str::trim).filter(|n| !n.is_empty()).map(str::to_string);
    require_note_on_difference(&result_lines, note.as_deref())?;

    // Comanda ainda aberta no fechamento: pode ficar pendente (cliente paga
    // depois), mas o motivo é obrigatório e vai junto pro painel.
    let open_tabs: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT COALESCE(s.tab_label, 'Comanda'), COALESCE((SELECT SUM(total) FROM sale_item WHERE sale_id = s.id), 0)
                 FROM sale s WHERE s.status = 'open' AND s.type = 'comanda' ORDER BY s.opened_at",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok(format!("{} (R$ {:.2})", r.get::<_, String>(0)?, r.get::<_, f64>(1)?).replace('.', ",")))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    let note = if open_tabs.is_empty() {
        note
    } else {
        let Some(reason) = note else {
            return Err(format!(
                "Há {} comanda(s) em aberto: {}. Feche, exclua ou escreva o motivo de ficar pendente.",
                open_tabs.len(),
                open_tabs.join(", ")
            ));
        };
        Some(format!("Comandas em aberto: {} — {}", open_tabs.join(", "), reason))
    };

    let closing_id = Uuid::now_v7().to_string();
    let created_at = until.clone();
    tx.execute(
        "INSERT INTO cash_closing (id, period_start, period_end, employee_id, created_at, opening_id, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![closing_id, since, until, input.employee_id, created_at, opening_id, note],
    )
    .map_err(|e| e.to_string())?;

    let mut payload_lines = Vec::new();
    for line in &result_lines {
        let (method, brand) = (&line.method, &line.card_brand);
        let (expected_amount, counted_amount, difference) = (line.expected_amount, line.counted_amount, line.difference);
        let line_id = Uuid::now_v7().to_string();

        tx.execute(
            "INSERT INTO cash_closing_line (id, cash_closing_id, method, card_brand, expected_amount, counted_amount, difference)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![line_id, closing_id, method, brand, expected_amount, counted_amount, difference],
        )
        .map_err(|e| e.to_string())?;

        payload_lines.push(json!({
            "id": line_id, "method": method, "cardBrand": brand,
            "expectedAmount": expected_amount, "countedAmount": counted_amount, "difference": difference,
        }));
    }

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "cash_closing".to_string(),
            aggregate_id: Uuid::parse_str(&closing_id).map_err(|e| e.to_string())?,
            payload: json!({
                "periodStart": since, "periodEnd": until, "employeeId": input.employee_id,
                "createdAt": created_at, "lines": payload_lines,
                "openingId": opening_id, "openingAmount": opening_amount, "note": note,
                "cashSales": cash_sales,
            }),
            idempotency_key: format!("{closing_id}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    Ok(CloseRegisterResult { id: closing_id, period_start: since, period_end: until, lines: result_lines })
}

/// Aporte (type="deposit") ou retirada (type="withdrawal"). Uma retirada
/// com descrição vira despesa paga sozinha quando o evento sincronizar
/// (ver case 'cash_movement' em apps/backend/src/sync/sync.service.ts) —
/// aqui no PDV só registra local e enfileira, sem acesso ao financeiro.
#[tauri::command]
pub fn create_cash_movement(state: State<AppState>, input: CreateCashMovementInput) -> Result<String, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let id = create_cash_movement_in(&tx, &input)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(id)
}

pub(crate) fn create_cash_movement_in(tx: &Connection, input: &CreateCashMovementInput) -> Result<String, String> {
    let id = Uuid::now_v7();
    let id_str = id.to_string();
    let created_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);

    tx.execute(
        "INSERT INTO cash_movement (id, employee_id, type, amount, description, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id_str, input.employee_id, input.movement_type, input.amount, input.description, created_at],
    )
    .map_err(|e| e.to_string())?;

    enqueue(
        tx,
        &OutboxEvent {
            id: Uuid::now_v7(),
            aggregate_type: "cash_movement".to_string(),
            aggregate_id: id,
            payload: json!({
                "employeeId": input.employee_id,
                "type": input.movement_type,
                "amount": input.amount,
                "description": input.description,
                "createdAt": created_at,
                "counterpartAccountId": input.counterpart_account_id,
                "purpose": input.purpose,
            }),
            idempotency_key: format!("{id_str}:0"),
        },
    )
    .map_err(|e| e.to_string())?;

    Ok(id_str)
}

#[cfg(test)]
mod money_tests {
    use super::*;
    use crate::models::CountedLineInput;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../db/schema.sql")).unwrap();
        conn
    }

    fn last_payload(conn: &Connection, aggregate: &str) -> serde_json::Value {
        let raw: String = conn
            .query_row(
                "SELECT payload_json FROM outbox_event WHERE aggregate_type = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
                params![aggregate],
                |r| r.get(0),
            )
            .unwrap();
        serde_json::from_str(&raw).unwrap()
    }

    #[test]
    fn opening_sends_where_the_handover_money_went() {
        let mut conn = db();
        let tx = conn.transaction().unwrap();
        open_register_in(
            &tx,
            &OpenRegisterInput { employee_id: None, amount: 100.0, handover_account_id: Some("acc-owner".into()) },
        )
        .unwrap();
        tx.commit().unwrap();
        assert_eq!(last_payload(&conn, "cash_opening")["handoverAccountId"], "acc-owner");
    }

    #[test]
    fn cash_movement_sends_counterpart_and_purpose() {
        let mut conn = db();
        let tx = conn.transaction().unwrap();
        create_cash_movement_in(
            &tx,
            &CreateCashMovementInput {
                employee_id: None,
                movement_type: "withdrawal".into(),
                amount: 30.0,
                description: None,
                counterpart_account_id: Some("acc-safe".into()),
                purpose: Some("transfer".into()),
            },
        )
        .unwrap();
        tx.commit().unwrap();
        let p = last_payload(&conn, "cash_movement");
        assert_eq!(p["counterpartAccountId"], "acc-safe");
        assert_eq!(p["purpose"], "transfer");
    }

    #[test]
    fn closing_sends_cash_sales_of_the_shift() {
        let mut conn = db();
        conn.execute_batch(
            "INSERT INTO sale (id, status, type, opened_at, closed_at) VALUES ('s1', 'closed', 'avulsa', '2026-11-18T09:00:00.000Z', '2026-11-18T09:00:00.000Z');
             INSERT INTO sale_payment (id, sale_id, method, amount) VALUES ('p1', 's1', 'cash', 42.5), ('p2', 's1', 'pix', 10.0);",
        )
        .unwrap();
        let tx = conn.transaction().unwrap();
        close_register_in(
            &tx,
            &CloseRegisterInput {
                employee_id: None,
                note: None,
                lines: vec![
                    CountedLineInput { method: "cash".into(), card_brand: None, counted_amount: 42.5 },
                    CountedLineInput { method: "pix".into(), card_brand: None, counted_amount: 10.0 },
                ],
            },
        )
        .unwrap();
        tx.commit().unwrap();
        assert_eq!(last_payload(&conn, "cash_closing")["cashSales"], 42.5);
    }

    #[test]
    fn money_accounts_list_puts_owner_first() {
        let conn = db();
        conn.execute_batch(
            "INSERT INTO money_account (id, name, kind) VALUES ('b', 'Banco Inter', 'bank'), ('o', 'Dinheiro com o dono', 'owner'), ('c', 'Cofre', 'safe');",
        )
        .unwrap();
        let list = list_money_accounts_in(&conn).unwrap();
        assert_eq!(list.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), vec!["o", "c", "b"]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../db/schema.sql")).unwrap();
        conn
    }

    fn cash_expected(lines: &[CashLine]) -> f64 {
        lines.iter().find(|l| l.method == "cash" && l.card_brand.is_none()).map(|l| l.expected_amount).unwrap_or(0.0)
    }

    #[test]
    fn opening_amount_enters_expected_cash_and_closing_ends_the_shift() {
        let conn = db();
        assert!(open_session(&conn).unwrap().is_none());
        assert_eq!(last_counted_cash(&conn).unwrap(), None);

        conn.execute(
            "INSERT INTO cash_opening (id, employee_id, amount, suggested_amount, opened_at) VALUES ('o1', NULL, 200.0, NULL, '2026-11-18T08:00:00.000Z')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cash_movement (id, employee_id, type, amount, description, created_at) VALUES ('m1', NULL, 'withdrawal', 50.0, 'gelo', '2026-11-18T09:00:00.000Z')",
            [],
        )
        .unwrap();

        let open = open_session(&conn).unwrap().expect("turno aberto");
        assert_eq!(open.amount, 200.0);

        let lines = expected_lines(&conn, "1970-01-01T00:00:00.000Z", "2026-11-18T12:00:00.000Z", open.amount).unwrap();
        assert_eq!(cash_expected(&lines), 150.0); // 200 de troco - 50 de retirada

        conn.execute(
            "INSERT INTO cash_closing (id, period_start, period_end, employee_id, created_at, opening_id) VALUES ('c1', '1970-01-01T00:00:00.000Z', '2026-11-18T12:00:00.000Z', NULL, '2026-11-18T12:00:00.000Z', 'o1')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cash_closing_line (id, cash_closing_id, method, card_brand, expected_amount, counted_amount, difference) VALUES ('l1', 'c1', 'cash', NULL, 150.0, 148.0, -2.0)",
            [],
        )
        .unwrap();

        assert!(open_session(&conn).unwrap().is_none(), "fechamento encerra o turno");
        assert_eq!(last_counted_cash(&conn).unwrap(), Some(148.0), "sugestão = dinheiro contado no fechamento");
    }

    #[test]
    fn fiado_stays_out_of_the_count_and_movements_are_listed() {
        let conn = db();
        conn.execute_batch(
            "INSERT INTO cash_opening (id, amount, opened_at) VALUES ('o1', 100.0, '2026-11-18T08:00:00.000Z');
             INSERT INTO sale (id, status, type, opened_at, closed_at) VALUES ('s1', 'closed', 'avulsa', '2026-11-18T09:00:00.000Z', '2026-11-18T09:00:00.000Z');
             INSERT INTO sale_payment (id, sale_id, method, amount) VALUES
               ('p1', 's1', 'cash', 30.0), ('p2', 's1', 'on_account', 20.0), ('p3', 's1', 'debit', 15.0);
             INSERT INTO cash_movement (id, type, amount, description, created_at) VALUES
               ('m1', 'deposit', 50.0, 'troco extra', '2026-11-18T10:00:00.000Z'),
               ('m2', 'withdrawal', 25.0, 'gelo', '2026-11-18T11:00:00.000Z');",
        )
        .unwrap();

        let s = build_summary(&conn, "1970-01-01T00:00:00.000Z".into(), "2026-11-18T12:00:00.000Z".into()).unwrap();
        assert!(s.lines.iter().all(|l| l.method != "on_account"), "fiado fora da conferência");
        assert_eq!(s.on_account_total, 20.0);
        assert_eq!(cash_expected(&s.lines), 155.0); // 100 troco + 30 vendas + 50 aporte - 25 retirada
        assert_eq!(
            (s.cash_breakdown.opening, s.cash_breakdown.cash_sales, s.cash_breakdown.deposits, s.cash_breakdown.withdrawals),
            (100.0, 30.0, 50.0, 25.0)
        );
        assert_eq!(s.movements.iter().map(|m| m.description.as_deref().unwrap()).collect::<Vec<_>>(), vec!["troco extra", "gelo"]);
    }

    #[test]
    fn difference_requires_a_note() {
        let line = |difference: f64| CashClosingLineResult {
            method: "cash".into(),
            card_brand: None,
            expected_amount: 100.0,
            counted_amount: 100.0 + difference,
            difference,
        };
        assert!(require_note_on_difference(&[line(0.0)], None).is_ok());
        assert!(require_note_on_difference(&[line(-5.0)], None).is_err());
        assert!(require_note_on_difference(&[line(-5.0)], Some("   ")).is_err());
        assert!(require_note_on_difference(&[line(-5.0)], Some("troco errado pra cliente")).is_ok());
    }
}
