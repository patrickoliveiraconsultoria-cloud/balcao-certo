# Pata Beer ERP — Status do projeto

> Documento de referência pra retomar o trabalho sem precisar reler a conversa inteira.
> Atualizado em 2026-11-18. Ver docs/PENDING_ADJUSTMENTS.md pros ajustes pedidos e ainda não feitos.

## Arquitetura

Monorepo pnpm workspaces + Turborepo em C:\Users\patab\projects\pata-beer-erp.

```
apps/
  pdv-desktop/   Tauri 2 (Rust + React/Vite) - caixa, offline-first, SQLite local (WAL)
  backend/       NestJS 12 + PostgreSQL 16 - API REST, sync, OCR, auth
  web/           Next.js - painel administrativo (desktop + mobile)
packages/
  shared-types/  Schemas Zod compartilhados entre backend/web/pdv
infra/
  migrations/    001 a 017 - sempre rodadas via psql direto, sem ORM
```

### Rodando em desenvolvimento (ambiente atual)

- Postgres: servico nativo do Windows (postgresql-x64-16, start automatico). Banco pata_beer, usuario pata_beer / senha pata_beer_dev. psql em C:\Program Files\PostgreSQL\16\bin\psql.exe.
- Backend: cd apps/backend e pnpm start:dev -> porta 3001 (le apps/backend/.env, DATABASE_URL=postgres://pata_beer:pata_beer_dev@localhost:5432/pata_beer).
- Web: cd apps/web e pnpm dev -> porta 3000.
- PDV: cd apps/pdv-desktop e pnpm tauri dev -> abre janela nativa (dev mode, precisa de Rust/Node instalados - nao e o instalador final, ver pendencia de producao).
- Em todos os casos, antes de rodar pnpm e preciso recompor o PATH (Path da Machine + da User) - o PATH padrao da sessao nao inclui pnpm/node globais nesta maquina.
- Cuidado: rodar "pnpm --filter backend build" manualmente enquanto o start:dev esta de pe pode corromper o dist/ (condicao de corrida). Se acontecer ("Cannot find module .../dist/app.module.js"), um touch trivial em qualquer arquivo do backend dispara rebuild limpo.

## O que ja esta construido e confirmado

### PDV (caixa)
- Login por usuario/senha ou PIN.
- Venda avulsa e comanda (abre com nome do cliente/mesa).
- Busca de produto por codigo de barras (leitor USB/HID) ou nome, com navegacao por setas.
- Grade de produtos em destaque - ordenada pelos mais vendidos de verdade (soma de SALE_OUT no ledger), nao alfabetica.
- Campo de quantidade antes de bipar/tocar (evita editar depois na linha do carrinho).
- Combos: baixa automatica de cada componente cadastrado (combo_item) via COMBO_COMPONENT_OUT.
- Pagamento unificado: escolhe a forma -> digita o valor (pre-preenchido com o que falta, editavel) -> confirma. Permite dividir a venda em qualquer combinacao de formas (dois cartoes, debito+debito, cartao+pix etc.) - sem disclosure escondida.
- Dinheiro: calcula troco (campo e "quanto o cliente entregou", nao o valor aplicado a venda).
- Debito/credito: pede bandeira; pix/fiado seguem o mesmo fluxo de valor.
- Fiado: busca cliente/funcionario (mesmo cadastro - funcionario tem employeeUserId preenchido = "vale de produto").
- Divisor de conta (calculadora de "quanto cada um paga", nao gera pagamentos separados).
- Recibo de venda sob demanda (botao "Gerar recibo" apos a venda, nao abre sozinho) - formatado pra termica 80mm, usa impressao nativa do Windows via window.print() com CSS que isola so o recibo.
- Abertura de caixa: obrigatoria antes de vender (troco inicial sugerido a partir do ultimo fechamento); o troco entra no esperado em dinheiro do fechamento.
- Fechamento de caixa: compara esperado (soma sale_payment por forma/bandeira desde o ultimo fechamento) com o contado, grava diferenca por linha.
- Taxas de adquirente: agora aplicadas de verdade - ao confirmar debito/credito/pix, o PDV consulta a tabela local de acquirer_fee_rule (sincronizada do painel) por forma+bandeira e ja snapshota bruto/liquido/taxa no sale_payment, sem o atendente calcular nada.
- Promocoes: preco com desconto ja sai aplicado na busca/grade quando ha uma promocao ativa pro produto (sync de promotion, comparacao de data feita em Rust).
- Estoque: ajuste pontual de um produto so (sem precisar de contagem inteira) + zerar negativo + zerar tudo, todos com motivo obrigatorio registrado no ledger e no audit log.

### Backend / Painel web
- Produtos: CRUD, categorias (com "+ nova categoria" inline), combos, importacao em lote (planilha/PDF com IA de visao pra lista de precos - nao e a mesma coisa que a importacao de nota de compra por foto), campos fiscais opcionais (NCM/CEST/Origem ICMS), e agora exige preco de compra/venda/codigo de barras no cadastro manual (a importacao em lote nao e afetada por essa exigencia).
- Fornecedores: CRUD + busca automatica de razao social/telefone por CNPJ (BrasilAPI/Receita Federal) + campos de inscricao estadual/contato/vendedor (manuais, sem fonte publica) + CNPJ obrigatorio.
- Clientes: CRUD + fiado (ledger), CPF/CNPJ obrigatorio (sem autopreenchimento - nao existe API publica legitima que devolva dados de pessoa fisica so a partir do CPF).
- Compras: lancamento manual (com data da compra, vencimento, forma de pagamento) e por foto/PDF de nota (IA de visao, precisa de ANTHROPIC_API_KEY no .env do backend - ver pendencias), com tela de revisao antes de confirmar; aprendizado incremental de matching (supplier_product_alias).
- Estoque: ledger append-only (stock_movement), contagem completa com reconciliacao, ajuste pontual, zerar negativo/tudo.
- Financeiro:
  - Plano de contas (cadastro de contas nomeadas, cada uma presa a um grupo de DRE: receita/CMV/despesa fixa/despesa variavel/taxa de adquirente).
  - Contas a pagar/receber: cadastro avulso (fora de recorrente) + despesas recorrentes (geram a proxima ocorrencia sozinhas ao serem pagas) + baixa de pagamento completa (data, forma, "de qual conta saiu") + estornar pagamento (sem apagar historico) + excluir lancamento (so se nao tiver pagamento).
  - DRE mensal (receita - CMV - despesas - taxa de adquirente = lucro liquido).
  - Adquirentes + taxas por forma de pagamento e bandeira (debito/credito x Visa/Master/Elo).
  - Conciliacao bancaria (OFX/CSV, auto-match por valor+data).
  - Conciliacao de cartao/pix com a maquininha (hoje: InfinitePay, CSV) - casa cada venda com o sale_payment correspondente e aponta o prazo de deposito (D+0/D+1), destacando desvios.
- Promocoes: desconto em %, R$ ou preco final direto, com data de inicio e fim (ou indeterminado); mostra % de desconto e margem resultante; aplica de verdade no PDV.
- Relatorios: resumo de vendas (com comparativo vs. periodo anterior), por funcionario/hora/dia da semana/categoria, curva ABC, formas de pagamento, taxas de adquirente, pagamentos a fornecedores, historico de fechamento de caixa, giro x margem (grafico com linhas de referencia na media + explicacao em texto simples por quadrante), sugestao de pedido de compra (com filtro por fornecedor e produto), compras por fornecedor rankeado, por plano de contas.
- Exportacao: Excel (via exceljs, com logo da loja embutido, cabecalho em negrito, linhas alternadas, colunas auto-dimensionadas) e PDF (via jspdf, logo real + cabecalho + rodape com pagina/data) - aplicado a todos os relatorios exportados.
- Dashboard (Home): comparativo hoje/ontem, semana atual/anterior, mes atual/anterior.
- Sidebar retratil (icones only) com preferencia salva.
- Auditoria completa (audit_log, before/after em toda escrita relevante).

### Sincronizacao PDV <-> Backend
- Push idempotente (sync_processed_event), pull incremental de catalogo + snapshot completo de comboItems/customers/promotions/acquirers/acquirerFeeRules.
- cash_movement (aporte/retirada de caixa) sincroniza e, se for retirada com descricao, ja cria a despesa paga automaticamente no financeiro (ver pendencia sobre isso nao aparecer na tabela de fechamento ainda).

## Migrations aplicadas (infra/migrations/)

001 schema inicial - 004 card_brand em sale_payment - 005 cash_closing - 006 recurring_expense + conciliacao bancaria - 008 cash_movement - 009 description em account_payable_receivable - 010 chart_of_account - 011 promotions - 012 acquirer_settlement (conciliacao de cartao) - 013 promotion final_price - 014 payment reversal (account_note/reversed_at) - 015 acquirer_fee_rule card_brand - 016 supplier fiscal fields (state_registration/contact_name/salesperson_name) - 017 product fiscal fields (ncm/cest/icms_origin) - 018 cash_opening (abertura de caixa + opening_id/opening_amount em cash_closing) - 019 note em cash_closing (justificativa de diferenca) - 020 e-mail do fechamento (store.closing_report_emails + fila em cash_closing) - 021 contas financeiras e livro-razao (money_account, money_movement, financial_transaction.money_account_id) - 022 product.no_barcode - 023 store.purchase_cycle_days.

## Limitacoes conhecidas / gaps (nao sao bugs, sao escopo nao coberto ainda)

- Producao: tudo roda so nesta maquina, em modo desenvolvimento. PDV nao foi empacotado como instalador real (tauri build). Painel web so acessivel via localhost (nao tem dominio/hospedagem). Sem backup configurado no Postgres - se o disco falhar, perde tudo.
- OCR de nota de compra por foto/PDF: precisa de ANTHROPIC_API_KEY no .env do backend - ainda nao configurada.
- Ver docs/PENDING_ADJUSTMENTS.md pra tudo que foi pedido e ainda nao implementado (abertura de caixa, comandas, dashboard "Hoje" com grafico, aporte/retirada no fechamento, controle de dinheiro especie entre caixas, etc.)
