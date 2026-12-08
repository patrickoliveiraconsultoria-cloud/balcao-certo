-- Diagnóstico do envio do caixa: quando o caixa conversou pela última vez com a
-- nuvem (pull e push) e o motivo da última recusa — mostrado na tela Terminais.
ALTER TABLE terminal ADD COLUMN IF NOT EXISTS last_pull_at timestamptz;
ALTER TABLE terminal ADD COLUMN IF NOT EXISTS last_push_at timestamptz;
ALTER TABLE terminal ADD COLUMN IF NOT EXISTS last_push_error text;
ALTER TABLE terminal ADD COLUMN IF NOT EXISTS last_push_failed int NOT NULL DEFAULT 0;
