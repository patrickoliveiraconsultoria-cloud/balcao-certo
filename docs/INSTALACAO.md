# Instalação na loja — servidor na nuvem + PDV no computador do caixa

Objetivo: o **banco de dados e o painel ficam na internet** (com backup
automático) e o **PDV fica instalado no computador da loja**. O PDV vende
mesmo sem internet e manda tudo para a nuvem quando a conexão volta. Se o
computador da loja quebrar, instala o PDV em outro e nada se perde (só as
vendas que ainda não tinham subido, se o computador morrer sem internet).

```
 Computador da loja                         Internet
 ┌──────────────────────┐        ┌─────────────────────────────────┐
 │ PDV (Balcão Certo)   │ ─────▶ │ Servidor (backend) ─ Banco       │
 │ banco local (offline)│ ◀───── │   Railway         ─ Postgres     │
 └──────────────────────┘        │ Painel web ─ Vercel              │
                                  └─────────────────────────────────┘
        você, de casa / celular ─────▶ painel
```

## O que você precisa criar (contas — só você pode)

| Conta | Para quê | Custo aproximado (confira no site) |
|---|---|---|
| **GitHub** (repositório **privado**) | guardar o código; as hospedagens puxam dali | grátis |
| **Railway** (railway.com) | servidor (backend) + banco Postgres com backup | ~US$ 5–10/mês |
| **Vercel** (vercel.com) | painel web | grátis no início |

Alternativa ao banco da Railway: **Neon** ou **Supabase** (Postgres
gerenciado, região São Paulo). O passo a passo abaixo usa a Railway por ser
tudo num lugar só.

---

## Parte 1 — Código no GitHub

1. Crie um repositório **privado** vazio no GitHub (ex.: `balcao-certo`).
2. Me passe o endereço (`https://github.com/<você>/balcao-certo.git`) que eu
   ligo o projeto e envio o código — ou rode na pasta do projeto:
   ```
   git remote add origin https://github.com/<você>/balcao-certo.git
   git push -u origin feat/controle-especie
   ```
   (depois juntamos o branch no `main`).

## Parte 2 — Servidor e banco na Railway

1. Railway → **New Project** → **Deploy from GitHub repo** → escolha o repositório.
2. Nas configurações do serviço:
   - **Builder: Dockerfile**, caminho `Dockerfile.backend` (fica na raiz).
3. No mesmo projeto: **New → Database → PostgreSQL**.
4. No serviço do backend, aba **Variables**:
   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | referência do Postgres da Railway (`${{Postgres.DATABASE_URL}}`) |
   | `JWT_SECRET` | uma frase longa e aleatória (não reaproveite a de desenvolvimento) |
   | `CORS_ORIGINS` | o endereço do painel na Vercel (Parte 4), ex. `https://balcao-certo.vercel.app` |
   | `ANTHROPIC_API_KEY` | a chave da IA (leitura de notas) |
   | `ANTHROPIC_MODEL` | `claude-sonnet-5-5` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | opcional — e-mail do fechamento |
5. Aba **Settings → Networking → Generate Domain**. Anote o endereço
   (ex. `https://balcao-certo-api.up.railway.app`) — é o **endereço do servidor**.
6. Na subida, o servidor aplica sozinho as migrações do banco
   (`scripts/migrate.mjs`) e liga a API.

## Parte 3 — Levar os dados de hoje para a nuvem

Os produtos já importados, vendas e contas estão no banco do seu computador.
Para levar tudo:

1. No seu computador (PowerShell, pasta do projeto):
   ```
   & "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -h localhost -U pata_beer -d pata_beer -Fc -f pata-beer.dump
   ```
2. Na Railway, no Postgres → **Connect** → copie a "Public Network URL".
3. Restaure no banco da nuvem **antes** de ligar o backend pela primeira vez
   (ou com ele parado):
   ```
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --no-owner --no-privileges -d "<URL pública do Postgres>" pata-beer.dump
   ```
   O banco local já está marcado como "migrações em dia", então o servidor
   não reaplica nada.

## Parte 4 — Painel na Vercel

1. Vercel → **Add New → Project** → importe o repositório.
2. **Root Directory**: `apps/web`. Framework: Next.js.
3. Variável de ambiente: `NEXT_PUBLIC_API_URL` = endereço do servidor da Parte 2.
4. Deploy. Anote o endereço do painel e coloque em `CORS_ORIGINS` na Railway.
5. Entre no painel com o seu usuário de sempre (veio junto com os dados).

## Parte 5 — Instalar o PDV no computador da loja

1. O instalador fica em
   `apps/pdv-desktop/src-tauri/target/release/bundle/nsis/Balcao Certo PDV_1.0.0_x64-setup.exe`.
   Copie para um pendrive.
2. No computador da loja: abra o instalador → Avançar → Instalar. Cria o
   atalho **"Balcao Certo PDV"**. (O Windows pode avisar "aplicativo não
   reconhecido": clique em *Mais informações → Executar assim mesmo* — o
   instalador não tem certificado de assinatura pago.)
3. No painel (na nuvem): **Terminais → cadastrar** o caixa ("Caixa 1").
   Ele mostra o **ID** e a **chave** uma única vez — deixe a tela aberta.
4. No PDV, antes de entrar: **Configurar este caixa** →
   - Endereço do servidor: o da Parte 2
   - ID do terminal e chave: os do passo 3
   Salve. O PDV baixa produtos, usuários e contas.
5. Entre com o usuário do operador e abra o caixa com o troco do dia.

## Parte 6 — Primeiro dia (checklist)

- [ ] Fazer uma venda de teste em dinheiro e conferir no painel (Início).
- [ ] Tirar o cabo de rede / Wi-Fi, vender, religar: a venda aparece no painel.
- [ ] Fechar o caixa no fim do dia (contagem cega) e ver o fechamento no painel.
- [ ] Lançar uma nota de compra pela foto (Compras) e conferir o estoque.
- [ ] Na Railway, confirmar que o Postgres está com **backups** ligados.

## Atualizar depois

- **Servidor e painel:** enviar o código novo ao GitHub — Railway e Vercel
  atualizam sozinhos (e as migrações rodam na subida).
- **PDV:** gerar o instalador novo e instalar por cima (os dados locais ficam).

## Pontos de atenção

- **Fotos de logo enviadas pelo painel** ficam no disco do servidor, que a
  Railway apaga a cada atualização. O logo atual da Pata Beer vai junto com o
  código, então não é problema hoje; logos novos exigem um armazenamento de
  arquivos (próxima etapa, antes de vender para outras lojas).
- **Perfis de usuário:** hoje só existe "Admin". Operadores veem a aba
  "Hoje" do PDV, que mostra as vendas em dinheiro do dia — dá para deduzir o
  esperado do fechamento. Separar perfil operador × gerente é o próximo passo
  de segurança do caixa.
- **Dockerfile não testado aqui** (sem Docker nesta máquina): o primeiro
  deploy na Railway é o teste. Se falhar, o log da Railway mostra o motivo.
