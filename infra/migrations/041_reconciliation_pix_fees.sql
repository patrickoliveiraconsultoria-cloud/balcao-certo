-- Parcelas da venda no relatório da maquininha: crédito parcelado tem taxa
-- própria, e a conferência de taxa precisa saber.
ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS installments integer;

-- Pix pago direto na chave da conta (fora da maquininha): não vem no relatório
-- da maquininha, então a entrada do banco é ligada direto à venda Pix do caixa.
ALTER TABLE sale_payment ADD COLUMN IF NOT EXISTS bank_line_id uuid REFERENCES bank_statement_line(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sale_payment_bank_line_idx ON sale_payment (bank_line_id) WHERE bank_line_id IS NOT NULL;

ALTER TABLE bank_statement_line DROP CONSTRAINT IF EXISTS bank_statement_line_match_kind_check;
ALTER TABLE bank_statement_line ADD CONSTRAINT bank_statement_line_match_kind_check
  CHECK (match_kind IN ('payment', 'acquirer', 'created', 'transfer', 'pix_sale'));
