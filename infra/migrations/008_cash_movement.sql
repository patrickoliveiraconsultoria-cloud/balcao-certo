-- Aporte (dinheiro que o lojista coloca no caixa) e retirada (sangria) —
-- sincronizado do PDV (ver apps/pdv-desktop/src-tauri/src/commands/cash_closing.rs).
-- Uma retirada com descrição já gera sozinha a despesa correspondente no
-- financeiro (conta paga + transação), ligada de volta aqui.

CREATE TABLE cash_movement (
  id                           uuid PRIMARY KEY, -- client-generated no PDV
  store_id                     uuid NOT NULL REFERENCES store(id),
  terminal_id                  uuid NOT NULL REFERENCES terminal(id),
  employee_id                  uuid REFERENCES app_user(id),
  type                         text NOT NULL CHECK (type IN ('deposit', 'withdrawal')),
  amount                       numeric(14,2) NOT NULL,
  description                  text,
  account_payable_receivable_id uuid REFERENCES account_payable_receivable(id),
  created_at                   timestamptz NOT NULL
);

CREATE INDEX idx_cash_movement_store_created ON cash_movement (store_id, created_at);
