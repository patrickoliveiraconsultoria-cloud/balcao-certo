import { AdjustMoneySchema, CreateMoneyAccountSchema, TransferMoneySchema } from '@pata-beer/shared-types';

const A = '0198a000-0000-7000-8000-000000000001';
const B = '0198a000-0000-7000-8000-000000000002';

describe('TransferMoneySchema', () => {
  it('aceita transferência entre contas diferentes com valor positivo', () => {
    expect(TransferMoneySchema.safeParse({ fromAccountId: A, toAccountId: B, amount: 50 }).success).toBe(true);
  });

  it('recusa transferir para a mesma conta', () => {
    expect(TransferMoneySchema.safeParse({ fromAccountId: A, toAccountId: A, amount: 50 }).success).toBe(false);
  });

  it('recusa valor zero ou negativo', () => {
    expect(TransferMoneySchema.safeParse({ fromAccountId: A, toAccountId: B, amount: 0 }).success).toBe(false);
    expect(TransferMoneySchema.safeParse({ fromAccountId: A, toAccountId: B, amount: -5 }).success).toBe(false);
  });
});

describe('AdjustMoneySchema', () => {
  it('exige motivo', () => {
    expect(AdjustMoneySchema.safeParse({ accountId: A, amount: 10, reason: '  ' }).success).toBe(false);
    expect(AdjustMoneySchema.safeParse({ accountId: A, amount: -10, reason: 'contagem do cofre' }).success).toBe(true);
  });
});

describe('CreateMoneyAccountSchema', () => {
  it('não deixa criar gaveta à mão (gaveta nasce com o terminal)', () => {
    expect(CreateMoneyAccountSchema.safeParse({ name: 'Gaveta extra', kind: 'drawer', openingBalance: 0 }).success).toBe(false);
    expect(CreateMoneyAccountSchema.safeParse({ name: 'Cofre', kind: 'safe', openingBalance: 1200 }).success).toBe(true);
  });
});
