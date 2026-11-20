// Formatação de dinheiro do PDV — sempre pt-BR (R$ 1.234,56), igual ao painel.
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const brl = (n: number) => BRL.format(Number.isFinite(n) ? n : 0);
