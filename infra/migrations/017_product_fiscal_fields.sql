-- Dados fiscais/tributários básicos do produto, pra emissão de nota mais pra
-- frente — ficam opcionais aqui (nem toda loja tem a mão na hora do
-- cadastro), diferente dos dados básicos (preço de compra/venda/código de
-- barras), que passam a ser obrigatórios só no cadastro manual avulso
-- (apps/web/src/app/products/page.tsx), não no lote via planilha/PDF.
ALTER TABLE product ADD COLUMN ncm text;
ALTER TABLE product ADD COLUMN cest text;
ALTER TABLE product ADD COLUMN icms_origin text;
