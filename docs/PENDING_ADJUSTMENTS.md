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

### 4. Fechamento de caixa - varios pontos
- **Aporte/retirada**: precisam aparecer na propria tabela/relatorio do fechamento (hoje ficam em `cash_movement`, mas o atendente nao ve isso listado junto das formas de pagamento no momento de fechar/conferir) - incluir descricao e valor na tabela, pro atendente confirmar visualmente que o aporte/retirada foi lancado certo antes de fechar.
- **Taxas por bandeira no fechamento**: o usuario pergunta se a tabela de formas de pagamento do fechamento realmente usa a bandeira pra abater a taxa certa, ou se agrupa tudo por "debito"/"credito" sem diferenciar. [`expected_lines()` em cash_closing.rs ja agrupa por `sp.method, sp.card_brand` - a taxa em si (Onda das "taxas por bandeira") e aplicada no momento do pagamento (ver catalog.rs `get_acquirer_fee`), nao no fechamento. Vale confirmar ao vivo que a bandeira aparece certinho na tela de fechamento e que a taxa aplicada bate com a bandeira escolhida.]
- **Fiado na tabela de fechamento**: fiado aparece na tabela de conferencia de caixa, mas fiado nao e dinheiro que entrou no caixa fisico naquele dia - isso pode causar diferenca "falsa" no fechamento. Avaliar se fiado deveria sair da tabela de conferencia (ou ficar separado, so informativo).
- **Botao "+ adicionar mais uma linha"**: usuario perguntou pra que serve - revisar/explicar ou remover se nao fizer sentido no fluxo atual.
- **Fechar com diferenca**: hoje o fechamento finaliza normalmente mesmo com diferenca (sobra ou falta). Confirmar se esse e o comportamento desejado.
- **Historico de fechamentos**: usuario perguntou se da pra acompanhar os fechamentos pelo painel. [Ja existe: Relatorios > Financeiro > "Historico de fechamento de caixa" - so confirmar que esta sendo usado/encontrado.]
- **Red flag de quebra de caixa**: alerta no painel principal quando um fechamento der diferenca, explicando onde foi a diferenca e se foi pra mais ou pra menos, com um registro historico de "quebra de caixa" pra cruzar com a contagem de estoque depois.
- **Envio automatico do fechamento por WhatsApp/e-mail**: toda vez que um fechamento for finalizado, enviar automaticamente. Importante: a loja tem **2 aberturas e 2 fechamentos por dia, com funcionarios diferentes** - o envio/controle precisa identificar qual turno/funcionario fechou cada um.

### 5. Vendas com estoque negativo
Hoje o PDV libera a venda mesmo com estoque negativo (decisao de arquitetura: nunca bloquear venda por estoque desatualizado). Pedido: aparecer uma red flag no painel principal listando produtos vendidos com estoque negativo, pra conferir o estoque real desses itens.

## Painel Web

### 6. Controle de dinheiro em especie entre caixas
Hoje: cada abertura comeca com um valor X, fecha com X + entradas do dia, e no dia seguinte retira-se o excedente pra manter sempre o mesmo valor de abertura - esse valor retirado "se perde" no controle atual. Pedido: registrar quanto foi efetivamente retirado de um fechamento pra servir de abertura do dia seguinte, e conciliar/lancar onde esse dinheiro retirado foi gasto - pra ter controle financeiro 100% efetivo (especie + cartao + pix), nao so cartao/pix como hoje.

### 7. Codigo de barras no cadastro de produto
- Permitir ler o codigo de barras com o leitor diretamente no campo (hoje e so um input de texto - verificar se autofocus/Enter ja funciona com leitor USB/HID, que digita rapido + Enter).
- Puxar automaticamente os dados do produto a partir do codigo de barras via alguma base nacional (ex: Cosmos/Bluesoft, GS1) - deixando so o preco pra preencher manualmente. [Preciso checar se existe uma API publica/gratuita confiavel pra isso antes de prometer - ao contrario do CNPJ (Receita Federal, ja implementado), bases de codigo de barras no Brasil costumam ser pagas ou com limite de uso.]

