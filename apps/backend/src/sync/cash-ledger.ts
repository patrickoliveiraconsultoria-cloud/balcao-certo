/**
 * Regras puras de como os eventos de caixa do PDV viram movimentos no
 * livro-razão (money_movement) — testadas isoladas, sem banco.
 */

export interface HandoverTransfer {
  /** 'out' = saiu da gaveta na troca de turno; 'in' = entrou; null = nada a lançar. */
  direction: 'out' | 'in' | null;
  amount: number;
}

/**
 * Troca de turno: compara o dinheiro contado no fechamento anterior
 * (`suggested`, o valor que o PDV sugeriu na abertura) com o que foi
 * de fato aberto. A diferença é dinheiro que saiu (ou entrou) da gaveta
 * entre um turno e outro e precisa de um destino (ou origem) registrado.
 */
export function handoverTransfer(suggested: number | null, opened: number): HandoverTransfer {
  if (suggested == null) return { direction: null, amount: 0 };
  const diff = Math.round((opened - suggested) * 100) / 100;
  if (Math.abs(diff) < 0.01) return { direction: null, amount: 0 };
  return diff < 0 ? { direction: 'out', amount: -diff } : { direction: 'in', amount: diff };
}
