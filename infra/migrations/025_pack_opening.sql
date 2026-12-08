-- "Abrir" produto fechado: maço → cigarros soltos, pacote de seda → folhas,
-- garrafa → ml abertos para dose/copão. O produto fechado diz o que vira ao
-- ser aberto (pack_child_*). Garrafas viram um produto "ABERTA (ml)" que não
-- aparece no PDV (pdv_hidden) e do qual as doses descontam os ml.
ALTER TABLE product ADD COLUMN IF NOT EXISTS pack_child_product_id uuid REFERENCES product(id);
ALTER TABLE product ADD COLUMN IF NOT EXISTS pack_child_qty numeric(14,4);
ALTER TABLE product ADD COLUMN IF NOT EXISTS pdv_hidden boolean NOT NULL DEFAULT false;

-- OPEN_OUT: sai 1 fechado · OPEN_IN: entram os soltos/ml · OPEN_DIFF: ao abrir
-- garrafa nova, o que o sistema ainda achava que tinha na anterior (sobra ou falta).
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_type_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_type_check CHECK (type IN (
  'SALE_OUT', 'PURCHASE_IN', 'COMBO_COMPONENT_OUT',
  'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'INVENTORY_ADJUST', 'LOSS',
  'OPEN_OUT', 'OPEN_IN', 'OPEN_DIFF'
));