### 8. Importacao de planilha de estoque - RESOLVIDO (2026-11-18)
Causas (confirmadas com "estoque pata beer.csv"): cabecalhos "Valor de Custo"/"Valor de Venda" sem alias; SheetJS lia "4,29" como 429 em CSV; categoria nao era suportada; "SEM GTIN" gravado como codigo de barras real; codigos UPC-A perdiam o zero a esquerda (leitor do PDV nao achava). Corrigido em import.service.ts (+ teste import.service.spec.ts) e categoryName em shared-types. Reimportar a planilha atualiza os 671 produtos existentes (custo/venda/categoria) sem duplicar.
[Pendente: a coluna "Estoque" da planilha nao e importada - seria uma movimentacao de estoque inicial no ledger, decidir se entra.]

### 9. Red flag de cadastro de produto incompleto
Alerta no painel principal listando produtos com cadastro pendente (sem preco de compra/venda ou sem codigo de barras).

### 10. Promocoes - analise de resultado
Ao criar/ja ter criado uma promocao, mostrar uma analise comparativa: vendas do produto no periodo COM promocao vs. um periodo equivalente SEM promocao (aumentou ou caiu). Em grafico, numeros e um texto de analise (se nao aumentou, pode ser pouco tempo de promocao, pouca divulgacao, ou produto que nao e bom gatilho de saida). Pode virar uma secao dentro de Promocoes ou um relatorio novo.

### 11. Importacao de nota por foto - falta configuracao (nao e bug de codigo)
Erro reportado: precisa de `ANTHROPIC_API_KEY` configurada no `.env` do backend pra a IA de visao funcionar. **Isso e uma acao do usuario** (obter e configurar a chave), nao um ajuste de codigo - mas vale confirmar que, uma vez configurada, o fluxo funciona ponta a ponta.

### 12. Sugestao de pedido de compra
- Adicionar filtro por **categoria** (hoje so tem fornecedor e produto).
- Quando o periodo analisado for maior que o "padrao de compra" do usuario (ex: analisa 14 dias, mas o padrao de reposicao e a cada 7 dias), mostrar ao lado da quantidade total tambem uma **media ponderada** (total do periodo dividido pelo padrao configuravel) - pra comparar a variacao de um periodo pro outro. O "padrao" (ex: 7 dias) devia ser configuravel no sistema, nao fixo.

### 13. Contas a pagar/receber
- **Primeiro filtro (tipo)**: falta uma opcao "PAGO" - quando a despesa que esta sendo cadastrada ja foi paga no ato, ela devia poder ir direto pro financeiro ja baixada, sem precisar dos 2 passos separados (cadastrar conta + depois dar baixa).
- **Segundo filtro (contraparte)**: contas como energia, internet, contador nao sao nem fornecedor nem cliente - como lancar e buscar o credor certo nesses casos? [Hoje `counterpartyType` aceita `supplier`/`customer`/`acquirer`/`other`, mas "other" so tem a `description` livre, sem um cadastro de credor proprio. Avaliar se precisa de um cadastro simples de "credor diverso" (concessionarias, contador etc.) ou se "other" + description ja resolve com um pouco mais de UI.]
- **Registrar pagamento**: o campo "de qual conta saiu" (hoje opcional) precisa ser **obrigatorio**, pra garantir que a conciliacao financeira funcione certo depois.
- **Excluir/estornar conta ja paga**: depois de paga, nao da pra excluir o lancamento (esperado, ja que tem pagamento - precisa estornar primeiro). Mas ao clicar em estornar, ainda abre um dropdown simples antigo, nao o modal novo (igual o de "Registrar pagamento"). Unificar o visual do estorno com o modelo novo. [A acao de estornar (handleReverse em accounts/page.tsx) hoje so usa confirm() do navegador - revisar se deveria virar um modal como o de pagamento.]
- **Plano de contas**: no dropdown de categoria (financial-settings), adicionar um "+" pra cadastrar uma categoria nova sem sair da tela, do mesmo jeito que ja existe pra categoria de produto.
