# Controle de espécie e contas financeiras — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo dinheiro que entra/sai de gaveta, cofre, banco ou "com o dono" fica registrado num livro-razão com saldo por conta, troca de turno com destino, prestação de contas do dono e conta de origem obrigatória nos pagamentos.

**Architecture:** Novo módulo backend `money-accounts` (tabelas `money_account` + `money_movement`, só inclusão; saldo = saldo inicial + soma). O sync do PDV lança movimentos a partir de fechamento/abertura/aporte/retirada; o pagamento de contas lança `payment`/`receipt`. PDV recebe a lista de contas no snapshot do pull (como `acquirers`). Painel ganha tela de contas, prestação de contas do dono e card de saldos.

**Tech Stack:** NestJS 12 + pg (SQL direto), Zod (shared-types), Next.js + Tailwind (web), Tauri 2 + rusqlite + React (PDV), Vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-11-18-controle-de-especie-design.md`

## Global Constraints

- Movimentos nunca são apagados: correção = estorno (`reversed_at`) ou movimento contrário.
- Troca de turno no PDV: no máximo **um passo** a mais; padrão de destino/origem = conta do tipo `owner` ("Dinheiro com o dono").
- PDV funciona offline: sem contas sincronizadas, envia `null` e o backend usa a conta `owner` padrão.
- Retirada pessoal (`owner_draw`) **não** é despesa no DRE: linha "Retiradas dos sócios" abaixo do lucro líquido.
- Alerta de prestação de contas: vermelho a partir de **7 dias**.
- Sync é idempotente: reprocessar o mesmo evento não pode lançar movimento duplicado.
- Textos de UI em português, mesmo tom das telas existentes.

## Review Focus

- Evento de sync reprocessado (retry do PDV) → nenhum movimento duplicado (índice único por `reference_type, reference_id, kind, account_id`). Teste na Task 2.
- Estornar um pagamento → o movimento `payment` ligado também é estornado e o saldo volta. Teste na Task 3.
- Transferência para a mesma conta, valor ≤ 0 ou conta de outra loja → 400. Teste na Task 1.
- Abertura **maior** que o fechamento anterior → transferência *da* conta escolhida *para* a gaveta (não o contrário). Teste na Task 2 e Task 5.
- Pagar conta de receber/pagar com conta inativa → 400. Teste na Task 3.

---

### Task 1: Livro-razão no backend (migration, serviço, endpoints)

**Files:**
- Create: `infra/migrations/021_money_accounts.sql`
- Create: `apps/backend/src/money-accounts/{money-accounts.module.ts, money-accounts.service.ts, money-accounts.controller.ts, ledger.ts, ledger.spec.ts}`
- Create: `packages/shared-types/src/money.ts` (+ export em `index.ts`)
- Modify: `apps/backend/src/app.module.ts` (registrar módulo, importa `AuthModule`)

**Interfaces — Produces:**
- Tabelas: `money_account(id, store_id, name, kind CHECK in ('drawer','safe','bank','owner','other'), terminal_id NULL, opening_balance numeric(14,2) DEFAULT 0, opening_date date DEFAULT current_date, active bool DEFAULT true, created_at)`, `UNIQUE (store_id, name)`, `UNIQUE (terminal_id)` onde não nulo. `money_movement(id, store_id, account_id, amount numeric(14,2), occurred_at timestamptz, kind CHECK in ('cash_sales','closing_difference','transfer','payment','receipt','owner_draw','adjustment'), transfer_id uuid NULL, reference_type text NULL, reference_id uuid NULL, description text NULL, created_by uuid NULL, reversed_at timestamptz NULL, created_at)`; `UNIQUE (reference_type, reference_id, kind, account_id)` (NULLs não conflitam). `financial_transaction.money_account_id uuid NULL REFERENCES money_account`. Migration cria "Dinheiro com o dono" (`owner`) por loja e "Gaveta — <label>" (`drawer`) por terminal.
- `ledger.ts` (puro): `balance(opening: number, movements: {amount: number; reversedAt: string | null}[]): number`; `ownerOutstanding(movements: {amount: number; occurredAt: string; reversedAt: string | null}[], now: Date): { outstanding: number; oldestDays: number | null }` — FIFO: entradas positivas consumidas por saídas em ordem; `oldestDays` = idade da entrada mais antiga ainda não consumida.
- `MoneyAccountsService`:
  - `list(storeId): MoneyAccountWithBalance[]` (`{id,name,kind,terminalId,active,openingBalance,balance}`)
  - `create(storeId, userId, {name, kind, openingBalance, openingDate?})` (não permite criar `drawer` manual)
  - `update(storeId, userId, id, {name?, active?})`
  - `statement(storeId, id, {from?, to?}): MoneyMovementDto[]`
  - `record(client: PoolClient, m: {storeId, accountId, amount, kind, occurredAt, transferId?, referenceType?, referenceId?, description?, createdBy?}): Promise<void>` — `INSERT ... ON CONFLICT DO NOTHING`
  - `transfer(storeId, userId, {fromAccountId, toAccountId, amount, occurredAt?, description?}, client?)` — par de movimentos com mesmo `transfer_id`
  - `adjust(storeId, userId, {accountId, amount, reason})` — `reason` obrigatório
  - `reverseByReference(client, referenceType, referenceId)` — marca `reversed_at`
  - `ensureDrawer(client, storeId, terminalId): Promise<string>`; `ownerAccountId(client, storeId): Promise<string>`
  - `assertUsable(client, storeId, accountId)` — 400 se não existe/da outra loja/inativa
- Rotas (`JwtAuthGuard`): `GET /money-accounts`, `POST /money-accounts`, `PATCH /money-accounts/:id`, `GET /money-accounts/:id/statement`, `POST /money-accounts/transfer`, `POST /money-accounts/adjust`, `GET /money-accounts/owner-summary` (→ `{accountId, balance, outstanding, oldestDays}` da conta owner padrão).
- Todas as escritas chamam `AuditService.log`.

- [ ] **Step 1:** Escrever `ledger.spec.ts`: `balance(100, [{amount:50},{amount:-30},{amount:-20, reversedAt:'x'}]) === 120`; `ownerOutstanding` com entradas 300 (dia 1) e 200 (dia 5), saída 350 (dia 6), now = dia 10 → `{outstanding:150, oldestDays:5}`; tudo consumido → `{outstanding:0, oldestDays:null}`.
- [ ] **Step 2:** `npx vitest run src/money-accounts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `ledger.ts`, migration 021, schemas Zod em `money.ts` (`CreateMoneyAccountSchema`, `TransferSchema`, `AdjustSchema`; transfer valida `amount > 0` e `from !== to`), serviço, controller, módulo.
- [ ] **Step 4:** Vitest PASS; `npx tsc --noEmit`; aplicar migration no dev via psql (`-1 -v ON_ERROR_STOP=1`); conferir que gaveta "Caixa 1" e conta do dono existem.
- [ ] **Step 5:** Script de leitura/escrita em transação com ROLLBACK (scratchpad) exercitando `transfer` mesma conta → erro, valor 0 → erro; transfer válida → saldos movem.
- [ ] **Step 6:** Commit.

