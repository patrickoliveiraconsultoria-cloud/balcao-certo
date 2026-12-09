-- Entradas do extrato bancário conferidas com as vendas da maquininha: cada
-- venda da maquininha guarda em qual linha do banco o dinheiro caiu (depósito
-- por venda ou um depósito com o total do dia/fim de semana).
ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS bank_line_id uuid REFERENCES bank_statement_line(id) ON DELETE SET NULL;
ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS received_on date;
CREATE INDEX IF NOT EXISTS idx_acquirer_settlement_line_bank_line ON acquirer_settlement_line (bank_line_id);

-- Com o que a linha do banco foi conferida: pagamento do financeiro ou recebimento da maquininha.
ALTER TABLE bank_statement_line ADD COLUMN IF NOT EXISTS match_kind text CHECK (match_kind IN ('payment', 'acquirer'));
UPDATE bank_statement_line SET match_kind = 'payment' WHERE status = 'matched' AND match_kind IS NULL;
