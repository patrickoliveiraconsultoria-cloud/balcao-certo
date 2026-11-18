-- Conciliação de cartão/pix: bate o que a maquininha (hoje, InfinitePay)
-- diz ter vendido/depositado contra o que o sistema registrou em
-- sale_payment, pra garantir que tudo que foi vendido em cartão realmente
-- caiu na conta (e confirmar o prazo D+0/D+1 de cada forma).
CREATE TABLE acquirer_settlement_import (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id     uuid NOT NULL REFERENCES store(id),
  file_name    text,
  imported_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE acquirer_settlement_line (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id                uuid NOT NULL REFERENCES acquirer_settlement_import(id) ON DELETE CASCADE,
  external_id              text, -- "Infinite ID" do arquivo — evita duplicar ao reimportar o mesmo período
  sale_date                date NOT NULL,
  sale_time                text, -- "11h35", só pra exibição — comparar por data evita fuso-horário
  card_brand               text,
  payment_type             text NOT NULL CHECK (payment_type IN ('debit', 'credit')),
  gross_amount             numeric(14,2) NOT NULL,
  net_amount               numeric(14,2) NOT NULL,
  deposit_date             date,
  settlement_days          integer, -- deposit_date - sale_date, em dias
  matched_sale_payment_id  uuid REFERENCES sale_payment(id),
  status                   text NOT NULL DEFAULT 'unmatched' CHECK (status IN ('matched', 'unmatched'))
);
CREATE INDEX idx_acquirer_settlement_line_import ON acquirer_settlement_line (import_id);

ALTER TABLE sale_payment ADD COLUMN reconciled_at timestamptz;