### Task 2: Sync do PDV lança movimentos

**Files:**
- Modify: `apps/backend/src/sync/sync.service.ts` (cases `cash_closing`, `cash_opening`, `cash_movement`; snapshot `moneyAccounts` no pull e no pull vazio)
- Modify: `packages/shared-types/src/sync.ts`
- Create: `apps/backend/src/sync/cash-ledger.ts` + `cash-ledger.spec.ts` (regras puras)
- Modify: `apps/backend/src/sync/sync.module.ts` (importar `MoneyAccountsModule`)

**Interfaces:**
- Consumes: `MoneyAccountsService.record/transfer/ensureDrawer/ownerAccountId` (Task 1), passando o `client` da transação do sync.
- Produces (payloads novos, todos opcionais/nulos para PDVs antigos):
  - `CashOpeningEventPayload` + `handoverAccountId: uuid|null` (a referência do turno anterior é o `suggestedAmount` que o payload já tem).
  - `CashMovementEventPayload` + `counterpartAccountId: uuid|null`, `purpose: 'expense'|'transfer'` (padrão: `'expense'` se tem descrição e não tem contraparte).
  - `CashClosingEventPayload` + `cashSales: number` (vendas em dinheiro do turno, o PDV já calcula em `cash_breakdown.cash_sales`).
  - Pull: `moneyAccounts: {id, name, kind}[]` (só ativas, sem `drawer`).
