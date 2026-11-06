use tauri::State;

use crate::models::UserSession;
use crate::AppState;

/// PIN login works fully offline — it checks the local cache of app_user
/// (pin_hash/role_name), pulled down by the last successful sync.
#[tauri::command]
pub fn login_pin(state: State<AppState>, pin: String) -> Result<UserSession, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, pin_hash, role_name FROM app_user WHERE active = 1 AND pin_hash IS NOT NULL")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in rows {
        let (id, name, pin_hash, role_name) = row.map_err(|e| e.to_string())?;
        if bcrypt::verify(&pin, &pin_hash).unwrap_or(false) {
            return Ok(UserSession { id, name, role_name });
        }
    }

    Err("PIN inválido".to_string())
}
