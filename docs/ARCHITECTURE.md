# Arquitetura — Pata Beer ERP

> Decisões de arquitetura e roadmap completo. Ver também `infra/migrations/001_init_schema.sql` (schema) e `packages/domain-logic/src` (regras de negócio core).

## Visão geral

```
PDV Desktop (Tauri, Rust, SQLite local, offline-first)
        │  sync (outbox pattern, REST, idempotente)
        ▼
Backend NestJS + PostgreSQL (fonte de verdade final)
        │  REST
        ▼
Painel Web Next.js (desktop + mobile responsivo)

IA de visão (Claude/GPT-4V) ← chamada pelo backend para extrair nota de compra por foto
```

- **PDV**: `apps/pdv-desktop` — Tauri (Rust + SQLite WAL), nunca bloqueia uma venda por estoque local negativo (decisão de produto confirmada — ver `packages/domain-logic/src/stock.ts`).
- **Backend**: `apps/backend` — NestJS + PostgreSQL, API REST, dono da sincronização e fonte de verdade final.
- **Web**: `apps/web` — Next.js, mesmo código para desktop e mobile.
- **Lógica de domínio compartilhada**: `packages/domain-logic` (TypeScript, espelhada em Rust no PDV) — custo médio, margem, expansão de combo. Qualquer mudança aqui precisa de um teste de paridade equivalente no lado Rust.

## Estoque é um ledger, não um contador

`stock_movement` é append-only. O estoque de um produto é `SUM(quantity)`, nunca uma coluna editada diretamente. Isso é o que permite dois caixas offline venderem o mesmo produto sem precisar de resolução de conflito — os deltas apenas se somam, em qualquer ordem. `stock_qty_cached` em `product` é só uma projeção para leitura rápida. Mesmo padrão em `customer_ledger` (fiado).

## Sincronização offline-first

- IDs são UUID v7 gerados no cliente (PDV) — o servidor nunca remapeia.
- Outbox pattern: toda escrita de negócio grava, na mesma transação SQLite, a tabela de domínio + uma linha em `outbox_event`. Um worker em background drena isso para `POST /sync/push`.
- Idempotência via `idempotency_key` + tabela `sync_processed_event` no Postgres.
- Catálogo/preço flui do servidor para o PDV via `GET /sync/pull`.
- **Decisão de produto confirmada**: o PDV nunca bloqueia uma venda por estoque local zerado/negativo.

Detalhes completos no plano original (fora do repositório, em `~/.claude/plans/magical-growing-prism.md` — vale copiar o conteúdo pra este arquivo se o plano for arquivado).

## Fases

1. **Fundação** — scaffolds, schema, auth básico. *(em andamento)*
2. **PDV + Estoque** — venda, catálogo, estoque, substitui o caixa físico.
3. **Compras + Financeiro + Clientes/Fiado + Combos**.
4. **Dashboards/Relatórios avançados + mobile em tempo real**.
5. **OCR de notas + multi-tenant + comercialização**.
