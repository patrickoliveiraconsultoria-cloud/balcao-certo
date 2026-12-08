use tauri::State;

use crate::models::UserSession;
use crate::AppState;

/// PIN login works fully offline — it checks the local cache of app_user
/// (pin_hash/role_name), pulled down by the last successful sync.
#[tauri::command]
pub fn login_pin(state: State<AppState>, pin: String) -> Result<UserSession, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, pin_hash, role_name, must_change_password FROM app_user WHERE active = 1 AND pin_hash IS NOT NULL")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, i64>(4)? != 0,
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in rows {
        let (id, name, pin_hash, role_name, must_change_password) = row.map_err(|e| e.to_string())?;
        if bcrypt::verify(&pin, &pin_hash).unwrap_or(false) {
            return Ok(UserSession { id, name, role_name, must_change_password });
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
        "SELECT id, name, password_hash, role_name, must_change_password FROM app_user WHERE active = 1 AND lower(trim(login)) = lower(trim(?1)) LIMIT 1",
        rusqlite::params![login],
        |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, i64>(4)? != 0,
            ))
        },
    );

    let (id, name, password_hash, role_name, must_change_password) = match result {
        Ok(row) => row,
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            return Err("Usuário não encontrado neste caixa. Confira o usuário; se foi cadastrado agora, espere 1 minuto com internet e tente de novo.".to_string())
        }
        Err(e) => return Err(e.to_string()),
    };

    let matches = password_hash
        .as_deref()
        .map(|hash| bcrypt::verify(&password, hash).unwrap_or(false))
        .unwrap_or(false);

    if !matches {
        return Err("Senha errada. Primeiro acesso? Use a senha provisória que o gerente cadastrou (ex.: mudar123).".to_string());
    }

    Ok(UserSession { id, name, role_name, must_change_password })
}

/// Primeiro acesso: troca a senha provisória pela da pessoa. Precisa de
/// internet (a senha vale também no painel e nos outros caixas).
#[tauri::command]
pub async fn change_password(
    state: State<'_, AppState>,
    user_id: String,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    if new_password.chars().count() < 6 {
        return Err("A senha nova precisa ter pelo menos 6 caracteres.".to_string());
    }
    let cfg = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        crate::sync::outbox_worker::load_terminal_config(&conn).ok_or("Caixa sem configuração de nuvem.")?
    };
    let response = reqwest::Client::new()
        .post(format!("{}/sync/change-password", cfg.backend_url))
        .header("X-Terminal-Id", &cfg.terminal_id)
        .header("X-Terminal-Key", &cfg.api_key)
        .json(&serde_json::json!({
            "userId": user_id, "currentPassword": current_password, "newPassword": new_password,
        }))
        .send()
        .await
        .map_err(|_| "SEM_INTERNET".to_string())?;
    let status = response.status();
    let body: serde_json::Value = response.json().await.unwrap_or(serde_json::Value::Null);
    if !status.is_success() {
        let msg = body.get("message").and_then(|m| m.as_str()).unwrap_or("Não foi possível trocar a senha.");
        return Err(msg.to_string());
    }
    let hash = body.get("passwordHash").and_then(|h| h.as_str()).ok_or("Resposta inválida da nuvem.")?;
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE app_user SET password_hash = ?2, must_change_password = 0 WHERE id = ?1",
        rusqlite::params![user_id, hash],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
