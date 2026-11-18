use chrono::{Duration, Local, NaiveDate};
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

use crate::AppState;

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MethodTotal {
    pub method: String,
    pub total: f64,
    pub count: i64,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HourTotal {
    pub hour: i64,
    pub total: f64,
    pub count: i64,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProductTotal {
    pub name: String,
    pub quantity: f64,
    pub total: f64,
}

/// Tudo que a tela "Hoje" do PDV mostra, numa chamada só. Só este caixa —
/// o painel web é quem mostra a loja inteira já sincronizada.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TodayDashboard {
    pub total: f64,
    pub sales_count: i64,
    /// Ontem, do início do dia até este mesmo horário — comparação justa
    /// no meio do expediente (o dia de ontem inteiro sempre "ganharia").
    pub yesterday_same_time_total: f64,
    pub open_tabs_count: i64,
    pub open_tabs_total: f64,
    pub by_method: Vec<MethodTotal>,
    pub by_hour: Vec<HourTotal>,
    pub top_products: Vec<ProductTotal>,
}

#[tauri::command]
pub fn get_today_dashboard(state: State<AppState>) -> Result<TodayDashboard, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Local::now();
    today_dashboard(&conn, now.date_naive(), &now.format("%H:%M:%S").to_string())
}

/// `today` e `now_time` são locais (o closed_at gravado é UTC — convertido
/// com 'localtime' do SQLite em todas as consultas abaixo).
fn today_dashboard(conn: &Connection, today: NaiveDate, now_time: &str) -> Result<TodayDashboard, String> {
    let today_s = today.format("%Y-%m-%d").to_string();
    let yesterday_s = (today - Duration::days(1)).format("%Y-%m-%d").to_string();
    let e = |e: rusqlite::Error| e.to_string();

    let (total, sales_count): (f64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(si.total), 0), COUNT(DISTINCT s.id)
             FROM sale s JOIN sale_item si ON si.sale_id = s.id
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = ?1",
            params![today_s],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(e)?;

    let yesterday_same_time_total: f64 = conn
        .query_row(
            "SELECT COALESCE(SUM(si.total), 0)
             FROM sale s JOIN sale_item si ON si.sale_id = s.id
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = ?1
               AND time(s.closed_at, 'localtime') <= ?2",
            params![yesterday_s, now_time],
            |r| r.get(0),
        )
        .map_err(e)?;

    let (open_tabs_count, open_tabs_total): (i64, f64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM((SELECT SUM(total) FROM sale_item WHERE sale_id = s.id)), 0)
             FROM sale s WHERE s.status = 'open'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(e)?;

    let mut stmt = conn
        .prepare(
            "SELECT sp.method, SUM(sp.amount), COUNT(*)
             FROM sale_payment sp JOIN sale s ON s.id = sp.sale_id
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = ?1
             GROUP BY sp.method ORDER BY SUM(sp.amount) DESC",
        )
        .map_err(e)?;
    let by_method = stmt
        .query_map(params![today_s], |r| Ok(MethodTotal { method: r.get(0)?, total: r.get(1)?, count: r.get(2)? }))
        .map_err(e)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(e)?;

    let mut stmt = conn
        .prepare(
            "SELECT CAST(strftime('%H', s.closed_at, 'localtime') AS INTEGER) AS h,
                    SUM(si.total), COUNT(DISTINCT s.id)
             FROM sale s JOIN sale_item si ON si.sale_id = s.id
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = ?1
             GROUP BY h ORDER BY h",
        )
        .map_err(e)?;
    let by_hour = stmt
        .query_map(params![today_s], |r| Ok(HourTotal { hour: r.get(0)?, total: r.get(1)?, count: r.get(2)? }))
        .map_err(e)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(e)?;

    let mut stmt = conn
        .prepare(
            "SELECT COALESCE(p.name, '(produto removido)'), SUM(si.quantity), SUM(si.total)
             FROM sale s JOIN sale_item si ON si.sale_id = s.id LEFT JOIN product p ON p.id = si.product_id
             WHERE s.status = 'closed' AND date(s.closed_at, 'localtime') = ?1
             GROUP BY si.product_id ORDER BY SUM(si.total) DESC LIMIT 5",
        )
        .map_err(e)?;
    let top_products = stmt
        .query_map(params![today_s], |r| Ok(ProductTotal { name: r.get(0)?, quantity: r.get(1)?, total: r.get(2)? }))
        .map_err(e)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(e)?;

    Ok(TodayDashboard {
        total,
        sales_count,
        yesterday_same_time_total,
        open_tabs_count,
        open_tabs_total,
        by_method,
        by_hour,
        top_products,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{NaiveTime, TimeZone, Utc};

    /// Instante UTC (formato gravado pelo PDV) de um horário local.
    fn utc_iso(date: NaiveDate, hms: (u32, u32, u32)) -> String {
        let local = Local
            .from_local_datetime(&date.and_time(NaiveTime::from_hms_opt(hms.0, hms.1, hms.2).unwrap()))
            .single()
            .unwrap();
        local.with_timezone(&Utc).format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
    }

    #[test]
    fn summarizes_today_by_method_hour_and_product() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../db/schema.sql")).unwrap();
        conn.execute_batch(
            "INSERT INTO product (id, name, price_sale, cost_avg, version, updated_at) VALUES
               ('beer', 'Cerveja', 10, 5, 1, '2026-01-01'), ('ice', 'Gelo', 5, 2, 1, '2026-01-01');",
        )
        .unwrap();

        let today = NaiveDate::from_ymd_opt(2026, 11, 18).unwrap();
        let yesterday = today - Duration::days(1);
        let sales = [
            ("a", today, (9, 15, 0), "closed", vec![("beer", 2.0, 20.0)], vec![("pix", 20.0)]),
            ("b", today, (21, 30, 0), "closed", vec![("beer", 1.0, 10.0), ("ice", 1.0, 5.0)], vec![("cash", 10.0), ("pix", 5.0)]),
            ("c", today, (22, 0, 0), "open", vec![("ice", 2.0, 10.0)], vec![]),
            ("y1", yesterday, (9, 0, 0), "closed", vec![("beer", 1.0, 10.0)], vec![("cash", 10.0)]),
            ("y2", yesterday, (23, 0, 0), "closed", vec![("beer", 5.0, 50.0)], vec![("cash", 50.0)]),
        ];
        for (id, date, hms, status, items, pays) in &sales {
            let ts = utc_iso(*date, *hms);
            let closed = if *status == "closed" { Some(ts.clone()) } else { None };
            conn.execute(
                "INSERT INTO sale (id, status, type, opened_at, closed_at) VALUES (?1, ?2, 'avulsa', ?3, ?4)",
                params![id, status, ts, closed],
            )
            .unwrap();
            for (i, (pid, qty, total)) in items.iter().enumerate() {
                conn.execute(
                    "INSERT INTO sale_item (id, sale_id, product_id, quantity, unit_price, discount, cost_at_sale_time, total)
                     VALUES (?1, ?2, ?3, ?4, 0, 0, 0, ?5)",
                    params![format!("{id}-i{i}"), id, pid, qty, total],
                )
                .unwrap();
            }
            for (i, (method, amount)) in pays.iter().enumerate() {
                conn.execute(
                    "INSERT INTO sale_payment (id, sale_id, method, amount) VALUES (?1, ?2, ?3, ?4)",
                    params![format!("{id}-p{i}"), id, method, amount],
                )
                .unwrap();
            }
        }

        // 21:30 já passou, ainda não são 22:00: venda "b" (21:30) entra, "y2" (23:00 ontem) não.
        let d = today_dashboard(&conn, today, "21:45:00").unwrap();
        assert_eq!(d.total, 35.0, "só vendas fechadas de hoje — inclui a das 21:30 (UTC já é amanhã)");
        assert_eq!(d.sales_count, 2);
        assert_eq!(d.yesterday_same_time_total, 10.0);
        assert_eq!((d.open_tabs_count, d.open_tabs_total), (1, 10.0));
        assert_eq!(
            d.by_method,
            vec![
                MethodTotal { method: "pix".into(), total: 25.0, count: 2 },
                MethodTotal { method: "cash".into(), total: 10.0, count: 1 },
            ]
        );
        assert_eq!(d.by_hour.iter().map(|h| (h.hour, h.total)).collect::<Vec<_>>(), vec![(9, 20.0), (21, 15.0)]);
        assert_eq!(d.top_products[0], ProductTotal { name: "Cerveja".into(), quantity: 3.0, total: 30.0 });
    }
}
