import { handoverTransfer } from './cash-ledger.js';

describe('handoverTransfer', () => {
  it('abertura menor que o fechamento anterior: dinheiro saiu da gaveta', () => {
    expect(handoverTransfer(500, 200)).toEqual({ direction: 'out', amount: 300 });
  });

  it('abertura maior: dinheiro entrou na gaveta', () => {
    expect(handoverTransfer(200, 250)).toEqual({ direction: 'in', amount: 50 });
  });

  it('igual (ou diferença de centavo arredondado): nada a lançar', () => {
    expect(handoverTransfer(200, 200)).toEqual({ direction: null, amount: 0 });
    expect(handoverTransfer(200, 200.004)).toEqual({ direction: null, amount: 0 });
  });

  it('sem fechamento anterior: nada a lançar', () => {
    expect(handoverTransfer(null, 200)).toEqual({ direction: null, amount: 0 });
  });
});
