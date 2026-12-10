import { z } from "zod";

export const SupplierSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  document: z.string().nullable(),
  phone: z.string().nullable(),
  defaultPaymentTerms: z.string().nullable(),
  stateRegistration: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  salespersonName: z.string().nullable().optional(),
});

export type Supplier = z.infer<typeof SupplierSchema>;

export const CreateSupplierSchema = z.object({
  name: z.string().min(1),
  document: z.string().min(1, 'CNPJ/CPF é obrigatório'),
  phone: z.string().nullable().optional(),
  defaultPaymentTerms: z.string().nullable().optional(),
  stateRegistration: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  salespersonName: z.string().nullable().optional(),
});

export type CreateSupplierInput = z.infer<typeof CreateSupplierSchema>;

export const UpdateSupplierSchema = CreateSupplierSchema.partial();

export type UpdateSupplierInput = z.infer<typeof UpdateSupplierSchema>;

export const CnpjLookupResultSchema = z.object({
  name: z.string(),
  tradeName: z.string().nullable(),
  phone: z.string().nullable(),
  active: z.boolean(),
});

export type CnpjLookupResult = z.infer<typeof CnpjLookupResultSchema>;

export const PurchaseItemInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().positive(),
  unitCost: z.number().nonnegative(),
  rawDescription: z.string().nullable().optional(),
  /** Unidades de venda em 1 unidade da nota — lembrado por fornecedor para a próxima nota. */
  unitsPerPack: z.number().positive().nullable().optional(),
});

export type PurchaseItemInput = z.infer<typeof PurchaseItemInputSchema>;

export const CreatePurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  invoiceNumber: z.string().nullable().optional(),
  purchaseDate: z.string().optional(),
  items: z.array(PurchaseItemInputSchema).min(1),
  payNow: z.boolean().default(false),
  dueDate: z.string().nullable().optional(),
  paymentMethod: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  source: z.enum(["manual", "ocr_photo"]).default("manual"),
  /** De onde saiu o dinheiro (gaveta, cofre, banco, com o dono) — obrigatório quando paga no ato. */
  moneyAccountId: z.string().uuid().nullable().optional(),
  /** Pago com uma retirada do caixa feita no PDV: o dinheiro sai dela (substitui a despesa avulsa da retirada). */
  cashMovementId: z.string().uuid().nullable().optional(),
});

export type CreatePurchaseInput = z.infer<typeof CreatePurchaseSchema>;

/** Paga no ato precisa dizer de qual conta saiu (controle de espécie). */
export function purchasePaymentError(input: Pick<CreatePurchaseInput, "payNow" | "moneyAccountId" | "cashMovementId">): string | null {
  return input.payNow && !input.moneyAccountId && !input.cashMovementId ? "Informe de onde saiu o dinheiro (gaveta, cofre, banco ou dono)." : null;
}

/** Retirada do caixa feita no PDV que pode ter pago uma compra. */
export interface CashWithdrawalOption {
  id: string;
  createdAt: string;
  amount: number;
  /** Quanto da retirada ainda não foi usado em compras. */
  remaining: number;
  description: string | null;
  terminalLabel: string | null;
  employeeName: string | null;
  /** expense = virou despesa avulsa no caixa; transfer = foi para outra conta (cofre, dono...). */
  kind: "expense" | "transfer";
  /** De onde a compra sai: a gaveta (despesa) ou a conta que recebeu o dinheiro (transferência). */
  accountName: string | null;
}

export const CostAlertSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  previousCost: z.number(),
  newCost: z.number(),
  increasePercent: z.number(),
});

export type CostAlert = z.infer<typeof CostAlertSchema>;

export const ConfirmPurchaseResultSchema = z.object({
  purchaseId: z.string().uuid(),
  totalValue: z.number(),
  costAlerts: z.array(CostAlertSchema),
});

export type ConfirmPurchaseResult = z.infer<typeof ConfirmPurchaseResultSchema>;

/**
 * One row extracted from a purchase-invoice photo/PDF — always shown for
 * human review before anything is written (same rule as the product
 * catalog import; see import.service.ts).
 */
