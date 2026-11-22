# Balcão Certo — DESIGN.md (site de vendas)

Direção: **prático, confiável, de balcão**. Sistema de dono de loja, não
startup — nada de degradê roxo, vidro fosco ou cards idênticos. A página
conversa com o painel do sistema (mesmo papel quente, mesmas fontes), pra
que site e produto pareçam uma coisa só.

Sem referências externas comparadas (biblioteca UXKIN não conectada): a
direção vem do próprio sistema e do público (donos de adega/mercearia).

## Cor

| Token | Valor | Papel |
|---|---|---|
| `--paper` | `#faf8f4` | fundo da página |
| `--paper-2` | `#f2eee6` | faixas alternadas, fundo de mockups |
| `--card` | `#ffffff` | cards e formulário |
| `--ink` | `#15130f` | texto principal, faixa escura (seção "funciona sempre"), rodapé |
| `--ink-2` | `#4a463f` | texto de apoio (8,9:1 no papel) |
| `--muted` | `#6f6a62` | legendas, rótulos (5,2:1 no papel) |
| `--line` | `#e6e2da` | bordas e divisórias |
| `--amber` | `#f3b500` | **ação**: botão principal (sempre com texto `--ink`, 10,6:1) |
| `--amber-ink` | `#8a5a00` | destaques de texto âmbar sobre papel (5,6:1) |
| `--bottle` | `#1d5c43` | **o "certo"**: checks, confirmações (7,6:1 no papel) |
| `--danger` | `#c2322f` | só dentro dos mockups (alertas reais do sistema) |

Uma cor de ação (âmbar) e um acento (verde-garrafa). Sem modo escuro: a
página é sempre clara; a faixa escura é uma seção, não um tema.

## Tipografia

- **Fraunces** (500/600) — títulos. Serifa com cara de rótulo/artesanal.
- **Geist** (400/500/600) — texto, botões, formulário.

| Uso | Tamanho / altura |
|---|---|
| H1 (abertura) | 40px → 60px (desktop) / 1.05 |
| H2 (seção) | 30px → 42px / 1.1 |
| H3 | 20px / 1.3 |
| Texto grande (subtítulo) | 18–20px / 1.55 |
| Texto | 16px / 1.6 (linhas de até ~68 caracteres) |
| Pequeno / rótulo | 14px e 12px (rótulos em caixa alta, +0,08em) |

## Espaço

Escala de 4px (Tailwind). Seções com 80px (celular) a 112px (desktop) de
respiro vertical; conteúdo com largura máxima de 1120px e 20px de margem
lateral no celular.

## Forma e profundidade

Raios: 8px (botões, campos), 14px (cards), 20px (mockups grandes).
Uma sombra suave (`--shadow`) para mockups e formulário; o resto é plano,
separado por borda `--line`.

## Componentes

- **Botão principal**: âmbar, texto tinta, 48px de altura, peso 600.
  Hover escurece levemente; foco com contorno âmbar de 2px + 2px de folga.
- **Botão secundário**: borda `--line` forte, fundo transparente.
- **Link**: texto tinta sublinhado no hover.
- **Campo**: 48px, borda `#d4cfc5`, foco âmbar com halo.
- **Mockup**: recorte de tela real do sistema (HTML, dados de loja de
  demonstração), num quadro com barra superior discreta.
- **Lista de recursos**: check verde-garrafa + texto; nunca emoji.

## Imagens e ícones

- Ícones: **lucide** (traço 1,75), o mesmo do sistema.
- Imagens: **telas reais do sistema** recriadas em HTML com dados de
  demonstração. Nada de foto de banco de imagens nem ilustração genérica.
- Foto do fundador: espaço marcado até o Patrick enviar.
