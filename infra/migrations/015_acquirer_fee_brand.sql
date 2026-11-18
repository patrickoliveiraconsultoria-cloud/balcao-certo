-- Taxa de adquirente varia por bandeira, não só por forma de pagamento —
-- débito Visa tem taxa diferente de débito Elo, por exemplo. card_brand
-- fica nulo pra pix (que não tem bandeira).
ALTER TABLE acquirer_fee_rule ADD COLUMN card_brand text;
