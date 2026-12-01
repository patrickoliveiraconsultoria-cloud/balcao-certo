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

// Série única (vendas por dia, mais vendidos, relatórios): o preto da marca,
// com o âmbar reservado pro destaque (ex.: a barra de hoje). O nome ficou do
// azul de antes pra não mexer em todos os gráficos que usam.
export const SEQUENTIAL_BLUE = {
  line: "#141414",
  fillFrom: "#5e5e59",
  fillTo: "#5e5e59",
} as const;

export const BRAND_ACCENT = "#f3b500";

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

export const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

// Classe fixa de curva ABC — identidade categórica (3 classes sempre nessa
// ordem), não magnitude; nunca usada sem o texto "A"/"B"/"C" ao lado.
export const ABC_CLASS_COLOR: Record<"A" | "B" | "C", string> = {
  A: CATEGORICAL.blue,
  B: CATEGORICAL.orange,
  C: CHART_INK.muted,
};

// Quadrante giro×margem — 4 classes fixas, identidade categórica (nunca
// magnitude), sempre junto do rótulo no texto/legenda.
export const QUADRANT_COLOR: Record<"attraction" | "core" | "promote" | "review", string> = {
  attraction: CATEGORICAL.blue,
  core: CATEGORICAL.aqua,
  promote: CATEGORICAL.orange,
  review: CHART_INK.muted,
};

export const QUADRANT_LABEL: Record<"attraction" | "core" | "promote" | "review", string> = {
  attraction: "Isca (atrai público)",
  core: "Manter — carro-chefe",
  promote: "Promover pontualmente",
  review: "Revisar / considerar sair",
};
