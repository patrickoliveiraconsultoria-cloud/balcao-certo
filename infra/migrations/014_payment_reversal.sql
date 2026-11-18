-- Baixa de pagamento mais completa: de qual "conta" saiu (texto livre —
-- banco X, dinheiro do caixa etc.) e a possibilidade de estornar um
-- pagamento sem apagar o histórico (reversed_at marca, nunca deleta).
ALTER TABLE financial_transaction ADD COLUMN account_note text;
ALTER TABLE financial_transaction ADD COLUMN reversed_at timestamptz;
