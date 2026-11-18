-- Promoção ganha um terceiro jeito de cadastrar: em vez de só desconto (%
-- ou R$), dá pra digitar direto o preço final de venda — o sistema calcula
-- o desconto e a margem resultante a partir disso (ver catalog.rs no PDV e
-- a tela de Promoções no painel).
DO $$
DECLARE
  con_name text;
BEGIN
  SELECT conname INTO con_name FROM pg_constraint
  WHERE conrelid = 'promotion'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%discount_type%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE promotion DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE promotion ADD CONSTRAINT promotion_discount_type_check CHECK (discount_type IN ('percent', 'fixed_amount', 'final_price'));