- `cash-ledger.ts`: `handoverTransfer(suggested: number|null, opened: number): { direction: 'out'|'in'|null; amount: number }` — `out` quando `opened < suggested`, `in` quando `>`, `null` se igual ou sem sugestão; tolerância 0.005.
- Regras:
  - `cash_closing`: `record(cash_sales, +cashSales)` e `record(closing_difference, linha cash sem bandeira .difference)` na gaveta, `reference_type='cash_closing'`, `reference_id=closing.id`.
  - `cash_opening`: `handoverTransfer`; `out` → transfer gaveta → (`handoverAccountId` ?? owner); `in` → transfer (… ?? owner) → gaveta; `reference_type='cash_opening'`.
  - `cash_movement`: `deposit` → transfer (contraparte ?? owner) → gaveta; `withdrawal` com `purpose='transfer'` → transfer gaveta → (contraparte ?? owner), **sem** criar despesa; `withdrawal` `expense` → comportamento atual + `financial_transaction.money_account_id = gaveta` + `record(payment, −amount)` na gaveta.
  - Transferências do sync gravam `reference_type/reference_id` nos dois lados (idempotência).

- [ ] **Step 1:** `cash-ledger.spec.ts`: `handoverTransfer(500, 200) → {out, 300}`; `(200, 250) → {in, 50}`; `(200, 200) → null`; `(null, 200) → null`.
- [ ] **Step 2:** Vitest FAIL → implementar → PASS.
- [ ] **Step 3:** Ligar as regras no `sync.service.ts`; adicionar campos nos schemas Zod; `moneyAccounts` no pull.
- [ ] **Step 4:** Script (transação + ROLLBACK) chamando `SyncService.push` com um `cash_closing` sintético duas vezes (mesmo `aggregateId`) → 1 par de movimentos; `cash_opening` com abertura maior que sugerido → movimento positivo na gaveta.
- [ ] **Step 5:** `tsc` + vitest; rebuild shared-types; commit.

### Task 3: Conta de origem/destino nos pagamentos

**Files:**
- Modify: `apps/backend/src/accounts/accounts.service.ts` (`pay`, `reversePayment`, `listTransactions`)
- Modify: `packages/shared-types/src/finance.ts` (`PayAccountInputSchema.moneyAccountId: z.string().uuid()` obrigatório)
- Modify: `apps/web/src/app/accounts/page.tsx` (modal de pagamento: select de conta obrigatório no lugar do texto livre; mostra conta no histórico)
- Modify: `apps/web/src/lib/api.ts` (`listMoneyAccounts`)

**Interfaces:**
- Consumes: `assertUsable`, `record`, `reverseByReference` (Task 1).
- Produces: `financial_transaction.money_account_id` preenchido; movimento `payment` (−) para `payable`, `receipt` (+) para `receivable`, `reference_type='financial_transaction'`, `reference_id=ft.id`. `listTransactions` retorna `moneyAccountName`.

- [ ] **Step 1:** Implementar no `pay` (mesma transação) e no `reversePayment` (`reverseByReference`).
- [ ] **Step 2:** Script em transação + ROLLBACK: pagar 50 de uma conta a pagar pelo cofre → saldo −50; estornar → saldo volta; pagar com conta inativa → erro 400.
- [ ] **Step 3:** Web: select "Pago com" (contas ativas, agrupadas por tipo) obrigatório; botão desabilitado sem conta; `tsc`.
- [ ] **Step 4:** Commit.

### Task 4: Prestação de contas do dono + DRE

**Files:**
- Modify: `apps/backend/src/money-accounts/money-accounts.service.ts` + controller
- Modify: `apps/backend/src/reports/reports.service.ts` (`dre`)
- Modify: `apps/web/src/app/dre/page.tsx`

**Interfaces:**
- Produces:
  - `POST /money-accounts/owner/draw {accountId, amount, description?, occurredAt?}` → `owner_draw` (−).
  - `POST /money-accounts/owner/pay-expense {accountId, amount, chartOfAccountId, description, occurredAt?}` → cria `account_payable_receivable` paga (`counterparty_type='other'`, `dre_category` = grupo do plano) + `financial_transaction` (`money_account_id`) + `payment` (−), numa transação. Pagar uma conta **existente** usa o `pay` da Task 3 com a conta do dono.
  - Depósito = `POST /money-accounts/transfer` (Task 1).
  - `dre()` retorna também `ownerDraws: number` (soma `owner_draw` não estornados no mês, positivo); `netProfit` inalterado.
