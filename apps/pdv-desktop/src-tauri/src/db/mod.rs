use rusqlite::Connection;
use std::path::PathBuf;

const SCHEMA: &str = include_str!("schema.sql");

/// Opens (creating if needed) the PDV's local SQLite database in WAL mode.
/// WAL matters here specifically so the sync worker thread (sync::outbox_worker)
/// never blocks the sale UI thread on a write lock — see schema.sql header.
pub fn open(db_path: PathBuf) -> rusqlite::Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(SCHEMA)?;
    run_migrations(&conn)?;
    register_functions(&conn)?;
    Ok(conn)
}

/// Busca que ignora acento e maiúscula: o LIKE do SQLite só iguala maiúscula e
/// minúscula de letras sem acento, então "pe de moca" não achava "PÉ DE MOÇA".
/// words_match(nome, busca) = 1 quando todas as palavras da busca aparecem no nome.
fn register_functions(conn: &Connection) -> rusqlite::Result<()> {
    use rusqlite::functions::FunctionFlags;
    conn.create_scalar_function(
        "words_match",
        2,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            let name: Option<String> = ctx.get(0)?;
            let query: Option<String> = ctx.get(1)?;
            let (Some(name), Some(query)) = (name, query) else { return Ok(false) };
            let name = normalize(&name);
            let words: Vec<String> = normalize(&query).split_whitespace().map(str::to_string).collect();
            Ok(!words.is_empty() && words.iter().all(|w| name.contains(w.as_str())))
        },
    )
}

pub fn normalize(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            other => other.to_ascii_lowercase(),
        })
        .collect()
}

/// `CREATE TABLE IF NOT EXISTS` in schema.sql only applies to a brand-new
/// database — an existing pdv.sqlite from before a column was added needs
/// an explicit ALTER. SQLite has no "ADD COLUMN IF NOT EXISTS", so each
/// migration here just ignores the "duplicate column" error on a re-run.
fn run_migrations(conn: &Connection) -> rusqlite::Result<()> {
    let migrations = [
        "ALTER TABLE sale_payment ADD COLUMN card_brand TEXT",
        "ALTER TABLE app_user ADD COLUMN login TEXT",
        "ALTER TABLE app_user ADD COLUMN password_hash TEXT",
        "ALTER TABLE customer ADD COLUMN employee_user_id TEXT",
        "ALTER TABLE acquirer_fee_rule ADD COLUMN card_brand TEXT",
        "ALTER TABLE cash_closing ADD COLUMN opening_id TEXT REFERENCES cash_opening(id)",
        "ALTER TABLE cash_closing ADD COLUMN note TEXT",
        // Estoque vindo da nuvem (contagens, compras, outros caixas). NULL = servidor antigo.
        "ALTER TABLE product ADD COLUMN stock_server REAL",
        // "Abrir": o fechado vira N do produto solto (maço → 20 soltos, garrafa → 1000 ml).
        "ALTER TABLE product ADD COLUMN pack_child_product_id TEXT",
        "ALTER TABLE product ADD COLUMN pack_child_qty REAL",
        // Produto interno (ex.: garrafa aberta em ml): não aparece na busca de venda.
        "ALTER TABLE product ADD COLUMN pdv_hidden INTEGER NOT NULL DEFAULT 0",
        // Senha provisória: obriga a trocar no primeiro acesso.
        "ALTER TABLE app_user ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0",
        // Copão/combo: o que foi escolhido (sabor do gelo...) em cada item.
        "ALTER TABLE sale_item ADD COLUMN choices TEXT",
        // Opção que muda o preço do copão (Red Bull à parte: +R$).
        "ALTER TABLE combo_choice_option ADD COLUMN price_delta REAL NOT NULL DEFAULT 0",
        "ALTER TABLE sale_item ADD COLUMN choices_label TEXT",
    ];
    for sql in migrations {
        if let Err(err) = conn.execute(sql, []) {
            if !err.to_string().contains("duplicate column name") {
                return Err(err);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn busca_ignora_acento_e_maiuscula() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        super::register_functions(&conn).unwrap();
        let m = |name: &str, q: &str| -> bool {
            conn.query_row("SELECT words_match(?1, ?2)", [name, q], |r| r.get(0)).unwrap()
        };
        assert!(m("PÉ DE MOÇA", "pe de moca"));
        assert!(m("PÉ DE MOÇA", "pé de moça"));
        assert!(m("PÉ DE MOÇA", "moça"));
        assert!(m("Agua Mineral 500ml", "agua 500"));
        assert!(!m("BOA 350ML", "boa 600"));
        assert!(!m("BOA 350ML", "  "));
    }
}
