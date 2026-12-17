import { describe, expect, it } from 'vitest';
import { isAnticipation, pickAnticipation, type PendingCardSale } from './acquirer-receipts.js';

const sale = (id: string, saleDate: string, saleTime: string, net: number, paymentType = 'credit'): PendingCardSale => {
  const d = new Date(`${saleDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return { id, saleDate, saleTime, expected: d.toISOString().slice(0, 10), net, paymentType };
};

describe('antecipação de recebíveis', () => {
  it('reconhece a descrição do extrato', () => {
    expect(isAnticipation('Antecip. de recebíveis · InfinitePay')).toBe(true);
    expect(isAnticipation('Vendas · Depósito InfinitePay')).toBe(false);
  });

  it('pega as vendas de hoje, na ordem, que somam o valor antecipado com a taxa', () => {
    const pending = [sale('a', '2026-12-17', '10:00', 100), sale('b', '2026-12-17', '12:00', 70), sale('c', '2026-12-17', '20:00', 50)];
    expect(pickAnticipation('2026-12-17', 165.24, pending)).toEqual(['a', 'b']);
  });

  it('valor exato com débito e crédito', () => {
    const pending = [sale('a', '2026-12-17', '10:00', 40, 'debit'), sale('b', '2026-12-17', '11:00', 60.5)];
    expect(pickAnticipation('2026-12-17', 100.5, pending)).toEqual(['a', 'b']);
  });

  it('não pega venda já vencida nem quando o desconto seria grande demais', () => {
    expect(pickAnticipation('2026-12-17', 50, [sale('a', '2026-12-15', '10:00', 50)])).toBeNull();
    expect(pickAnticipation('2026-12-17', 50, [sale('a', '2026-12-17', '10:00', 80)])).toBeNull();
  });
});
