-- Fechamento de caixa sincronizado do PDV (local-first — ver
-- apps/pdv-desktop/src-tauri/src/commands/cash_closing.rs). Chega ao
-- backend via outbox event 'cash_closing' (ver sync.service.ts), nunca é
-- editado aqui — o PDV é a fonte de verdade para o fechamento em si.

CREATE TABLE cash_closing (
  id            uuid PRIMARY KEY, -- client-generated no PDV
  store_id      uuid NOT NULL REFERENCES store(id),
  terminal_id   uuid NOT NULL REFERENCES terminal(id),
  employee_id   uuid REFERENCES app_user(id),
  period_start  timestamptz NOT NULL,
  period_end    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL
);

CREATE TABLE cash_closing_line (
  id               uuid PRIMARY KEY, -- client-generated no PDV
  cash_closing_id  uuid NOT NULL REFERENCES cash_closing(id) ON DELETE CASCADE,
  method           text NOT NULL,
  card_brand       text,
  expected_amount  numeric(14,2) NOT NULL,
  counted_amount   numeric(14,2) NOT NULL,
  difference       numeric(14,2) NOT NULL
);

CREATE INDEX idx_cash_closing_store_period ON cash_closing (store_id, period_end);
