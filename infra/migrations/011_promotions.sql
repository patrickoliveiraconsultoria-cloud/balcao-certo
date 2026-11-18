-- Promoção: desconto (percentual ou valor fixo) aplicado a um produto, com
-- prazo determinado (ends_at) ou indeterminado (ends_at NULL). O PDV recebe
-- o snapshot das promoções ativas no sync/pull (full snapshot, igual
-- combo_item) e aplica o preço com desconto direto na busca de produto —
-- a venda nasce já com o preço promocional, sem round-trip ao servidor.
CREATE TABLE promotion (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id       uuid NOT NULL REFERENCES store(id),
  product_id     uuid NOT NULL REFERENCES product(id),
  discount_type  text NOT NULL CHECK (discount_type IN ('percent', 'fixed_amount')),
  discount_value numeric(10,4) NOT NULL CHECK (discount_value > 0),
  starts_at      timestamptz NOT NULL DEFAULT now(),
  ends_at        timestamptz,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_promotion_product ON promotion (product_id, active);
