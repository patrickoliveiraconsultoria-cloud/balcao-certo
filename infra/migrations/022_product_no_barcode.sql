-- Produto que não tem código de barras de verdade (dose, gelo, porção, combo
-- sem GTIN): marcado assim, pode ser cadastrado sem código e sai do alerta de
-- "cadastro incompleto" do painel (item #9).
ALTER TABLE product ADD COLUMN no_barcode boolean NOT NULL DEFAULT false;
