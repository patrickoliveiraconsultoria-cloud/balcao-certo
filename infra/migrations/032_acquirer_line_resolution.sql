-- Conciliação da maquininha: linha que não bateu pode ser resolvida à mão —
-- ligada a uma venda do caixa (status matched) ou marcada como conferida sem
-- venda (status resolved), sempre com um motivo e quem resolveu.
ALTER TABLE acquirer_settlement_line DROP CONSTRAINT IF EXISTS acquirer_settlement_line_status_check;
ALTER TABLE acquirer_settlement_line
  ADD CONSTRAINT acquirer_settlement_line_status_check CHECK (status IN ('matched', 'unmatched', 'resolved'));

ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS resolution_note text;
ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES app_user(id);
ALTER TABLE acquirer_settlement_line ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

-- Reimportar o mesmo período não duplica: a venda é achada pelo identificador do arquivo.
CREATE INDEX IF NOT EXISTS idx_acquirer_settlement_line_external ON acquirer_settlement_line (external_id);
