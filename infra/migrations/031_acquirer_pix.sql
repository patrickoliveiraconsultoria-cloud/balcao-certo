-- Relatório novo da maquininha traz Pix junto com débito e crédito: a
-- conciliação da maquininha passa a casar Pix também.
ALTER TABLE acquirer_settlement_line DROP CONSTRAINT IF EXISTS acquirer_settlement_line_payment_type_check;
ALTER TABLE acquirer_settlement_line
  ADD CONSTRAINT acquirer_settlement_line_payment_type_check CHECK (payment_type IN ('debit', 'credit', 'pix'));
