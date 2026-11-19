import { PayAccountSchema } from '@pata-beer/shared-types';

const ACCOUNT = '0198a000-0000-7000-8000-000000000003';

describe('PayAccountSchema', () => {
  it('exige a conta de onde saiu (ou pra onde entrou) o dinheiro', () => {
    expect(PayAccountSchema.safeParse({ amount: 50 }).success).toBe(false);
    expect(PayAccountSchema.safeParse({ amount: 50, moneyAccountId: null }).success).toBe(false);
  });

  it('aceita pagamento com conta escolhida', () => {
    expect(PayAccountSchema.safeParse({ amount: 50, moneyAccountId: ACCOUNT }).success).toBe(true);
  });
});
