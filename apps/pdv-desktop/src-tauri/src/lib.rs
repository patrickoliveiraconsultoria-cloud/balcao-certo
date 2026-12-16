mod commands;
mod db;
mod models;
mod sync;

use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use tauri::Manager;

pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(data_dir.join("pdv.sqlite"))?;
            let db = Arc::new(Mutex::new(conn));
            app.manage(AppState { db: db.clone() });
            tauri::async_runtime::spawn(sync::outbox_worker::run_forever(db));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::auth::login_pin,
            commands::auth::login_password,
            commands::auth::change_password,
            commands::sales::get_combo_choices,
            commands::sales::cancel_closed_sale,
            commands::catalog::search_products,
            commands::catalog::list_quick_products,
            commands::catalog::search_customers,
            commands::catalog::get_acquirer_fee,
            commands::packs::list_openable,
            commands::packs::open_needed,
            commands::packs::open_package,
            commands::packs::report_open_count,
            commands::losses::register_loss,
            commands::losses::list_recent_losses,
            commands::sales::create_sale,
            commands::sales::get_today_sales,
            commands::dashboard::get_today_dashboard,
            commands::sales::list_open_sales,
            commands::sales::add_item_to_sale,
            commands::sales::set_sale_item_quantity,
            commands::sales::cancel_sale,
            commands::sales::close_sale,
            commands::config::get_terminal_config,
            commands::config::set_terminal_config,
            commands::config::get_sync_status,
            commands::sales::get_sale_items,
            commands::sales::list_closed_sales,
            commands::cash_closing::get_cash_session,
            commands::cash_closing::open_register,
            commands::cash_closing::list_money_accounts,
            commands::cash_closing::get_cash_summary,
            commands::cash_closing::close_register,
            commands::cash_closing::create_cash_movement,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
