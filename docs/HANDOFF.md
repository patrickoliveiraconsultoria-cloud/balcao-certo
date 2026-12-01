# Estado do projeto — ponto de partida da próxima sessão (2026-12-01)

Leia também: `docs/PROJECT_STATUS.md`, `docs/PENDING_ADJUSTMENTS.md`,
`docs/INSTALACAO.md` (deploy), `DESIGN.md` (identidade preto e âmbar).

## Onde está
- Branch `feat/controle-especie`, sem remoto (projeto ainda não está no GitHub).
- Último commit: `5805b2c`. **Há trabalho não commitado** (auditoria de design +
  preparação de deploy), listado abaixo. Ignorar `docs/~$STALACAO.md` (arquivo
  temporário do Word).

## Feito e ainda não commitado
- **PDV:** fechamento de caixa cego em 2 etapas (conta → trava → mostra esperado e
  diferença); troco fica no "visor" depois de finalizar; F10 / Enter (busca vazia)
  finaliza, Esc limpa busca; erros em vermelho; ícones no lugar de ✓ ✕ ←.
- **Identidade preto e âmbar** (painel + PDV): fonte única Archivo (PDV embutida,
  offline), fundo neutro #F2F2F0, blocos chapados, `.card-hero` com filete âmbar,
  visor de preço `.sale-display` no PDV, sem animações de entrada, sem caixa alta.
- **Login do painel:** distingue servidor fora do ar de senha errada.
- **Deploy:** `apps/backend/scripts/migrate.mjs` (migrações com controle; banco
  local já "baseline"), `Dockerfile.backend` (não testado — sem Docker na máquina),
  `CORS_ORIGINS` no backend, PDV com nome/janela de produto e instalador NSIS pt-BR.
- Instalador gerado: `apps/pdv-desktop/src-tauri/target/release/bundle/nsis/Balcao Certo PDV_1.0.0_x64-setup.exe`.

## Próximo pedido do Patrick (interrompido)
"Coloque no ar o PDV e o painel só para mostrar a um cliente um sistema montado."
Caminho: commitar → GitHub privado (ele cria a conta/repo) → Railway (backend +
Postgres) + Vercel (painel) seguindo `docs/INSTALACAO.md`. Para demo, considerar
um banco com **dados de demonstração** em vez dos dados reais da Pata Beer.
Ele precisa criar as contas; Claude não cria contas nem digita senhas/chaves.

## Pendências conhecidas
- Perfis operador × gerente (hoje só "Admin"; a aba "Hoje" do PDV deixa deduzir o
  esperado do fechamento).
- Início do painel com a identidade nova ainda não visto logado.
- Site `apps/site`: placeholders (foto, preço, CNPJ), eyebrows/setas, WhatsApp
  após `await` bloqueado no iPhone, menu escondido no celular.
- Logos enviados pelo painel ficam no disco do servidor (efêmero na Railway).
- Módulo fiscal (NFC-e/NF-e) — fase futura.

## Como rodar local (terminal do app não acha o pnpm)
- Backend: `apps/backend` → `node dist/main.js` (após `npx nest build`); watch mode
  entra em loop neste Windows.
- Painel: `apps/web` → `.\node_modules\.bin\next.cmd dev` (porta 3000).
- PDV: `apps/pdv-desktop` → vite + `.\node_modules\.bin\tauri.cmd dev --config src-tauri/tauri.dev-no-before.json`.
- Banco: Postgres 16 local, `pata_beer` / `pata_beer_dev`.
- Chave da IA já está em `apps/backend/.env` (com créditos).
