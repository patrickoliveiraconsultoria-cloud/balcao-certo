-- Classificar o extrato: toda linha sem par vira um lançamento do financeiro
-- (despesa, pró-labore, empréstimo, aporte...) ou é marcada como
-- transferência entre contas próprias. Regras lembram a classificação.

-- Grupos fora do resultado: não são despesa/receita da loja, mas aparecem no
-- DRE abaixo do lucro (pró-labore, empréstimos, aporte do dono).
ALTER TABLE chart_of_account DROP CONSTRAINT IF EXISTS chart_of_account_dre_group_check;
ALTER TABLE chart_of_account ADD CONSTRAINT chart_of_account_dre_group_check CHECK (dre_group IN (
  'revenue', 'cogs', 'fixed_expense', 'variable_expense', 'acquirer_fee',
  'owner_draw', 'loan_payment', 'owner_contribution', 'loan_received'
));

INSERT INTO chart_of_account (store_id, name, dre_group)
SELECT id, 'Pró-labore / retirada do dono', 'owner_draw' FROM store
UNION ALL SELECT id, 'Pagamento de empréstimo', 'loan_payment' FROM store
UNION ALL SELECT id, 'Aporte do dono', 'owner_contribution' FROM store
UNION ALL SELECT id, 'Empréstimo recebido', 'loan_received' FROM store
UNION ALL SELECT id, 'Outras receitas', 'revenue' FROM store
ON CONFLICT (store_id, name) DO NOTHING;

-- created = lançado a partir da linha (à mão ou por regra); transfer = entre contas próprias.
ALTER TABLE bank_statement_line DROP CONSTRAINT IF EXISTS bank_statement_line_match_kind_check;
ALTER TABLE bank_statement_line ADD CONSTRAINT bank_statement_line_match_kind_check
  CHECK (match_kind IN ('payment', 'acquirer', 'created', 'transfer'));

CREATE TABLE IF NOT EXISTS bank_classification_rule (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id             uuid NOT NULL REFERENCES store(id),
  pattern              text NOT NULL,          -- trecho da descrição do extrato (sem diferenciar maiúsculas)
  direction            text NOT NULL CHECK (direction IN ('in', 'out')),
  chart_of_account_id  uuid REFERENCES chart_of_account(id), -- null = transferência entre contas próprias
  created_by           uuid REFERENCES app_user(id),
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_classification_rule ON bank_classification_rule (store_id, lower(pattern), direction);
