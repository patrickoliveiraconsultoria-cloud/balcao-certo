# DESIGN.md — painel web e PDV

Direção: **preto e âmbar da Pata Beer, de balcão**. Prático, firme, sem o
"pacote de app feito por IA" (fundo creme com serifa, cards iguais com sombra
suave, entradas animadas, rótulos em caixa alta). Decidido na auditoria de
2026-11-29 (`apps/web/.impeccable/critique/`). O site de vendas tem o próprio
`apps/site/DESIGN.md` (ainda na direção antiga — refinar depois de validar).

## Cor

| Token | Valor | Papel |
|---|---|---|
| preto | `#141414` | marca: menu lateral, cabeçalho do PDV, texto, barras de gráfico de série única |
| âmbar | `#F3B500` | marca e ação: botão principal, item ativo, destaque (barra de hoje, valor no visor) |
| âmbar-texto | `#7A5600` | âmbar como texto sobre fundo claro (contraste 5,9:1) |
| fundo | `#F2F2F0` | neutro claro (nunca creme) |
| bloco | `#FFFFFF` | cards, tabelas, formulários |
| linha | `#DEDED9` / forte `#C9C9C3` | bordas e divisórias |
| texto secundário | `#5E5E59` | legendas e rótulos (6,1:1 no fundo) |
| perigo / sucesso | `#C62828` / `#1E7B34` | quebra de caixa, erro / ok |

Gráficos de várias categorias (formas de pagamento) mantêm a paleta validada
em `apps/web/src/lib/chartColors.ts` (`CATEGORICAL`).

## Tipografia

- **Archivo** (variável, eixo de largura) — títulos e números grandes, peso 700–800,
  largura 112–118%. Cara de etiqueta de engradado e placa de preço.
- O texto corrido também é Archivo, na largura normal (uma família só; Geist e Fraunces saíram por serem o par padrão de app gerado).
- Cabeçalho de tabela e rótulos em caixa normal (nada de CAIXA ALTA espaçada).
- Números em `tabular-nums`.
- PDV leva as fontes dentro do programa (`@fontsource-variable/*`) — funciona offline.

## Forma

- Raio 8px (campos, botões) e 10px (blocos). Sem sombra decorativa: bloco chapado com linha fina.
- Sombra só em sobreposição real (aviso/toast, modal).

## Assinatura (a única ousadia)

**O número de preço como visor de balcão.**
- PDV: `.sale-display` — bloco preto com o total/troco em âmbar, Archivo 800,
  ~3,2rem, legível do outro lado do balcão. Depois de finalizar, mostra o troco
  com contorno âmbar até o próximo item.
- Painel: `.card-hero` — números grandes com filete âmbar de 4px embaixo, como
  etiqueta de gôndola.

## Movimento

- Nada de entrada animada de página nem número contando de zero.
- Movimento só respondendo a uma ação (abrir formulário, modal, aviso),
  curto (≤200ms, ease-out) e desligado com `prefers-reduced-motion`.

## Ícones

- Painel: lucide. PDV: `apps/pdv-desktop/src/components/Icons.tsx` (traço 2, mesmo estilo).
- Nunca símbolo de texto (✓ ✕ ← →) no lugar de ícone.
