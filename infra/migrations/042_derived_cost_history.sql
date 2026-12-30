-- Custo que veio de outro produto (caixa → solto, garrafa → dose, receita do
-- copão) também entra no histórico, com origem própria.
ALTER TABLE product_price_history DROP CONSTRAINT IF EXISTS product_price_history_source_check;
ALTER TABLE product_price_history ADD CONSTRAINT product_price_history_source_check
  CHECK (source IN ('manual', 'purchase', 'create', 'derived'));
CREATE INDEX IF NOT EXISTS idx_purchase_item_product ON purchase_item (product_id);
