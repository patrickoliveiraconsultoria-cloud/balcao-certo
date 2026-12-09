import { z } from "zod";

/**
 * Contas financeiras: onde o dinheiro está (gaveta de cada caixa, cofre,
 * banco, "Dinheiro com o dono"...). Ver
 * docs/superpowers/specs/2026-11-18-controle-de-especie-design.md.
 */
export const MoneyAccountKindSchema = z.enum(["drawer", "safe", "bank", "owner", "credit_card", "other"]);
export type MoneyAccountKind = z.infer<typeof MoneyAccountKindSchema>;

export const MoneyMovementKindSchema = z.enum([
  "cash_sales",
  "closing_difference",
  "transfer",
  "payment",
  "receipt",
  "owner_draw",
  "adjustment",
]);
export type MoneyMovementKind = z.infer<typeof MoneyMovementKindSchema>;

export interface MoneyAccount {
  id: string;
  name: string;
  kind: MoneyAccountKind;
  terminalId: string | null;
  active: boolean;
  openingBalance: number;
  openingDate: string;
  balance: number;
}

export interface MoneyMovement {
  id: string;
  accountId: string;
  amount: number;
  occurredAt: string;
  kind: MoneyMovementKind;
  transferId: string | null;
  /** Conta do outro lado, quando é transferência. */
  counterpartAccountName: string | null;
  referenceType: string | null;
  referenceId: string | null;
  description: string | null;
  createdByName: string | null;
  reversedAt: string | null;
  balanceAfter: number;
}

/** Gaveta não se cria à mão: nasce com o terminal. */
export const CreateMoneyAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: MoneyAccountKindSchema.exclude(["drawer"]),
  openingBalance: z.number().finite(),
  openingDate: z.string().date().optional(),
});
export type CreateMoneyAccountInput = z.infer<typeof CreateMoneyAccountSchema>;

export const UpdateMoneyAccountSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  active: z.boolean().optional(),
});
export type UpdateMoneyAccountInput = z.infer<typeof UpdateMoneyAccountSchema>;

export const TransferMoneySchema = z
  .object({
    fromAccountId: z.string().uuid(),
    toAccountId: z.string().uuid(),
    amount: z.number().positive(),
    occurredAt: z.string().datetime().optional(),
    description: z.string().trim().max(200).optional(),
  })
  .refine((t) => t.fromAccountId !== t.toAccountId, { message: "Origem e destino precisam ser contas diferentes", path: ["toAccountId"] });
export type TransferMoneyInput = z.infer<typeof TransferMoneySchema>;

export const AdjustMoneySchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().finite().refine((n) => n !== 0, "Valor não pode ser zero"),
  reason: z.string().trim().min(1, "Motivo obrigatório").max(200),
});
export type AdjustMoneyInput = z.infer<typeof AdjustMoneySchema>;

/** Uso pessoal do dono: sai da conta do dono e não é despesa da empresa (fica fora do DRE). */
export const OwnerDrawSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().positive(),
  description: z.string().trim().max(200).optional(),
  occurredAt: z.string().datetime().optional(),
});
export type OwnerDrawInput = z.infer<typeof OwnerDrawSchema>;

/** Dono pagou uma despesa da empresa com o dinheiro que estava com ele: vira conta paga, origem = conta do dono. */
export const OwnerPayExpenseSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().positive(),
  chartOfAccountId: z.string().uuid(),
  description: z.string().trim().min(1, "Descreva a despesa").max(200),
  occurredAt: z.string().datetime().optional(),
});
export type OwnerPayExpenseInput = z.infer<typeof OwnerPayExpenseSchema>;

export interface OwnerSummary {
  accountId: string;
  accountName: string;
  balance: number;
  /** Quanto ainda não foi explicado (pago, depositado ou declarado como uso pessoal). */
  outstanding: number;
  /** Idade em dias do valor mais antigo ainda não explicado. */
  oldestDays: number | null;
}
