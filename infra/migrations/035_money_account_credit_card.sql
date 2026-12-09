-- Cartão de crédito como conta: compra no cartão sai dele (saldo fica negativo =
-- fatura a pagar); pagar a fatura é transferir do banco para o cartão.
ALTER TABLE money_account DROP CONSTRAINT IF EXISTS money_account_kind_check;
ALTER TABLE money_account ADD CONSTRAINT money_account_kind_check
  CHECK (kind IN ('drawer', 'safe', 'bank', 'owner', 'credit_card', 'other'));
