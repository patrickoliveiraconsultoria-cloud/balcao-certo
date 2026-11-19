import { suggestionMath } from './purchase-suggestion.js';

describe('suggestionMath (sugestão de pedido por ciclo de compra)', () => {
  it('média por ciclo = total do período dividido pelo nº de ciclos no período', () => {
    // 14 dias analisados, ciclo de 7 dias, vendeu 28 → 14 por ciclo.
    expect(suggestionMath({ quantitySold: 28, days: 14, cycleDays: 7, currentStock: 0 }).perCycle).toBe(14);
  });

  it('sugere repor um ciclo de compra, descontando o estoque atual', () => {
    const r = suggestionMath({ quantitySold: 28, days: 14, cycleDays: 7, currentStock: 5 });
    expect(r.suggestedOrderQty).toBe(9);
    expect(r.daysOfStockRemaining).toBeCloseTo(2.5);
  });

  it('estoque cobre o ciclo: não sugere comprar', () => {
    expect(suggestionMath({ quantitySold: 7, days: 7, cycleDays: 7, currentStock: 20 }).suggestedOrderQty).toBe(0);
  });

  it('sem venda: sem velocidade nem dias restantes', () => {
    const r = suggestionMath({ quantitySold: 0, days: 30, cycleDays: 7, currentStock: 3 });
    expect(r).toMatchObject({ dailyVelocity: 0, perCycle: 0, suggestedOrderQty: 0, daysOfStockRemaining: null });
  });

  it('estoque negativo é tratado como zero na hora de sugerir', () => {
    expect(suggestionMath({ quantitySold: 14, days: 7, cycleDays: 7, currentStock: -4 }).suggestedOrderQty).toBe(14);
  });
});
