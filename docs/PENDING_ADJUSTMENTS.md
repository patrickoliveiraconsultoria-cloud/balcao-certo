# Ajustes pendentes - Pata Beer ERP

> Lista levantada pelo usuario apos testar o sistema ao vivo, em 2026-11-18.
> Ver docs/PROJECT_STATUS.md pra entender o que ja existe antes de mexer em cada item.
> Notas tecnicas minhas estao entre colchetes [assim] - sao pistas, nao solucoes prontas, servem pra quem pegar isso depois nao perder tempo redescobrindo onde fica cada coisa.

## PDV

### 1. Abertura de caixa - RESOLVIDO (2026-11-18)
Turno = abertura -> fechamento. Depois do login, se nao ha turno aberto, Venda/Comandas mostram a tela "Abrir caixa" (troco inicial, pre-preenchido com o dinheiro contado no ultimo fechamento, editavel). O troco entra no esperado da linha Dinheiro do fechamento; fechar encerra o turno. Abertura sincroniza (evento cash_opening, migration 018) e o Historico de fechamento no painel mostra quem abriu, quando e com quanto. O fechamento agora tambem grava quem fechou (antes ia employee_id nulo).
[cash_opening.suggested_amount guarda o valor sugerido: a diferenca pro valor aberto e o dinheiro que saiu da gaveta entre turnos - base pro item 6.]

### 2. Comandas - fechamento e controle - RESOLVIDO (2026-11-18)
Causa da diferenca no fechamento: closeTab() gravava TODO fechamento de comanda como "cash", qualquer que fosse a forma real. Agora a comanda fecha pelo mesmo painel de pagamento da venda avulsa (components/PaymentPanel.tsx: forma, bandeira, taxa, troco, fiado, divisao), mostra os itens lancados, e o Rust valida (close_sale/create_sale): pagamento cobrindo o total, cliente obrigatorio no fiado, comanda ja fechada nao fecha/recebe item de novo. Fiado em comanda agora lanca no fiado do cliente (antes nao lancava) e o customer_id chega ao backend (upsert de sale passou a atualizar customer_id).
Nova aba "Vendas efetuadas" no PDV: avulsas + comandas fechadas, com hora, atendente, forma de pagamento e itens; filtro Turno atual (desde o ultimo fechamento) / Hoje; totais por forma no topo.
[get_today_sales comparava a data UTC com a data local - vendas depois das 21h caiam no dia seguinte. Corrigido junto.]

### 3. Tela "Hoje" (dashboard do PDV) - RESOLVIDO (2026-11-18)
Nova tela (DashboardScreen + comando get_today_dashboard em commands/dashboard.rs): total do dia em destaque com variacao vs. ontem ate o mesmo horario, vendas fechadas, ticket medio, comandas em aberto (valor que ainda nao entrou no caixa), barras por forma de pagamento (valor + %), colunas de vendas por hora (com hover) e top 5 produtos do dia. Datas em horario local (antes vendas apos 21h caiam no dia seguinte).

