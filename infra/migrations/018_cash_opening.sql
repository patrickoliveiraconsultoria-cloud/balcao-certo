-- Abertura de caixa (início do turno): troco inicial em dinheiro informado
-- no PDV antes da primeira venda. Chega via outbox event 'cash_opening'
-- (ver sync.service.ts) — o PDV é a fonte de verdade, como no fechamento.
-- suggested_amount = dinheiro contado no fechamento anterior daquele
-- caixa (o que o PDV sugeriu); a diferença entre os dois é o dinheiro que
-- saiu da gaveta entre um turno e outro (base pro controle de espécie).
CREATE TABLE cash_opening (
  id                uuid PRIMARY KEY, -- client-generated no PDV
  store_id          uuid NOT NULL REFERENCES store(id),
  terminal_id       uuid NOT NULL REFERENCES terminal(id),
  employee_id       uuid REFERENCES app_user(id),
  amount            numeric(14,2) NOT NULL,
  suggested_amount  numeric(14,2),
  opened_at         timestamptz NOT NULL
);

CREATE INDEX idx_cash_opening_store_opened ON cash_opening (store_id, opened_at);

-- Sem FK: abertura e fechamento chegam como eventos separados do outbox e
-- a ordem de chegada não é garantida entre lotes de sync.
ALTER TABLE cash_closing ADD COLUMN opening_id uuid;
ALTER TABLE cash_closing ADD COLUMN opening_amount numeric(14,2);
