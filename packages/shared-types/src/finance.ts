import { z } from "zod";

export const RecurringExpenseSchema = z.object({
  id: z.string().uuid(),
  description: z.string(),
  counterpartyType: z.enum(["supplier", "customer", "acquirer", "other"]),
  counterpartyId: z.string().uuid().nullable(),
  amount: z.number(),
  dueDay: z.number().int().min(1).max(28),
  dreCategory: z.string(),
  active: z.boolean(),
});

export type RecurringExpense = z.infer<typeof RecurringExpenseSchema>;

export const CreateRecurringExpenseSchema = z.object({
  description: z.string().min(1),
  counterpartyType: z.enum(["supplier", "customer", "acquirer", "other"]).default("other"),
  counterpartyId: z.string().uuid().nullable().optional(),
  amount: z.number().positive(),
  dueDay: z.number().int().min(1).max(28),
  dreCategory: z.string().min(1),
});

export type CreateRecurringExpenseInput = z.infer<typeof CreateRecurringExpenseSchema>;

export const BankStatementLineSchema = z.object({
  id: z.string().uuid(),
  postedAt: z.string(),
  description: z.string().nullable(),
  amount: z.number(),
  status: z.enum(["matched", "unmatched", "ignored"]),
  matchedTransactionId: z.string().uuid().nullable(),
  /**
   * payment = conta do financeiro paga/recebida; acquirer = dinheiro das vendas
   * da maquininha; created = lançado a partir da linha (à mão ou por regra);
   * transfer = entre contas próprias (não entra no financeiro).
   */
  matchKind: z.enum(["payment", "acquirer", "created", "transfer", "pix_sale"]).nullable(),
  /** Como a linha foi classificada (nome da conta do plano de contas ou descrição da conta paga). */
  classificationLabel: z.string().nullable(),
  /** Quantas vendas da maquininha esta entrada cobre (depósito por venda = 1; do dia = várias). */
  acquirerSaleCount: z.number(),
});

export type BankStatementLine = z.infer<typeof BankStatementLineSchema>;

export const UnmatchedSystemPaymentSchema = z.object({
  transactionId: z.string().uuid(),
  paidAt: z.string(),
  amount: z.number(),
  method: z.string().nullable(),
  counterpartyName: z.string().nullable(),
  dreCategory: z.string(),
});

export type UnmatchedSystemPayment = z.infer<typeof UnmatchedSystemPaymentSchema>;

/** Venda da maquininha que já devia ter caído na conta no período do extrato e não apareceu. */
export const AcquirerPendingReceiptSchema = z.object({
  lineId: z.string().uuid(),
  saleDate: z.string(),
  saleTime: z.string().nullable(),
  paymentType: z.string(),
  cardBrand: z.string().nullable(),
  grossAmount: z.number(),
  netAmount: z.number(),
  expectedDate: z.string(),
});

export type AcquirerPendingReceipt = z.infer<typeof AcquirerPendingReceiptSchema>;

export const BankImportResultSchema = z.object({
  importId: z.string().uuid(),
  fileName: z.string().nullable(),
  matchedCount: z.number(),
  lines: z.array(BankStatementLineSchema),
  unmatchedSystemPayments: z.array(UnmatchedSystemPaymentSchema),
  /** Entradas do extrato conferidas com vendas da maquininha. */
  acquirerReceipts: z.object({ bankLines: z.number(), sales: z.number(), amount: z.number() }),
  acquirerPending: z.array(AcquirerPendingReceiptSchema),
  /** Linhas já importadas antes (mesmo FITID) e puladas nesta importação. */
  skippedCount: z.number().optional(),
});

export type BankImportResult = z.infer<typeof BankImportResultSchema>;

export const CreateExpenseFromLineSchema = z.object({
  counterpartyType: z.enum(["supplier", "customer", "acquirer", "other"]).default("other"),
  counterpartyId: z.string().uuid().nullable().optional(),
  dreCategory: z.string().min(1),
  method: z.string().nullable().optional(),
});

export type CreateExpenseFromLineInput = z.infer<typeof CreateExpenseFromLineSchema>;

/** Lança uma linha do extrato sem par: numa conta do plano de contas, ou como transferência entre contas próprias. */
export const ClassifyBankLineSchema = z
  .object({
    chartOfAccountId: z.string().uuid().optional(),
    transfer: z.boolean().optional(),
    description: z.string().trim().max(300).optional(),
    /** Lembrar: linhas futuras com esse trecho na descrição são classificadas sozinhas. */
    rememberPattern: z.string().trim().min(3).max(120).optional(),
  })
  .refine((v) => v.transfer || v.chartOfAccountId, { message: "Escolha a categoria ou marque como transferência." });

export type ClassifyBankLineInput = z.infer<typeof ClassifyBankLineSchema>;

export const BankClassificationRuleSchema = z.object({
  id: z.string().uuid(),
  pattern: z.string(),
  direction: z.enum(["in", "out"]),
  chartOfAccountId: z.string().uuid().nullable(),
  chartOfAccountName: z.string().nullable(),
});

export type BankClassificationRule = z.infer<typeof BankClassificationRuleSchema>;

// ---- Plano de contas (cadastro de categorias financeiras) ----

export const DRE_GROUPS = [
  "revenue",
  "sales_tax",
  "cogs",
  "fixed_expense",
  "variable_expense",
  "acquirer_fee",
  "nonrecurring_expense",
  // Fora do resultado (aparecem no DRE abaixo do lucro):
  "owner_draw",
  "loan_payment",
  "owner_contribution",
  "loan_received",
] as const;