### 4. Fechamento de caixa - varios pontos - RESOLVIDO (2026-11-18)
Feito:
- **Aporte/retirada**: listados na tela de fechamento (hora, tipo, descricao, quem lancou, valor) + bloco "Dinheiro esperado na gaveta" (troco inicial + vendas em dinheiro + aportes - retiradas).
- **Taxas por bandeira**: confirmado - a conferencia agrupa por forma + bandeira (ex.: Credito Mastercard e Credito Visa em linhas separadas). A taxa nao entra no fechamento de proposito: confere-se o valor BRUTO, que e o que a maquininha mostra no relatorio do dia; a taxa e aplicada no sale_payment (liquido) e aparece no DRE/conciliacao.
- **Fiado**: saiu da conferencia (nao e dinheiro na gaveta); aparece so como linha informativa.
- **"+ adicionar linha"**: servia pra registrar forma/bandeira que a maquininha mostra e o sistema nao esperava. Mantido, mas recolhido em "Contei uma forma que nao esta na lista" com explicacao; o X so aparece em linha adicionada a mao (remover linha esperada zerava o contado sem avisar).
- **Contagem cega**: o contado vinha pre-preenchido com o esperado - bastava clicar Fechar pra "bater", entao quebra nunca aparecia. Agora comeca vazio e todas as linhas precisam ser preenchidas.
- **Fechar com diferenca**: continua permitido (o turno precisa terminar), mas exige justificativa escrita (validado no Rust), que sincroniza (migration 019) e aparece no historico e no alerta.
- **Historico**: Relatorios > Financeiro > "Historico de fechamento de caixa" (agora com abertura, quem fechou e justificativa).
- **Red flag de quebra de caixa**: card no topo do painel principal com fechamentos com diferenca nos ultimos 30 dias - onde foi (forma/bandeira, esperado x contado), sobra/falta, quem abriu/fechou e justificativa.
- **Envio automatico por e-mail**: cada fechamento sincronizado vira um e-mail (turno, quem abriu/fechou, troco, conferencia por forma/bandeira, aportes/retiradas, justificativa; assunto ja diz se bateu). Fila no backend (notifications/closing-email.service.ts) a cada 1 min, fora do sync, ate 5 tentativas. Destinatarios em Configuracoes > "E-mail do fechamento" (com e-mail de teste e reenvio). Migration 020.
  [ACAO DO USUARIO: preencher SMTP_HOST/PORT/USER/PASS no apps/backend/.env (ver .env.example) e reiniciar o backend; depois cadastrar os destinatarios no painel e clicar em "Enviar e-mail de teste".]
  [WhatsApp ficou pra depois - so via API oficial da Meta (WhatsApp Business), que exige verificacao da empresa e templates aprovados.]

### 5. Vendas com estoque negativo - RESOLVIDO (2026-11-18)
Card de alerta no painel principal (NegativeStockCard + GET /dashboard/negative-stock): produtos ativos com estoque atual < 0 e venda nos ultimos 30 dias, com estoque no sistema, quantidade vendida no periodo, ultima venda, ultima compra e ultima contagem/ajuste (pra achar a causa: compra nao lancada ou item nunca contado). Link pra tela de Estoque. O PDV continua sem bloquear a venda.
[A coluna "Estoque" da planilha do sistema antigo (item 8) nao foi importada - por isso quase todo produto parte de estoque 0 e vai ficar negativo na primeira venda ate uma contagem inicial. Vale fazer a contagem inicial (Estoque > contagem completa) ou decidir importar aquela coluna como estoque inicial.]

## Painel Web

### 6. Controle de dinheiro em especie entre caixas - RESOLVIDO (2026-11-19)
Contas financeiras + livro-razao (migration 021; desenho em docs/superpowers/specs/2026-11-18-controle-de-especie-design.md):
- Cadastro de contas (gaveta por caixa automatica, cofre, bancos, "Dinheiro com o dono"), saldo por conta, extrato, transferencias e acertos com motivo - painel em Financeiro > "Contas e saldos".
- Fechamento sincronizado lanca vendas em dinheiro e sobra/falta na gaveta; troca de turno no PDV pergunta pra onde foi (ou de onde veio) a diferenca; aporte pergunta de onde veio; retirada escolhe "Pagar despesa" ou "Entregar para".
- Prestacao de contas do dono: saldo a explicar + idade; acoes "paguei conta em aberto", "paguei outra despesa", "depositei/guardei", "uso pessoal". Uso pessoal fica fora das despesas e aparece no DRE como "Retiradas dos socios".
- Dashboard: card de saldos + alerta de dinheiro com o dono sem prestacao de contas (vermelho a partir de 7 dias).
[Fica pra 2a etapa: cartao/pix caindo no banco pela conciliacao; compra paga no ato e despesa criada pela conciliacao bancaria ainda nao lancam movimento na conta.]
[Bug pre-existente achado no caminho: o DRE soma pagamentos estornados como despesa - corrigir junto do item 13.]

### 7. Codigo de barras no cadastro de produto - RESOLVIDO (2026-11-19)
- **Leitor no campo**: o Enter que o leitor USB manda depois do codigo enviava o formulario pela metade; agora o Enter (ou sair do campo) busca o produto e pula pro proximo campo.
- **Dados pelo codigo de barras**: GET /products/barcode-lookup/:ean consulta 1) o proprio catalogo (avisa "ja cadastrado"), 2) Cosmos/Bluesoft se COSMOS_TOKEN estiver no .env (base brasileira, paga), 3) Open Food Facts (publica e gratuita). Achou: preenche o nome e leva o cursor pro preco. Timeout de 5s; falha nunca trava o cadastro.
[Cobertura da Open Food Facts e parcial (no teste: Coca-Cola 2L e 51 Ice achados, 2 de 4). Pra cobertura quase total, assinar a Cosmos e por o token em COSMOS_TOKEN.]

