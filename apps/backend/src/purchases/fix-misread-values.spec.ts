import { describe, expect, it } from 'vitest';
import { fixMisreadValues } from './purchase-import.service.js';

describe('fixMisreadValues', () => {
  it('usa o total da linha quando a vírgula foi lida errado (58,00 -> 580)', () => {
    const rows = [
      { quantity: 1, unitCost: 580, lineTotal: 58 },
      { quantity: 2, unitCost: 10, lineTotal: 20 },
    ];
    expect(fixMisreadValues(rows, 78).map((r) => r.unitCost)).toEqual([58, 10]);
  });

  it('mantém o lido quando o total da linha é que está errado', () => {
    const rows = [{ quantity: 2, unitCost: 29, lineTotal: 580 }];
    expect(fixMisreadValues(rows, 58)[0].unitCost).toBe(29);
  });

  it('sem total da nota, confia no total da linha', () => {
    const rows = [{ quantity: 4, unitCost: 145, lineTotal: 58 }];
    expect(fixMisreadValues(rows, null)[0].unitCost).toBe(14.5);
  });
});
