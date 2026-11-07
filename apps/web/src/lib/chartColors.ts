// Paleta validada pelo skill de dataviz (ver references/palette.md) — ordem
// categórica fixa, nunca ciclada; não é a mesma paleta da marca (preto/
// amarelo), de propósito: cores de gráfico priorizam leitura/acessibilidade
// sobre identidade visual da marca.
export const CATEGORICAL = {
  blue: "#2a78d6",
  orange: "#eb6834",
  aqua: "#1baf7a",
  yellow: "#eda100",
} as const;

export const SEQUENTIAL_BLUE = {
  line: "#2a78d6",
  fillFrom: "#9ec5f4",
  fillTo: "#9ec5f4",
} as const;

export const STATUS = {
  good: "#0ca30c",
  warning: "#fab219",
  critical: "#d03b3b",
} as const;

export const CHART_INK = {
  primary: "#0b0b0b",
  secondary: "#52514e",
  muted: "#898781",
  grid: "#e1e0d9",
  baseline: "#c3c2b7",
};

// Ordem fixa — a mesma forma de pagamento sempre cai no mesmo slot,
// independente de quais métodos tiveram venda no período.
export const PAYMENT_METHOD_COLOR: Record<string, string> = {
  cash: CATEGORICAL.blue,
  pix: CATEGORICAL.orange,
  debit: CATEGORICAL.aqua,
  credit: CATEGORICAL.yellow,
  on_account: CHART_INK.muted,
};

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  on_account: "Fiado",
};
