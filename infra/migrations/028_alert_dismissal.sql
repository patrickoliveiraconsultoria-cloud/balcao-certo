-- Avisos do Início marcados como resolvidos/vistos (vale para todos os
-- usuários da loja). A chave identifica o aviso exato: se a situação mudar
-- (ex.: estoque negativo com outro número), a chave muda e o aviso volta.
CREATE TABLE IF NOT EXISTS alert_dismissal (
  store_id      uuid NOT NULL REFERENCES store(id),
  alert_key     text NOT NULL,
  dismissed_at  timestamptz NOT NULL DEFAULT now(),
  user_id       uuid REFERENCES app_user(id),
  PRIMARY KEY (store_id, alert_key)
);
