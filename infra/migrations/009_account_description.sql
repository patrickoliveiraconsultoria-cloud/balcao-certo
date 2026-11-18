-- Campo de texto livre pra identificar uma conta sem contraparte formal
-- (ex.: retirada de caixa com descrição "pagamento fornecedor gelo") —
-- dre_category continua sendo só a classificação fixa (fixed_expense,
-- variable_expense, cogs...), nunca texto livre.
ALTER TABLE account_payable_receivable ADD COLUMN description text;
