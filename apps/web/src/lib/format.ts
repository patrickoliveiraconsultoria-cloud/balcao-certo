// Formatação única de números do painel — tudo em pt-BR (R$ 1.234,56).
// Use estes helpers em vez de `R$ ${n.toFixed(2)}`, que sai com ponto decimal.

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const BRL_COMPACT = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const NUM2 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** R$ 1.234,56 */
export const brl = (n: number) => BRL.format(Number.isFinite(n) ? n : 0);

/** R$ 1,2 mil — para eixos de gráfico. */
export const brlCompact = (n: number) => BRL_COMPACT.format(Number.isFinite(n) ? n : 0);

/** 1.234,56 — valor sem o símbolo (campos, tabelas com cabeçalho "R$"). */
export const num2 = (n: number) => NUM2.format(Number.isFinite(n) ? n : 0);

/** +12,5% / -3,0% (sinal explícito quando `signed`). */
export const pct = (n: number, signed = false) =>
  `${signed && n > 0 ? "+" : ""}${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** "2026-11-18" (data pura, sem fuso) → "18/11". */
export const dayMonth = (isoDate: string) => {
  const [, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}/${m}`;
};
