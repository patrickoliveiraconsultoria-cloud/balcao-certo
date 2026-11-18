import { balance, ownerOutstanding } from './ledger.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n, 12)).toISOString();

describe('balance', () => {
  it('soma o saldo inicial com os movimentos não estornados', () => {
    expect(
      balance(100, [
        { amount: 50, reversedAt: null },
        { amount: -30, reversedAt: null },
        { amount: -20, reversedAt: 'x' },
      ]),
    ).toBe(120);
  });
});

describe('ownerOutstanding', () => {
  it('consome as entradas mais antigas primeiro e mede a idade da mais antiga que sobrou', () => {
    const r = ownerOutstanding(
      [
        { amount: 300, occurredAt: day(1), reversedAt: null },
        { amount: 200, occurredAt: day(5), reversedAt: null },
        { amount: -350, occurredAt: day(6), reversedAt: null },
      ],
      new Date(day(10)),
    );
    expect(r).toEqual({ outstanding: 150, oldestDays: 5 });
  });

  it('sem saldo a explicar, não há idade', () => {
    const r = ownerOutstanding(
      [
        { amount: 300, occurredAt: day(1), reversedAt: null },
        { amount: -300, occurredAt: day(2), reversedAt: null },
      ],
      new Date(day(10)),
    );
    expect(r).toEqual({ outstanding: 0, oldestDays: null });
  });

  it('ignora movimentos estornados', () => {
    const r = ownerOutstanding(
      [
        { amount: 300, occurredAt: day(1), reversedAt: null },
        { amount: -300, occurredAt: day(2), reversedAt: 'x' },
      ],
      new Date(day(10)),
    );
    expect(r).toEqual({ outstanding: 300, oldestDays: 9 });
  });
});
