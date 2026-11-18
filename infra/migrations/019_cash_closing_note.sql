-- Justificativa do fechamento de caixa: o PDV exige quando alguma linha
-- tem diferença (sobra/falta). Aparece no alerta de quebra de caixa do
-- painel e no histórico de fechamentos.
ALTER TABLE cash_closing ADD COLUMN note text;