export type DreGroup = (typeof DRE_GROUPS)[number];

export const ChartOfAccountSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  dreGroup: z.enum(DRE_GROUPS),
  active: z.boolean(),
});

export type ChartOfAccount = z.infer<typeof ChartOfAccountSchema>;

export const CreateChartOfAccountSchema = z.object({
  name: z.string().min(1),
  dreGroup: z.enum(DRE_GROUPS),
});

export type CreateChartOfAccountInput = z.infer<typeof CreateChartOfAccountSchema>;

export const UpdateChartOfAccountSchema = z.object({
  name: z.string().min(1).optional(),
  active: z.boolean().optional(),
});

export type UpdateChartOfAccountInput = z.infer<typeof UpdateChartOfAccountSchema>;

// ---- Adquirentes e taxas por forma de pagamento ----

export const AcquirerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});

export type Acquirer = z.infer<typeof AcquirerSchema>;

export const CreateAcquirerSchema = z.object({
  name: z.string().min(1),
});

export type CreateAcquirerInput = z.infer<typeof CreateAcquirerSchema>;

export const AcquirerFeeRuleSchema = z.object({
  id: z.string().uuid(),
  acquirerId: z.string().uuid(),
  paymentMethod: z.string(),
  cardBrand: z.string().nullable(),
  feePercent: z.number(),
  validFrom: z.string(),
});

export type AcquirerFeeRule = z.infer<typeof AcquirerFeeRuleSchema>;

export const CreateAcquirerFeeRuleSchema = z.object({
  paymentMethod: z.string().min(1), // debit | credit_1x | credit_installments | pix
  cardBrand: z.string().nullable().optional(), // visa | mastercard | elo | ... — nulo pra pix
  feePercent: z.number().min(0).max(100),
  validFrom: z.string().optional(),
});

export type CreateAcquirerFeeRuleInput = z.infer<typeof CreateAcquirerFeeRuleSchema>;

// ---- Conciliação de cartão/pix (extrato da maquininha) ----

export const AcquirerSettlementLineSchema = z.object({
  id: z.string().uuid(),
  externalId: z.string().nullable(),
  saleDate: z.string(),
  saleTime: z.string().nullable(),
  cardBrand: z.string().nullable(),
  paymentType: z.enum(["debit", "credit", "pix"]),
  grossAmount: z.number(),
  netAmount: z.number(),
  depositDate: z.string().nullable(),
  settlementDays: z.number().nullable(),
  status: z.enum(["matched", "unmatched", "resolved"]),
  matchedSalePaymentId: z.string().uuid().nullable(),
  /** Taxa que a maquininha cobrou nesta venda (bruto − líquido do arquivo). */
  feeCharged: z.number(),
  /**
   * Taxa pelas taxas cadastradas HOJE no painel, com a forma, bandeira e
   * parcelas do relatório (null: sem taxa cadastrada para esse caso).
   */
  feeExpected: z.number().nullable(),
  /** Taxa que o caixa guardou na venda ligada (pode ser velha: venda feita antes de cadastrar a taxa). */
  feeSystem: z.number().nullable().optional(),
  /** Parcelas do crédito no relatório (null = não informado). */
  installments: z.number().nullable().optional(),
  /** Forma em que a venda ligada foi lançada no caixa (pode diferir, se ligada à mão). */
  systemMethod: z.string().nullable(),
  resolutionNote: z.string().nullable(),
  /** Data em que o dinheiro desta venda apareceu no extrato do banco (conciliação bancária). */
  receivedOn: z.string().nullable(),
});

export type AcquirerSettlementLine = z.infer<typeof AcquirerSettlementLineSchema>;

/** Pagamento em cartão/Pix lançado no caixa que não apareceu no arquivo da maquininha. */
export const UnmatchedSalePaymentSchema = z.object({
  salePaymentId: z.string().uuid(),
  saleId: z.string().uuid(),
  closedAt: z.string(),
  method: z.string(),
  cardBrand: z.string().nullable(),
  amount: z.number(),
  employeeName: z.string().nullable(),
  itemsLabel: z.string().nullable(),
});

export type UnmatchedSalePayment = z.infer<typeof UnmatchedSalePaymentSchema>;

export const AcquirerSettlementImportResultSchema = z.object({
  importId: z.string().uuid(),
  fileName: z.string().nullable(),
  matchedCount: z.number(),
  /** Vendas do arquivo que já tinham sido importadas e conferidas antes (não duplicam). */
  skippedCount: z.number(),
  lines: z.array(AcquirerSettlementLineSchema),
  /** No caixa como cartão/Pix, no mesmo período do arquivo, mas não na maquininha. */
  unmatchedSalePayments: z.array(UnmatchedSalePaymentSchema),
});

/** Venda do caixa que pode ser a linha da maquininha que não bateu. */
export const AcquirerMatchCandidateSchema = UnmatchedSalePaymentSchema.extend({
  sameAmount: z.boolean(),
});

export type AcquirerMatchCandidate = z.infer<typeof AcquirerMatchCandidateSchema>;

export const ResolveAcquirerLineSchema = z.object({
  /** Liga a esta venda do caixa; sem ela, marca como conferida sem venda. */
  salePaymentId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
});

export type ResolveAcquirerLineInput = z.infer<typeof ResolveAcquirerLineSchema>;

export type AcquirerSettlementImportResult = z.infer<typeof AcquirerSettlementImportResultSchema>;