export const ImportedPurchaseRowSchema = z.object({
  rawDescription: z.string().min(1),
  quantity: z.number().positive(),
  unitCost: z.number().nonnegative(),
  /** Unidade como está na nota (UN, CX, CAIX, PCTE, DISP...). */
  unit: z.string().nullable().optional(),
  /** Código de barras do item, quando a nota traz. */
  barcode: z.string().nullable().optional(),
  /** Unidades de venda em 1 unidade da nota (caixa com 10 maços = 10). */
  unitsPerPack: z.number().positive().nullable().optional(),
  /** Custo atual do produto casado, para conferir com o custo da nota convertido. */
  catalogUnitCost: z.number().nullable().optional(),
  matchedProductId: z.string().uuid().nullable().optional(),
  matchedProductName: z.string().nullable().optional(),
  matchConfidence: z.number().min(0).max(1).nullable().optional(),
  /** Já lançado antes deste fornecedor (lembrado): produto e embalagem vêm prontos. */
  rememberedFromSupplier: z.boolean().optional(),
});

export type ImportedPurchaseRow = z.infer<typeof ImportedPurchaseRowSchema>;

export const PurchaseImportPreviewSchema = z.object({
  supplierNameGuess: z.string().nullable(),
  /** CNPJ/CPF do fornecedor lido na nota (pra cadastrar ou casar). */
  supplierDocumentGuess: z.string().nullable().optional(),
  supplierPhoneGuess: z.string().nullable().optional(),
  /** Data da nota (AAAA-MM-DD), quando legível. */
  purchaseDateGuess: z.string().nullable().optional(),
  /** Forma de pagamento escrita na nota (dinheiro, pix, a prazo...). */
  paymentHint: z.string().nullable().optional(),
  matchedSupplierId: z.string().uuid().nullable(),
  invoiceNumber: z.string().nullable(),
  totalValue: z.number().nullable(),
  rows: z.array(ImportedPurchaseRowSchema),
  warning: z.string().nullable().optional(),
});

export type PurchaseImportPreview = z.infer<typeof PurchaseImportPreviewSchema>;

export const AccountPayableReceivableSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(["payable", "receivable"]),
  counterpartyType: z.enum(["supplier", "customer", "acquirer", "other"]),
  counterpartyId: z.string().uuid().nullable(),
  counterpartyName: z.string().nullable().optional(),
  dueDate: z.string(),
  amount: z.number(),
  paidAmount: z.number(),
  status: z.enum(["open", "partially_paid", "paid", "overdue"]),
  originReference: z.string().nullable(),
  dreCategory: z.string(),
  chartOfAccountId: z.string().uuid().nullable().optional(),
  chartOfAccountName: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type AccountPayableReceivable = z.infer<typeof AccountPayableReceivableSchema>;

export const CreateAccountSchema = z.object({
  type: z.enum(["payable", "receivable"]),
  counterpartyType: z.enum(["supplier", "customer", "acquirer", "other"]),
  counterpartyId: z.string().uuid().nullable().optional(),
  dueDate: z.string(),
  amount: z.number().positive(),
  chartOfAccountId: z.string().uuid(),
  description: z.string().nullable().optional(),
  originReference: z.string().nullable().optional(),
});

export type CreateAccountInput = z.infer<typeof CreateAccountSchema>;

export const AccountTransactionSchema = z.object({
  id: z.string().uuid(),
  amount: z.number(),
  paidAt: z.string(),
  method: z.string().nullable(),
  accountNote: z.string().nullable(),
  /** Conta financeira de onde saiu / pra onde entrou (null em pagamentos antigos). */
  moneyAccountId: z.string().uuid().nullable().optional(),
  moneyAccountName: z.string().nullable().optional(),
  reversedAt: z.string().nullable(),
});

export type AccountTransaction = z.infer<typeof AccountTransactionSchema>;

export const PayAccountSchema = z.object({
  amount: z.number().positive(),
  method: z.string().nullable().optional(),
  accountNote: z.string().nullable().optional(),
  paidAt: z.string().nullable().optional(),
  /** Obrigatória: de qual conta saiu (pagar) ou pra qual entrou (receber) — base da conciliação. */
  moneyAccountId: z.string().uuid({ message: "Escolha a conta de onde saiu (ou pra onde entrou) o dinheiro" }),
});

export type PayAccountInput = z.infer<typeof PayAccountSchema>;
