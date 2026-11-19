import { OwnerDrawSchema, OwnerPayExpenseSchema } from '@pata-beer/shared-types';

const OWNER = '0198a000-0000-7000-8000-000000000010';
const CHART = '0198a000-0000-7000-8000-000000000020';

describe('OwnerDrawSchema (uso pessoal do dono)', () => {
  it('aceita valor positivo com descrição opcional', () => {
    expect(OwnerDrawSchema.safeParse({ accountId: OWNER, amount: 100 }).success).toBe(true);
    expect(OwnerDrawSchema.safeParse({ accountId: OWNER, amount: 100, description: 'mercado' }).success).toBe(true);
  });

  it('recusa valor zero ou negativo', () => {
    expect(OwnerDrawSchema.safeParse({ accountId: OWNER, amount: 0 }).success).toBe(false);
  });
});

describe('OwnerPayExpenseSchema (dono pagou despesa da empresa)', () => {
  it('exige plano de contas e descrição', () => {
    expect(OwnerPayExpenseSchema.safeParse({ accountId: OWNER, amount: 80, chartOfAccountId: CHART, description: 'Energia' }).success).toBe(true);
    expect(OwnerPayExpenseSchema.safeParse({ accountId: OWNER, amount: 80, description: 'Energia' }).success).toBe(false);
    expect(OwnerPayExpenseSchema.safeParse({ accountId: OWNER, amount: 80, chartOfAccountId: CHART, description: ' ' }).success).toBe(false);
  });
});
