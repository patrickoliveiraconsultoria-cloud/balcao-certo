# Controle de espécie e contas financeiras — desenho

> Item #6 de docs/PENDING_ADJUSTMENTS.md (e parte do #13). Abordagem A, escolhida em 2026-11-18.

## Por quê

O dono tira o excedente da gaveta entre turnos e usa esse dinheiro para pagar contas da empresa **e** contas
pessoais, sem registro. Resultado: ninguém sabe quanto saiu, nem para onde foi, e o DRE/fluxo de caixa só
enxergam cartão e pix. O objetivo é que **todo real em espécie que sai do caixa tenha um destino registrado**, e
que dê para separar despesa da empresa de retirada pessoal do dono.

## Objetivos

- Cadastro de **contas financeiras** (onde o dinheiro está): gaveta de cada caixa, cofre, bancos, "Dinheiro com o
  dono" e outras. Cada conta tem **saldo**.
- **Troca de turno**: quando a abertura é menor que o fechamento anterior, o PDV pergunta para onde foi a
  diferença (dono / cofre / banco) — vira uma transferência registrada.
- **Prestação de contas do dono**: a conta "Dinheiro com o dono" mostra o saldo a explicar; o dono classifica cada
  uso como *conta da empresa paga*, *depósito/transferência* ou *retirada pessoal*.
- **Conta de origem obrigatória** ao dar baixa em conta a pagar (e de destino ao receber) — escolhida numa lista,
  não texto livre.
- **Painel**: saldo por conta + alerta de dinheiro com o dono sem prestação de contas.

## Não-objetivos (agora)

- Cartão/pix caindo automaticamente no banco a partir da conciliação da maquininha (2ª etapa).
- Integração com API de banco, contabilidade por partidas dobradas, múltiplas moedas.

## Anti-objetivos (seria fracasso mesmo funcionando)

- Atrapalhar o atendente: a troca de turno pode ganhar **no máximo um passo** a mais no PDV.
- Apagar histórico: movimentos são só de inclusão; corrigir = estornar (como já é nos pagamentos).
- PDV travar sem internet: a lista de contas vem pelo sync (como adquirentes); faltando, cai num padrão.

## Modelo

**`money_account`** — `id, store_id, name, kind (drawer | safe | bank | owner | other), terminal_id (só gaveta),
opening_balance, opening_date, active`. A gaveta de cada terminal é criada automaticamente ("Gaveta — Caixa 1").
A conta "Dinheiro com o dono" é criada automaticamente (uma por loja; dá pra criar outras do tipo *owner* se houver
mais de um sócio).

**`money_movement`** (livro-razão, só inclusão) — `id, store_id, account_id, amount (com sinal), occurred_at, kind,
transfer_id, reference_type, reference_id, description, created_by, reversed_at`.
Saldo da conta = `opening_balance + soma(amount)` dos não estornados.

`kind`:
| kind | quando | conta |
|---|---|---|
| `cash_sales` | fechamento sincroniza: vendas em dinheiro do turno | gaveta (+) |
| `closing_difference` | fechamento sincroniza: sobra/falta contada no dinheiro | gaveta (±) |
| `transfer` | par com mesmo `transfer_id`: saída numa conta, entrada na outra | ambas |
| `payment` | baixa de conta a pagar | conta de origem (−) |
| `receipt` | baixa de conta a receber | conta de destino (+) |
| `owner_draw` | retirada pessoal do dono (prestação de contas) | conta do dono (−) |
| `adjustment` | acerto manual com motivo (ex.: contagem do cofre) | qualquer (±) |

Com isso, depois de cada fechamento o saldo da gaveta = dinheiro contado.

## Fluxos

1. **Fechamento (PDV → backend)**: ao sincronizar, o backend lança `cash_sales` e `closing_difference` na gaveta do
   terminal. Aportes/retiradas do PDV já chegam como eventos próprios (abaixo).
2. **Abertura / troca de turno (PDV)**: se o valor aberto for **menor** que o contado no fechamento anterior, a tela
   de abertura mostra "R$ X saíram da gaveta — para onde foram?" com as contas (padrão: *Dinheiro com o dono*).
   Se for **maior**, pergunta de onde veio. Vira um `transfer` gaveta ↔ conta escolhida.
3. **Aporte no PDV**: escolhe de onde veio (padrão: *Dinheiro com o dono*) → `transfer` para a gaveta.
4. **Retirada no PDV**: dois tipos — *Pagar despesa* (descrição; como hoje, vira conta paga, agora com origem =
   gaveta) ou *Entregar para* (dono / cofre / banco) → `transfer`.
5. **Contas a pagar/receber (painel)**: a baixa exige escolher a conta de origem/destino → `payment`/`receipt`.
   Estorno do pagamento estorna o movimento.
6. **Prestação de contas do dono (painel)**: tela da conta *Dinheiro com o dono* com saldo a explicar e três ações:
   *Paguei conta da empresa* (escolhe uma conta em aberto ou lança uma despesa já paga, origem = dono),
   *Depositei/transferi* (`transfer` para banco/cofre), *Uso pessoal* (`owner_draw`, com descrição opcional).
7. **Transferências e acertos (painel)**: transferência entre quaisquer contas (ex.: cofre → banco) e acerto
   manual com motivo obrigatório.

## DRE

Retirada pessoal (`owner_draw`) **não é despesa**: aparece abaixo do lucro líquido como "Retiradas dos sócios",
pra mostrar quanto do lucro o dono levou. Despesas pagas pelo dono continuam entrando como despesa normal.

## Painel principal

- Card **Saldos**: saldo de cada conta ativa (gavetas, cofre, bancos, com o dono).
- Alerta: **"R$ X com o dono sem prestação de contas"**, com a idade do valor mais antigo não explicado
  (vermelho a partir de 7 dias).

## Migração dos dados existentes

- Contas criadas automaticamente na migration (gaveta por terminal + "Dinheiro com o dono"), saldo inicial 0.
- Pagamentos antigos ficam sem conta de origem (o texto livre `account_note` é mantido para consulta).
- O dono informa o saldo inicial real de cofre e bancos ao cadastrá-los.

## Decisões minhas (para conferir)

- Vendas em dinheiro entram na gaveta **por fechamento**, não venda a venda (menos eventos; o saldo só precisa
  bater no fechamento).
- Padrão de destino na troca de turno e de origem no aporte = *Dinheiro com o dono* (é o que acontece hoje).
- Alerta de prestação de contas a partir de 7 dias.
- Terminal cadastrado depois ganha a gaveta automaticamente no primeiro sync.
- Entre um fechamento e outro, o saldo da gaveta no painel não inclui as vendas do turno em andamento (só entram
  quando o fechamento sincroniza) — o card mostra "atualizado no último fechamento".
- Retirada pessoal fora do DRE, numa linha própria abaixo do lucro.

## Deixado para quem implementar

Layout exato das telas, nomes de rotas/componentes, paginação do extrato, e a forma do snapshot de contas no sync
do PDV (seguir o padrão de `acquirers`).
