import { type ClosingEmailData, closingEmailHtml, closingEmailSubject, closingEmailText } from './closing-email.template.js';

const base: ClosingEmailData = {
  storeName: 'Pata Beer',
  terminalLabel: 'Caixa 1',
  openedBy: 'Ana',
  openedAt: new Date('2026-11-18T11:00:00Z'),
  openingAmount: 200,
  closedBy: 'Bruno',
  periodStart: new Date('2026-11-18T11:00:00Z'),
  closedAt: new Date('2026-11-18T21:30:00Z'),
  note: null,
  lines: [
    { method: 'cash', cardBrand: null, expectedAmount: 642.5, countedAmount: 642.5, difference: 0 },
    { method: 'credit', cardBrand: 'mastercard', expectedAmount: 310, countedAmount: 310, difference: 0 },
  ],
  movements: [
    { type: 'withdrawal', amount: 120, description: 'gelo', createdAt: new Date('2026-11-18T16:40:00Z'), employeeName: 'Ana' },
  ],
};

describe('closing e-mail template', () => {
  it('subject says which register, who closed and that it matched', () => {
    expect(closingEmailSubject(base)).toBe('Fechamento Caixa 1 · 18/11, 18:30 · Bruno · ✓ bateu');
  });

  it('subject flags a shortage with the amount', () => {
    const data = {
      ...base,
      note: 'troco errado',
      lines: [{ method: 'cash', cardBrand: null, expectedAmount: 642.5, countedAmount: 637.5, difference: -5 }],
    };
    expect(closingEmailSubject(data)).toContain('⚠ falta R$');
    expect(closingEmailText(data)).toContain('Justificativa: troco errado');
  });

  it('text lists opening, lines with brand and movements', () => {
    const text = closingEmailText(base);
    expect(text).toContain('Abertura: 18/11, 08:00 por Ana · troco inicial R$');
    expect(text).toContain('- Crédito · Mastercard:');
    expect(text).toContain('Retirada R$');
    expect(text).toContain('gelo (Ana)');
  });

  it('escapes HTML typed by the cashier in the note', () => {
    const html = closingEmailHtml({ ...base, note: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
