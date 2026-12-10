-- Retirada do caixa vira saldo para compras: uma retirada pode pagar várias
-- compras (abatendo aos poucos), sem limite de data.
ALTER TABLE cash_movement ADD COLUMN IF NOT EXISTS purpose text CHECK (purpose IN ('expense', 'transfer'));
UPDATE cash_movement SET purpose = CASE WHEN account_payable_receivable_id IS NOT NULL OR purchase_id IS NOT NULL THEN 'expense' ELSE 'transfer' END
WHERE purpose IS NULL AND type = 'withdrawal';

CREATE TABLE IF NOT EXISTS cash_movement_purchase (
  cash_movement_id uuid NOT NULL REFERENCES cash_movement(id),
  purchase_id      uuid NOT NULL REFERENCES purchase(id),
  amount           numeric(14,2) NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cash_movement_id, purchase_id)
);
INSERT INTO cash_movement_purchase (cash_movement_id, purchase_id, amount)
SELECT cm.id, cm.purchase_id, p.total_value FROM cash_movement cm JOIN purchase p ON p.id = cm.purchase_id
ON CONFLICT DO NOTHING;

-- Lembrar a embalagem do produto por fornecedor (caixa com 12 = 12 unidades).
ALTER TABLE supplier_product_alias ADD COLUMN IF NOT EXISTS units_per_pack numeric(12,3);

-- Retirada que não era para compra (ex.: despesa de gelo): sai da lista de saldo.
ALTER TABLE cash_movement ADD COLUMN IF NOT EXISTS purchase_balance_closed_at timestamptz;
