import { analyzePromotion } from './promotion-analysis.js';

const w = (days: number, qty: number, revenue: number, profit: number) => ({ days, qty, revenue, profit });

describe('analyzePromotion', () => {
  it('menos de 3 dias: ainda cedo pra concluir', () => {
    const r = analyzePromotion({ before: w(2, 10, 100, 40), during: w(2, 30, 270, 90) });
    expect(r.verdict).toBe('too_early');
  });

  it('venda por dia subiu 10% ou mais: funcionou, com a variação', () => {
    const r = analyzePromotion({ before: w(10, 20, 200, 80), during: w(10, 30, 270, 90) });
    expect(r.verdict).toBe('up');
    expect(r.qtyChangePct).toBe(50);
    expect(r.messages[0]).toContain('50%');
  });

  it('vendeu mais mas lucrou menos: avisa que o desconto pode estar alto', () => {
    const r = analyzePromotion({ before: w(10, 20, 200, 100), during: w(10, 25, 200, 50) });
    expect(r.verdict).toBe('up');
    expect(r.messages.join(' ')).toMatch(/lucro/i);
  });

  it('não subiu: lista as causas prováveis (tempo curto, divulgação, gatilho de saída)', () => {
    const r = analyzePromotion({ before: w(5, 20, 200, 80), during: w(5, 19, 170, 60) });
    expect(r.verdict).toBe('flat');
    const text = r.messages.join(' ');
    expect(text).toMatch(/pouco tempo/i);
    expect(text).toMatch(/divulga/i);
    expect(text).toMatch(/gatilho/i);
  });

  it('caiu 10% ou mais: verdict down', () => {
    expect(analyzePromotion({ before: w(14, 40, 400, 160), during: w(14, 20, 180, 60) }).verdict).toBe('down');
  });

  it('sem venda antes e vendeu durante: subiu (sem % calculável)', () => {
    const r = analyzePromotion({ before: w(7, 0, 0, 0), during: w(7, 12, 120, 40) });
    expect(r.verdict).toBe('up');
    expect(r.qtyChangePct).toBeNull();
  });
});
