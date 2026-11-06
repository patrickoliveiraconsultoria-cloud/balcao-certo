# Pata Beer ERP

ERP para adega/mercearia: PDV offline-first, estoque, financeiro, compras (com importação de produtos por planilha/PDF e OCR de nota por foto) e relatórios. Ver [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para as decisões de arquitetura e o roadmap faseado.

## Estrutura

- `apps/pdv-desktop` — PDV (caixa), app desktop em Tauri + SQLite local, offline-first.
- `apps/backend` — API (NestJS) + PostgreSQL, sincronização, branding e fonte de verdade.
- `apps/web` — Painel de gestão (Next.js), desktop e mobile.
- `packages/shared-types` — DTOs/schemas (zod) compartilhados entre backend e web.
- `packages/domain-logic` — Regras de negócio core (custo médio, margem, combo) — espelhadas em Rust no PDV.
- `infra/` — `docker-compose.yml` (alternativa com Docker) e `migrations/` (schema do Postgres).

## Identidade visual (branding)

Fica gravada na tabela `store` (logo, cor primária, cor de destaque), não no código — ver `infra/migrations/003_store_branding.sql`. O painel web busca isso em tempo real (`GET /branding`, sem autenticação, pois a tela de login precisa disso antes do token). O PDV embute a marca em `apps/pdv-desktop/src/theme.ts` + `src/assets/`, pois cada instalação do PDV é um executável próprio por loja. Para outro cliente: só trocar a logo/cores (via dado no banco, pro painel; via rebuild com outro `theme.ts`/logo, pro PDV).

## Primeiros passos (desenvolvimento)

Pré-requisitos: Node.js 20+, pnpm, Rust (via rustup) e PostgreSQL 16 (local nativo ou via `docker compose -f infra/docker-compose.yml up -d`, se tiver Docker).

> **Máquina com pouca RAM?** O `apps/pdv-desktop/src-tauri/.cargo/config.toml` já limita a compilação do Rust a 1 job por vez — necessário em máquinas com ~4GB de RAM (o padrão de 1 job por núcleo de CPU estoura a memória compilando crates grandes como `windows`/`tokio`). Deixe compilar em segundo plano; a primeira vez é lenta, as próximas usam cache.

```bash
# 1. Instalar dependências do monorepo
pnpm install

# 2. Banco: crie o usuário/banco "pata_beer" num Postgres 16 local e aplique as migrations em ordem
psql -U postgres -c "CREATE ROLE pata_beer WITH LOGIN PASSWORD 'pata_beer_dev';"
psql -U postgres -c "CREATE DATABASE pata_beer OWNER pata_beer;"
psql -U pata_beer -d pata_beer -f infra/migrations/001_init_schema.sql
psql -U pata_beer -d pata_beer -f infra/migrations/002_terminal_api_key.sql
psql -U pata_beer -d pata_beer -f infra/migrations/003_store_branding.sql

# 3. Configurar variáveis de ambiente do backend
cp apps/backend/.env.example apps/backend/.env
# Preencha ANTHROPIC_API_KEY no .env só se for usar a importação de produtos via PDF
# (planilha .xlsx/.csv funciona sem isso)

# 4. Seed inicial (cria a loja Pata Beer, papel Admin e usuário admin/admin123 — troque a senha depois)
pnpm --filter backend seed

# 5. Rodar o backend
pnpm --filter backend start:dev

# 6. Rodar o painel web
pnpm --filter web dev

# 7. Rodar o PDV (desktop) — primeira vez compila o Rust, pode demorar bastante
pnpm --filter pdv-desktop tauri dev
```

### Configurar a sincronização do PDV com o backend

1. No painel web, logado como admin, vá em **Terminais** e cadastre o caixa (ex: "Caixa 1"). A tela mostra o **ID** e a **chave** do terminal uma única vez — copie os dois.
2. No PDV, aba **Config**, cole o ID, a chave e a URL do backend (ex: `http://localhost:3001`) e salve.
3. O PDV sincroniza sozinho em segundo plano a partir daí (ver `apps/pdv-desktop/src-tauri/src/sync/outbox_worker.rs`).

## Testes

```bash
pnpm test
```
