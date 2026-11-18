-- Contas financeiras + livro-razão (controle de espécie, item #6).
-- Ver docs/superpowers/specs/2026-11-18-controle-de-especie-design.md.
-- Saldo de uma conta = opening_balance + soma dos movimentos não estornados.
-- Movimentos nunca são apagados: corrigir = estornar (reversed_at) ou lançar o contrário.

CREATE TABLE money_account (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id         uuid NOT NULL REFERENCES store(id),
  name             text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('drawer', 'safe', 'bank', 'owner', 'other')),
  terminal_id      uuid REFERENCES terminal(id), -- só gaveta
  opening_balance  numeric(14,2) NOT NULL DEFAULT 0,
  opening_date     date NOT NULL DEFAULT current_date,
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, name),
  CHECK ((kind = 'drawer') = (terminal_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_money_account_terminal ON money_account (terminal_id) WHERE terminal_id IS NOT NULL;

CREATE TABLE money_movement (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id        uuid NOT NULL REFERENCES store(id),
  account_id      uuid NOT NULL REFERENCES money_account(id),
  amount          numeric(14,2) NOT NULL CHECK (amount <> 0),
  occurred_at     timestamptz NOT NULL,
  kind            text NOT NULL CHECK (kind IN (
                    'cash_sales', 'closing_difference', 'transfer', 'payment', 'receipt', 'owner_draw', 'adjustment'
                  )),
  transfer_id     uuid,          -- os dois lados de uma transferência compartilham o mesmo id
  reference_type  text,          -- 'cash_closing' | 'cash_opening' | 'cash_movement' | 'financial_transaction' | ...
  reference_id    uuid,
  description     text,
  created_by      uuid REFERENCES app_user(id),
  reversed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_money_movement_account ON money_movement (account_id, occurred_at);
-- Idempotência do sync: o mesmo evento reprocessado não lança de novo.
CREATE UNIQUE INDEX uq_money_movement_reference
  ON money_movement (reference_type, reference_id, kind, account_id)
  WHERE reference_id IS NOT NULL;

-- Conta de origem/destino de cada pagamento (antes só texto livre em account_note).
ALTER TABLE financial_transaction ADD COLUMN money_account_id uuid REFERENCES money_account(id);

-- Contas que já nascem prontas: "Dinheiro com o dono" por loja e a gaveta de cada terminal.
INSERT INTO money_account (store_id, name, kind)
SELECT id, 'Dinheiro com o dono', 'owner' FROM store;

INSERT INTO money_account (store_id, name, kind, terminal_id)
SELECT t.store_id, 'Gaveta — ' || t.label || CASE WHEN dup.n > 1 THEN ' (' || left(t.id::text, 4) || ')' ELSE '' END, 'drawer', t.id
FROM terminal t
JOIN (SELECT store_id, label, count(*) AS n FROM terminal GROUP BY store_id, label) dup
  ON dup.store_id = t.store_id AND dup.label = t.label;
