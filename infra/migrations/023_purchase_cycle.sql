-- Ciclo de compra da loja (de quantos em quantos dias repõe — item #12): a
-- sugestão de pedido repõe o suficiente pra um ciclo e mostra a média de venda
-- por ciclo ao lado do total do período analisado.
ALTER TABLE store ADD COLUMN purchase_cycle_days integer NOT NULL DEFAULT 7 CHECK (purchase_cycle_days BETWEEN 1 AND 90);
