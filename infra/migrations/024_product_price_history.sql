-- Histórico de custo e preço de venda: cada mudança (manual no painel ou pela
-- entrada de nota/compra) vira uma linha aqui, e o produto guarda a data da
-- última mudança de cada um para mostrar no cadastro.
ALTER TABLE product ADD COLUMN IF NOT EXISTS cost_changed_at timestamptz;
ALTER TABLE product ADD COLUMN IF NOT EXISTS price_changed_at timestamptz;

CREATE TABLE IF NOT EXISTS product_price_history (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES store(id),
  product_id    uuid NOT NULL REFERENCES product(id),
  field         text NOT NULL CHECK (field IN ('cost', 'price')),
  old_value     numeric(14,4),
  new_value     numeric(14,4) NOT NULL,
  source        text NOT NULL CHECK (source IN ('manual', 'purchase', 'create')),
  reference_id  uuid,          -- compra (nota) que mudou o custo
  user_id       uuid,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_price_history_product ON product_price_history (product_id, created_at DESC);
