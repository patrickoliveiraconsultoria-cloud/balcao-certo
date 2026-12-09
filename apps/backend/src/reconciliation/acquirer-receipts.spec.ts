import { describe, expect, it } from 'vitest';
import { pickReceipt, type PendingReceipt } from './acquirer-receipts.js';

const p = (id: string, expected: string, net: number, paymentType = 'debit'): PendingReceipt => ({ id, expected, net, paymentType });

describe('pickReceipt', () => {
  it('depósito por venda: casa a venda com o mesmo líquido, a mais próxima da data', () => {
    const pending = [p('a', '2026-12-01', 27.93), p('b', '2026-12-08', 27.93), p('c', '2026-12-08', 11.9)];
    expect(pickReceipt('2026-12-09', 27.93, pending)).toEqual(['b']);
  });

  it('depósito do fim de semana: soma sexta, sábado e domingo caindo na segunda', () => {
    const pending = [
      p('sex', '2026-12-05', 100),
      p('sab', '2026-12-06', 50.5),
      p('dom', '2026-12-07', 20),
      p('seg', '2026-12-08', 999), // já é do dia seguinte ao depósito: fora
    ];
    expect(pickReceipt('2026-12-07', 170.5, pending)?.sort()).toEqual(['dom', 'sab', 'sex']);
  });

  it('Pix separado do cartão no mesmo dia', () => {
    const pending = [p('c1', '2026-12-08', 40), p('c2', '2026-12-08', 60), p('x1', '2026-12-08', 10, 'pix'), p('x2', '2026-12-08', 5, 'pix')];
    expect(pickReceipt('2026-12-08', 100, pending)?.sort()).toEqual(['c1', 'c2']);
    expect(pickReceipt('2026-12-08', 15, pending)?.sort()).toEqual(['x1', 'x2']);
  });

  it('não inventa: entrada que não bate com nada fica sem origem', () => {
    expect(pickReceipt('2026-12-08', 33.33, [p('a', '2026-12-08', 10), p('b', '2026-12-08', 20)])).toBeNull();
  });

  it('InfinitePay: um depósito com o total do débito e outro com o do crédito', () => {
    const pending = [
      p('d1', '2026-12-09', 400),
      p('d2', '2026-12-09', 244.9),
      p('c1', '2026-12-09', 251.3, 'credit'),
      p('x1', '2026-12-08', 25.25, 'pix'),
    ];
    expect(pickReceipt('2026-12-09', 644.9, pending)?.sort()).toEqual(['d1', 'd2']);
    expect(pickReceipt('2026-12-09', 251.3, pending)).toEqual(['c1']);
  });
});
