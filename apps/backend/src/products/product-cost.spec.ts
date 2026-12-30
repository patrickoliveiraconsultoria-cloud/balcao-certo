import { describe, expect, it } from 'vitest';
import { replayCost, type CostEvent } from './product-cost.js';

const buy = (purchaseId: string, qty: number, cost: number, otherStock: number): CostEvent => ({ kind: 'buy', purchaseId, qty, cost, otherStock });

describe('replayCost', () => {
  it('faz a média entre o que tinha e o que entrou', () => {
    expect(replayCost(3, [buy('a', 100, 3.4, 100)])).toMatchObject({ last: 3.4, avg: 3.2 });
  });

  it('com estoque zerado ou negativo vale o preço da compra', () => {
    expect(replayCost(3, [buy('a', 100, 3.4, -50)]).avg).toBe(3.4);
    expect(replayCost(3, [buy('a', 100, 3.4, 0)]).avg).toBe(3.4);
  });

  it('sem a compra do meio, a seguinte é refeita como se ela não existisse', () => {
    const all = [buy('a', 100, 3.4, 100), buy('b', 200, 4, 100)];
    expect(replayCost(3, all).avg).toBe(3.6);
    expect(replayCost(3, [all[1]]).avg).toBeCloseTo((100 * 3 + 200 * 4) / 300, 4);
  });

  it('custo digitado à mão recomeça a média e guarda o que valia antes de cada compra', () => {
    const r = replayCost(3, [buy('a', 10, 5, 10), { kind: 'set', cost: 2 }, buy('b', 20, 4, 10)]);
    expect(r).toMatchObject({ last: 4, avg: 3 });
    expect(r.lastBefore.get('a')).toBe(3);
    expect(r.lastBefore.get('b')).toBe(2);
  });
});
