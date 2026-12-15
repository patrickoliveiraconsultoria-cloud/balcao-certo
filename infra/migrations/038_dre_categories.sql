-- DRE mais detalhado: dois grupos novos e categorias prontas para classificar
-- o extrato do banco sem ter que criar tudo à mão.
--   sales_tax            = imposto sobre o que vende (Simples/DAS) — sai da receita
--   nonrecurring_expense = gasto que não se repete todo mês (advogado de processo,
--                          multa, conserto grande) — mostrado à parte, depois do
--                          resultado do mês, para não esconder se a operação dá lucro.
ALTER TABLE chart_of_account DROP CONSTRAINT IF EXISTS chart_of_account_dre_group_check;
ALTER TABLE chart_of_account ADD CONSTRAINT chart_of_account_dre_group_check CHECK (dre_group IN (
  'revenue', 'sales_tax', 'cogs', 'fixed_expense', 'variable_expense', 'acquirer_fee', 'nonrecurring_expense',
  'owner_draw', 'loan_payment', 'owner_contribution', 'loan_received'
));

INSERT INTO chart_of_account (store_id, name, dre_group)
SELECT s.id, c.name, c.grp
FROM store s
CROSS JOIN (VALUES
  -- Impostos sobre vendas
  ('Impostos sobre vendas (Simples / DAS)', 'sales_tax'),
  -- Fixas: o valor quase não muda, vendendo muito ou pouco
  ('Aluguel', 'fixed_expense'),
  ('Energia elétrica', 'fixed_expense'),
  ('Água', 'fixed_expense'),
  ('Internet e telefone', 'fixed_expense'),
  ('Salários e encargos (registrados)', 'fixed_expense'),
  ('Contador', 'fixed_expense'),
  ('Sistemas e assinaturas', 'fixed_expense'),
  ('Taxas e impostos fixos (IPTU, alvará)', 'fixed_expense'),
  -- Variáveis: acompanham o movimento
  ('Freelancers e extras', 'variable_expense'),
  ('Material de limpeza', 'variable_expense'),
  ('Descartáveis e embalagens', 'variable_expense'),
  ('Manutenção e consertos', 'variable_expense'),
  ('Marketing e divulgação', 'variable_expense'),
  ('Tarifas bancárias', 'variable_expense'),
  -- Não recorrentes
  ('Advogado e processos', 'nonrecurring_expense'),
  ('Multas e despesas extraordinárias', 'nonrecurring_expense')
) AS c(name, grp)
ON CONFLICT (store_id, name) DO NOTHING;
