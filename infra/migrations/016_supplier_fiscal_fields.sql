-- Campos que a Receita Federal não devolve (inscrição estadual é cadastro
-- estadual, cada UF tem o seu, sem API pública unificada) e que o lojista
-- digita na mão, mais o contato/vendedor do fornecedor.
ALTER TABLE supplier ADD COLUMN state_registration text;
ALTER TABLE supplier ADD COLUMN contact_name text;
ALTER TABLE supplier ADD COLUMN salesperson_name text;