- Web DRE: linha "Retiradas dos sócios" abaixo do lucro líquido e "Resultado após retiradas".

- [ ] **Step 1:** Implementar endpoints + `ownerDraws` no DRE.
- [ ] **Step 2:** Script transação + ROLLBACK: draw 100 → `dre().ownerDraws === 100` e `netProfit` igual ao de antes.
- [ ] **Step 3:** Web DRE; `tsc`; commit.

### Task 5: PDV — troca de turno, aporte e retirada com destino

**Files:**
- Modify: `apps/pdv-desktop/src-tauri/src/db/schema.sql` (tabela `money_account(id, name, kind)`), `src-tauri/src/sync/outbox_worker.rs` (gravar snapshot `moneyAccounts` substituindo tudo), `src-tauri/src/commands/cash_closing.rs`, `src-tauri/src/models.rs`, `src-tauri/src/lib.rs`
- Modify: `apps/pdv-desktop/src/screens/OpenRegisterScreen.tsx`, `src/screens/CashClosingScreen.tsx`, `src/types.ts`

**Interfaces:**
- Consumes: payloads da Task 2.
- Produces:
  - Comando `list_money_accounts() -> Vec<MoneyAccountOption{id, name, kind}>` (owner primeiro).
  - `OpenRegisterInput` + `handover_account_id: Option<String>` → vai no payload `handoverAccountId`.
  - `CreateCashMovementInput` + `counterpart_account_id: Option<String>`, `purpose: Option<String>` (`expense|transfer`).
  - Payload de `cash_closing` + `cashSales` (de `build_summary`).
- UI abertura: quando o valor difere do sugerido, aparece **um** select "Para onde foi?" (saiu) ou "De onde veio?" (entrou), padrão = conta owner; sem contas sincronizadas, mostra só o texto e envia `null`.
- UI fechamento (bloco aporte/retirada): aporte ganha "Veio de" (select, padrão owner); retirada ganha dois botões "Pagar despesa" (descrição obrigatória, como hoje) / "Entregar para" (select, descrição opcional).

- [ ] **Step 1:** Teste Rust: `open_register` grava `handover_account_id` no payload do outbox (ler `outbox_event.payload_json` em DB em memória via função extraída `opening_payload(...)`); `cash_closing` payload contém `cashSales` igual a `cash_breakdown.cash_sales`.
- [ ] **Step 2:** cargo test FAIL → implementar → PASS.
- [ ] **Step 3:** UI; `tsc`; `vite build`; preview com dados simulados (harness temporário, apagar depois) da abertura com diferença e do bloco de retirada.
- [ ] **Step 4:** Commit.

### Task 6: Painel — tela de contas, prestação de contas e card de saldos

**Files:**
- Create: `apps/web/src/app/money-accounts/page.tsx`, `apps/web/src/components/money/{TransferForm.tsx, OwnerAccountability.tsx}`, `apps/web/src/components/dashboard/MoneyBalancesCard.tsx`
- Modify: `apps/web/src/lib/api.ts`, `apps/web/src/components/Sidebar.tsx` ("Contas e saldos"), `apps/web/src/app/page.tsx`

**Interfaces:**
- Consumes: rotas das Tasks 1 e 4.
- Tela: lista de contas com saldo (gavetas mostram "atualizado no último fechamento"), criar conta (nome, tipo safe/bank/owner/other, saldo inicial, data), ativar/desativar, extrato por conta, transferir, acerto com motivo.
- Prestação de contas (bloco no topo da tela): saldo com o dono, idade do valor mais antigo, ações "Paguei conta da empresa" (escolhe conta a pagar em aberto → `pay` com a conta do dono; ou nova despesa → `owner/pay-expense`), "Depositei/transferi" (→ transfer), "Uso pessoal" (→ `owner/draw`).
- Dashboard: `MoneyBalancesCard` (saldos) + alerta "R$ X com o dono sem prestação de contas há N dias" (vermelho se `oldestDays >= 7`).

- [ ] **Step 1:** Implementar; `tsc`.
- [ ] **Step 2:** Conferir no navegador (precisa de login do usuário — se indisponível, registrar no resumo que não foi visto).
- [ ] **Step 3:** Atualizar `docs/PENDING_ADJUSTMENTS.md` (#6 resolvido, #13 "conta obrigatória" resolvido) e `docs/PROJECT_STATUS.md` (migration 021); commit.
