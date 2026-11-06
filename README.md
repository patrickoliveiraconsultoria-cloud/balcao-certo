# Pata Beer ERP

ERP para adega/mercearia: PDV offline-first, estoque, financeiro, compras (com OCR de nota por foto) e relatórios. Ver [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para as decisões de arquitetura e o roadmap faseado.

## Estrutura

- `apps/pdv-desktop` — PDV (caixa), app desktop em Tauri + SQLite local, offline-first.
- `apps/backend` — API (NestJS) + PostgreSQL, sincronização e fonte de verdade.
- `apps/web` — Painel de gestão (Next.js), desktop e mobile.
- `packages/shared-types` — DTOs/schemas (zod) compartilhados entre backend e web.
- `packages/domain-logic` — Regras de negócio core (custo médio, margem, combo) — espelhadas em Rust no PDV.
- `infra/` — `docker-compose.yml` (Postgres de desenvolvimento) e `migrations/`.

## Primeiros passos (desenvolvimento)

Pré-requisitos: Node.js 20+, pnpm, Rust (via rustup), Docker (para o Postgres local).

```bash
# 1. Instalar dependências do monorepo
pnpm install

# 2. Subir o Postgres local (aplica a migration inicial automaticamente)
docker compose -f infra/docker-compose.yml up -d

# 3. Configurar variáveis de ambiente do backend
cp apps/backend/.env.example apps/backend/.env

# 4. Rodar o backend
pnpm --filter backend start:dev

# 5. Rodar o painel web
pnpm --filter web dev

# 6. Rodar o PDV (desktop)
pnpm --filter pdv-desktop tauri dev
```

## Testes

```bash
pnpm test
```
