-- Bandeira do cartão (Visa, Mastercard, Elo...) é distinta do adquirente
-- (Stone, Cielo...) já modelado em `acquirer` — o caixa escolhe a bandeira
-- na hora da venda para dar velocidade ao atendimento; fica só como
-- informação da transação, não afeta o cálculo de taxas por enquanto.
ALTER TABLE sale_payment ADD COLUMN card_brand text;
