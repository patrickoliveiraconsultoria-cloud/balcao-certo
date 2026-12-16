-- Avarias e perdas (quebrou, furou, venceu...): usam o tipo LOSS que já existia
-- no estoque. Guardamos quem registrou, a observação e o custo do produto no dia,
-- para saber quanto a perda custou em R$ (entra no DRE junto do custo da mercadoria).
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES app_user(id);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS unit_cost numeric(14,4);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS note text;
CREATE INDEX IF NOT EXISTS idx_stock_movement_loss ON stock_movement (store_id, created_at_client) WHERE type = 'LOSS';
