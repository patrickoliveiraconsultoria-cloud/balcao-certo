-- Compra paga com uma retirada do caixa feita no PDV: liga a retirada à compra
-- (a despesa avulsa da retirada dá lugar à compra, sem descontar duas vezes).
ALTER TABLE cash_movement ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES purchase(id);
