-- Etapa 6: um cliente pode ser um funcionário da loja (vale de produto
-- descontado depois) — mesmo cadastro de cliente/fiado, só com o vínculo
-- de quem ele é para o PDV poder selecioná-lo direto.
ALTER TABLE customer ADD COLUMN employee_user_id uuid REFERENCES app_user(id);
CREATE INDEX idx_customer_employee ON customer (employee_user_id) WHERE employee_user_id IS NOT NULL;
