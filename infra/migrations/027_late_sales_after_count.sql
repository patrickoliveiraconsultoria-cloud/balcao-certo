-- Hora em que cada item da contagem foi contado. Vendas do caixa que chegam
-- atrasadas mas aconteceram antes dessa hora já estão refletidas na prateleira
-- contada e não podem descontar o estoque de novo (ver sync.service.ts).
-- Linhas antigas ficam NULL (usa a hora em que a contagem foi finalizada).
ALTER TABLE inventory_count_item ADD COLUMN IF NOT EXISTS counted_at timestamptz;
ALTER TABLE inventory_count_item ALTER COLUMN counted_at SET DEFAULT now();
