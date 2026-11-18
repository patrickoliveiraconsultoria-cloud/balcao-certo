-- Plano de contas: cadastro de categorias financeiras nomeadas pelo
-- lojista (ex.: "Energia elétrica", "Gelo e carvão"), cada uma presa a
-- um dos grupos que alimentam o DRE. Substitui o dropdown de 3 opções
-- fixas que a tela de Contas usava antes — o nome específico é o que
-- aparece no relatório por plano de contas; o dre_group é o que soma
-- pro fechamento do mês.
CREATE TABLE chart_of_account (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id   uuid NOT NULL REFERENCES store(id),
  name       text NOT NULL,
  dre_group  text NOT NULL CHECK (dre_group IN ('revenue', 'cogs', 'fixed_expense', 'variable_expense', 'acquirer_fee')),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, name)
);

ALTER TABLE account_payable_receivable ADD COLUMN chart_of_account_id uuid REFERENCES chart_of_account(id);

-- Semente: cada loja já existente ganha as 3 contas padrão equivalentes
-- aos buckets que a tela antiga usava — cadastro não começa vazio.
INSERT INTO chart_of_account (store_id, name, dre_group)
SELECT id, 'Custo de mercadoria (CMV)', 'cogs' FROM store
UNION ALL
SELECT id, 'Despesa fixa', 'fixed_expense' FROM store
UNION ALL
SELECT id, 'Despesa variável', 'variable_expense' FROM store;

-- Retroliga contas já lançadas à conta padrão equivalente ao dre_category que já tinham.
UPDATE account_payable_receivable a
SET chart_of_account_id = c.id
FROM chart_of_account c
WHERE c.store_id = a.store_id
  AND a.chart_of_account_id IS NULL
  AND (
    (a.dre_category = 'cogs' AND c.name = 'Custo de mercadoria (CMV)') OR
    (a.dre_category = 'fixed_expense' AND c.name = 'Despesa fixa') OR
    (a.dre_category = 'variable_expense' AND c.name = 'Despesa variável')
  );
