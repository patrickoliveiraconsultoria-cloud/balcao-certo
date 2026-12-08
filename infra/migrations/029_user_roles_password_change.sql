-- Usuários: senha provisória obriga a trocar no primeiro acesso (painel e caixa).
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- Cargos padrão de toda loja: Admin (dono) já existe; Gerente vê tudo;
-- Atendente só usa o caixa (sem painel e sem a aba "Hoje").
INSERT INTO role (store_id, name)
SELECT s.id, r.name FROM store s CROSS JOIN (VALUES ('Gerente'), ('Atendente')) AS r(name)
WHERE NOT EXISTS (SELECT 1 FROM role x WHERE x.store_id = s.id AND x.name = r.name);
