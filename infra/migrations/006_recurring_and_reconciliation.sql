-- Etapa 5: despesas recorrentes (aluguel, internet, freelancers...) e
-- conciliação bancária (extrato OFX/CSV casado contra financial_transaction).

CREATE TABLE recurring_expense (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id           uuid NOT NULL REFERENCES store(id),
  description        text NOT NULL,
  counterparty_type  text NOT NULL CHECK (counterparty_type IN ('supplier', 'customer', 'acquirer', 'other')),
  counterparty_id    uuid,
  amount             numeric(14,2) NOT NULL,
  due_day            smallint NOT NULL CHECK (due_day BETWEEN 1 AND 28), -- 28 evita problema em fevereiro
  dre_category       text NOT NULL,
  active             boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- Liga uma conta gerada de volta ao molde que a criou — é assim que,
-- ao pagar, sabemos gerar a próxima ocorrência do mês seguinte.
ALTER TABLE account_payable_receivable ADD COLUMN recurring_expense_id uuid REFERENCES recurring_expense(id);

CREATE TABLE bank_statement_import (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id     uuid NOT NULL REFERENCES store(id),
  file_name    text,
  imported_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bank_statement_line (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id              uuid NOT NULL REFERENCES bank_statement_import(id) ON DELETE CASCADE,
  posted_at              date NOT NULL,
  description            text,
  amount                 numeric(14,2) NOT NULL, -- assinado: negativo = saída (pagamento), positivo = entrada
  fit_id                 text, -- id único da transação no OFX, quando disponível (evita duplicar em reimportação)
  matched_transaction_id uuid REFERENCES financial_transaction(id),
  status                 text NOT NULL DEFAULT 'unmatched' CHECK (status IN ('matched', 'unmatched', 'ignored'))
);
CREATE INDEX idx_bank_statement_line_import ON bank_statement_line (import_id);

ALTER TABLE financial_transaction ADD COLUMN reconciled_at timestamptz;
