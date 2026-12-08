-- Copão/combo com escolha: além dos itens fixos (combo_item), grupos em que
-- a atendente escolhe na hora da venda (ex.: "Sabor do gelo", escolher 3;
-- "Energético": Long One ou Bally). Cada opção diz quanto sai do estoque
-- por escolha (1 gelo, 125 ml de Old...).
CREATE TABLE IF NOT EXISTS combo_choice_group (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  combo_product_id  uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  name              text NOT NULL,
  picks             integer NOT NULL DEFAULT 1 CHECK (picks > 0),
  sort              integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS combo_choice_group_combo_idx ON combo_choice_group (combo_product_id);

CREATE TABLE IF NOT EXISTS combo_choice_option (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    uuid NOT NULL REFERENCES combo_choice_group(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  quantity    numeric(14,3) NOT NULL CHECK (quantity > 0),
  sort        integer NOT NULL DEFAULT 0,
  UNIQUE (group_id, product_id)
);

-- O que foi escolhido em cada item vendido (pra mostrar e pra relatório).
ALTER TABLE sale_item ADD COLUMN IF NOT EXISTS choices jsonb;
ALTER TABLE sale_item ADD COLUMN IF NOT EXISTS choices_label text;
