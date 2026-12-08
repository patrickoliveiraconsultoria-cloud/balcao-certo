use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::AppState;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TerminalConfigDto {
    pub terminal_id: String,
    pub api_key: String,
    pub backend_url: String,
    pub label: Option<String>,
}

/// terminal_id/api_key come from POST /terminals on the backend (done once,
/// from the web panel, when setting up a new cash register).
#[tauri::command]
pub fn get_terminal_config(state: State<AppState>) -> Result<Option<TerminalConfigDto>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT terminal_id, api_key, backend_url, label FROM terminal_config WHERE id = 1",
        [],
        |row| {
            Ok(TerminalConfigDto {
                terminal_id: row.get(0)?,
                api_key: row.get(1)?,
                backend_url: row.get(2)?,
                label: row.get(3)?,
            })
        },
    )
    .map(Some)
    .or_else(|e| if matches!(e, rusqlite::Error::QueryReturnedNoRows) { Ok(None) } else { Err(e.to_string()) })
}

#[tauri::command]
pub fn set_terminal_config(state: State<AppState>, config: TerminalConfigDto) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO terminal_config (id, terminal_id, api_key, backend_url, label) VALUES (1, ?1, ?2, ?3, ?4)
         ON CONFLICT (id) DO UPDATE SET terminal_id = excluded.terminal_id, api_key = excluded.api_key,
           backend_url = excluded.backend_url, label = excluded.label",
        params![
            config.terminal_id,
            config.api_key,
            crate::sync::outbox_worker::normalize_backend_url(&config.backend_url),
            config.label
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub pending: i64,
    pub oldest_pending_at: Option<String>,
}

/// Quantos lançamentos ainda não subiram pra nuvem — o caixa avisa se ficar parado.
#[tauri::command]
pub fn get_sync_status(state: State<AppState>) -> Result<SyncStatus, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT COUNT(*), MIN(created_at) FROM outbox_event WHERE sync_status = 'pending'",
        [],
        |r| Ok(SyncStatus { pending: r.get(0)?, oldest_pending_at: r.get(1)? }),
    )
    .map_err(|e| e.to_string())
}