### 8. Importacao de planilha de estoque - RESOLVIDO (2026-11-18)
Causas (confirmadas com "estoque pata beer.csv"): cabecalhos "Valor de Custo"/"Valor de Venda" sem alias; SheetJS lia "4,29" como 429 em CSV; categoria nao era suportada; "SEM GTIN" gravado como codigo de barras real; codigos UPC-A perdiam o zero a esquerda (leitor do PDV nao achava). Corrigido em import.service.ts (+ teste import.service.spec.ts) e categoryName em shared-types. Reimportar a planilha atualiza os 671 produtos existentes (custo/venda/categoria) sem duplicar.
[Pendente: a coluna "Estoque" da planilha nao e importada - seria uma movimentacao de estoque inicial no ledger, decidir se entra.]

### 9. Red flag de cadastro de produto incompleto - RESOLVIDO (2026-11-19)
Card no painel principal (IncompleteProductsCard + GET /dashboard/incomplete-products): produtos ativos sem preco de venda, sem preco de compra (combo nao conta) ou sem codigo de barras, com totais por motivo e link pra cada produto. Novo campo "nao tem codigo de barras" (migration 022): dispensa o codigo no cadastro manual (antes era impossivel cadastrar dose/gelo a mao) e tira o produto do alerta - marcavel no proprio card ou na edicao do produto.

### 10. Promocoes - analise de resultado - RESOLVIDO (2026-11-19)
Em Promocoes, cada promocao (ativa ou encerrada - antes as encerradas sumiam da lista) tem "Ver resultado": compara a janela da promocao com o mesmo numero de dias logo antes, por dia (vendido, faturamento, lucro) com variacao %, grafico diario antes x durante e texto de analise - cedo demais (<3 dias), puxou venda (>= +10%; avisa se o lucro caiu = desconto alto), nao mudou ou caiu (lista: pouco tempo, pouca divulgacao, produto que nao e gatilho de saida). GET /promotions/:id/analysis; regra em promotion-analysis.ts com testes.

### 11. Importacao de nota por foto - falta configuracao (nao e bug de codigo)
Erro reportado: precisa de `ANTHROPIC_API_KEY` configurada no `.env` do backend pra a IA de visao funcionar. **Isso e uma acao do usuario** (obter e configurar a chave), nao um ajuste de codigo - mas vale confirmar que, uma vez configurada, o fluxo funciona ponta a ponta.

### 12. Sugestao de pedido de compra - RESOLVIDO (2026-11-19)
- Filtro por **categoria** (alem de fornecedor e produto).
- **Ciclo de compra configuravel** na propria tela (padrao 7 dias, salvo na loja - migration 023). Nova coluna "Media por ciclo" = total vendido no periodo / numero de ciclos no periodo (ex.: 14 dias analisados, ciclo de 7, vendeu 28 -> 14 por ciclo).
- Decisao: a sugestao passa a repor o suficiente pra **um ciclo de compra** (antes cobria o periodo analisado inteiro); estoque negativo conta como 0 pra nao inflar o pedido.

### 13. Contas a pagar/receber - RESOLVIDO (2026-11-19)
- **Pago no ato**: no cadastro, "Ja foi pago/recebido" escolhe a conta de origem/destino e a forma e da baixa junto (na data informada).
- **Credor diverso** (energia, internet, contador): opcao "Outro credor" com sugestao dos credores ja usados (lancamentos e recorrentes) + busca por credor/descricao/categoria na lista. Decisao: sem cadastro proprio de credor por enquanto - o nome do credor fica na descricao e o historico vira autocompletar; se crescer, vira cadastro.
- **Conta de origem obrigatoria**: resolvido no item 6.
- **Estorno**: modal proprio (valor, data, conta) no lugar do confirm() do navegador; estornar devolve o dinheiro a conta de origem.
- **Plano de contas**: botao "+" ao lado da categoria cria uma nova (nome + grupo do DRE) sem sair da tela.
- **Bug corrigido junto**: DRE, relatorio por plano de contas e pagamentos a fornecedores somavam pagamentos estornados (no banco de dev o DRE do mes estava R$ 150 acima).
