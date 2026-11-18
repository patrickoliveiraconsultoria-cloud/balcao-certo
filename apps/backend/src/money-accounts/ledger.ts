/** Regras puras do livro-razão de contas financeiras (sem banco), pra testar isoladas. */

export interface LedgerEntry {
  amount: number;
  reversedAt: string | null;
}

/** Saldo = saldo inicial + soma dos movimentos não estornados. */
export function balance(opening: number, movements: LedgerEntry[]): number {
  const total = movements.reduce((sum, m) => (m.reversedAt ? sum : sum + m.amount), opening);
  return Math.round(total * 100) / 100;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Quanto do dinheiro que entrou na conta do dono ainda não foi explicado
 * (pago, depositado ou declarado como uso pessoal), e há quantos dias está
 * parado o pedaço mais antigo. FIFO: cada saída consome as entradas mais
 * antigas primeiro — é como o dono gasta na prática ("o dinheiro de
 * segunda pagou o fornecedor de quarta").
 */
export function ownerOutstanding(
  movements: (LedgerEntry & { occurredAt: string })[],
  now: Date,
): { outstanding: number; oldestDays: number | null } {
  const active = movements
    .filter((m) => !m.reversedAt)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  const queue: { remaining: number; occurredAt: string }[] = [];
  let unmatchedOut = 0;
  for (const m of active) {
    if (m.amount > 0) {
      let remaining = m.amount;
      // Saída registrada antes da entrada (ex.: saldo inicial negativo) abate a próxima entrada.
      const used = Math.min(remaining, unmatchedOut);
      remaining -= used;
      unmatchedOut -= used;
      if (remaining > 0) queue.push({ remaining, occurredAt: m.occurredAt });
      continue;
    }
    let out = -m.amount;
    while (out > 0 && queue.length > 0) {
      const head = queue[0];
      const used = Math.min(head.remaining, out);
      head.remaining -= used;
      out -= used;
      if (head.remaining <= 0.005) queue.shift();
    }
    unmatchedOut += out;
  }

  const outstanding = Math.round(queue.reduce((sum, q) => sum + q.remaining, 0) * 100) / 100;
  if (outstanding <= 0.005) return { outstanding: 0, oldestDays: null };
  const oldestDays = Math.floor((now.getTime() - new Date(queue[0].occurredAt).getTime()) / DAY_MS);
  return { outstanding, oldestDays };
}
