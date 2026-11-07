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

/// Login usuário+senha, também 100% offline — contra o cache local de
/// app_user (login/password_hash), pulled do backend no último sync.
/// Útil com vários funcionários: cada um usa a própria credencial, em vez
/// de só um PIN compartilhado digitado num teclado numérico.
#[tauri::command]
pub fn login_password(state: State<AppState>, login: String, password: String) -> Result<UserSession, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let result = conn.query_row(
        "SELECT id, name, password_hash, role_name FROM app_user WHERE active = 1 AND login = ?1",
        rusqlite::params![login],
        |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        },
    );

    let (id, name, password_hash, role_name) = match result {
        Ok(row) => row,
        Err(rusqlite::Error::QueryReturnedNoRows) => return Err("Usuário ou senha inválidos".to_string()),
        Err(e) => return Err(e.to_string()),
    };

    let matches = password_hash
        .as_deref()
        .map(|hash| bcrypt::verify(&password, hash).unwrap_or(false))
        .unwrap_or(false);

    if !matches {
        return Err("Usuário ou senha inválidos".to_string());
    }

    Ok(UserSession { id, name, role_name })
}
