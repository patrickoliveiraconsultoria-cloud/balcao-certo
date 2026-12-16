import { z } from "zod";

/**
 * Outbox event produced by the PDV (SQLite) and sent to POST /sync/push.
 * idempotencyKey = `${aggregateId}:${localSequence}` — lets the backend
 * dedupe safely on retry (see sync_processed_event table).
 */
export const SyncEventSchema = z.object({
  idempotencyKey: z.string(),
  aggregateType: z.enum([
    "sale",
    "sale_item",
    "sale_payment",
    "stock_movement",
    "purchase",
    "purchase_item",
    "customer_ledger",
    "inventory_count",
    "cash_opening",
    "cash_closing",
    "cash_movement",
  ]),
  aggregateId: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()),
  createdAtClient: z.string().datetime(),
});

export type SyncEvent = z.infer<typeof SyncEventSchema>;

export const SyncPushRequestSchema = z.object({
  terminalId: z.string().uuid(),
  events: z.array(SyncEventSchema),
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;

export const SyncPushResultSchema = z.object({
  idempotencyKey: z.string(),
  status: z.enum(["applied", "duplicate", "error"]),
  error: z.string().optional(),
});

export type SyncPushResult = z.infer<typeof SyncPushResultSchema>;

export const SyncPullRequestSchema = z.object({
  terminalId: z.string().uuid(),
  since: z.string().datetime().nullable(),
});

export type SyncPullRequest = z.infer<typeof SyncPullRequestSchema>;

export const SyncPullResponseSchema = z.object({
  serverTime: z.string().datetime(),
  products: z.array(z.record(z.string(), z.unknown())),
  barcodes: z.array(z.record(z.string(), z.unknown())),
  users: z.array(z.record(z.string(), z.unknown())),
  comboItems: z.array(z.record(z.string(), z.unknown())),
  comboGroups: z.array(z.record(z.string(), z.unknown())).optional(),
  customers: z.array(z.record(z.string(), z.unknown())),
  promotions: z.array(z.record(z.string(), z.unknown())),
  acquirers: z.array(z.record(z.string(), z.unknown())),
  acquirerFeeRules: z.array(z.record(z.string(), z.unknown())),
  // Contas financeiras ativas (sem gavetas) — destino/origem na troca de turno, aporte e retirada.
  moneyAccounts: z.array(z.object({ id: z.string().uuid(), name: z.string(), kind: z.string() })).default([]),
  // Estoque atual de cada produto na nuvem (snapshot completo a cada pull): o PDV soma
  // por cima só as vendas dele que ainda não subiram.
  stock: z.array(z.object({ productId: z.string().uuid(), stockQty: z.number() })).default([]),
});

export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;

// ---- Per-aggregate payload shapes carried inside SyncEvent.payload ----
// Fase 1 covers: sale, sale_item, sale_payment, stock_movement.

export const SaleEventPayloadSchema = z.object({
  employeeId: z.string().uuid().nullable(),
  customerId: z.string().uuid().nullable(),
  status: z.enum(['open', 'closed', 'cancelled']),
  type: z.enum(['avulsa', 'comanda']),
  tabLabel: z.string().nullable(),
  openedAt: z.string().datetime(),
  closedAt: z.string().datetime().nullable(),
});

export type SaleEventPayload = z.infer<typeof SaleEventPayloadSchema>;

export const SaleItemEventPayloadSchema = z.object({
  saleId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number(),
  unitPrice: z.number(),
  discount: z.number().default(0),
  costAtSaleTime: z.number(),
  total: z.number(),
  /** Copão/combo: o que foi escolhido (sabor do gelo etc.). */
  choices: z
    .array(z.object({ productId: z.string(), name: z.string().optional(), qty: z.number() }))
    .nullish(),
  choicesLabel: z.string().nullish(),
});

export type SaleItemEventPayload = z.infer<typeof SaleItemEventPayloadSchema>;

export const SalePaymentEventPayloadSchema = z.object({
  saleId: z.string().uuid(),
  method: z.enum(['cash', 'debit', 'credit', 'pix', 'on_account']),
  amount: z.number(),
  acquirerId: z.string().uuid().nullable(),
  // Bandeira do cartão (visa/mastercard/elo/...) — só faz sentido pra debit/credit.
  cardBrand: z.string().nullable().optional(),
  installments: z.number().int().nullable(),
  grossAmount: z.number().nullable(),
  feePercentSnapshot: z.number().nullable(),
  netAmount: z.number().nullable(),
});

export type SalePaymentEventPayload = z.infer<typeof SalePaymentEventPayloadSchema>;

export const StockMovementEventPayloadSchema = z.object({
  productId: z.string().uuid(),
  terminalId: z.string().uuid().nullable(),
  type: z.enum([
    'SALE_OUT',
    'PURCHASE_IN',
    'COMBO_COMPONENT_OUT',
    'ADJUSTMENT_IN',
    'ADJUSTMENT_OUT',
    'INVENTORY_ADJUST',
    'LOSS',
    'OPEN_OUT',
    'OPEN_IN',
    'OPEN_DIFF',
  ]),
  quantity: z.number(),
  referenceType: z.string().nullable(),
  referenceId: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  /** Avaria registrada no caixa: observação e quem registrou (usuário do caixa). */
  note: z.string().max(300).nullable().optional(),
  createdBy: z.string().uuid().nullable().optional(),
  createdAtClient: z.string().datetime(),
});

export const CashClosingLineEventPayloadSchema = z.object({
  id: z.string().uuid(),
  method: z.string(),
  cardBrand: z.string().nullable(),
  expectedAmount: z.number(),
  countedAmount: z.number(),
  difference: z.number(),
});

export const CashClosingEventPayloadSchema = z.object({
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  employeeId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  lines: z.array(CashClosingLineEventPayloadSchema),
  // Opcionais: fechamentos de PDVs anteriores à abertura de caixa não têm.
  openingId: z.string().uuid().nullable().optional(),
  openingAmount: z.number().optional(),
  note: z.string().nullable().optional(),
  // Vendas em dinheiro do turno — entram na gaveta no livro-razão.
  cashSales: z.number().optional(),
});

export type CashClosingEventPayload = z.infer<typeof CashClosingEventPayloadSchema>;

export type StockMovementEventPayload = z.infer<typeof StockMovementEventPayloadSchema>;

export const CustomerLedgerEventPayloadSchema = z.object({
  customerId: z.string().uuid(),
  type: z.enum(['charge', 'payment']),
  amount: z.number(),
  referenceSaleId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});

export type CustomerLedgerEventPayload = z.infer<typeof CustomerLedgerEventPayloadSchema>;

export const CashMovementEventPayloadSchema = z.object({
  employeeId: z.string().uuid().nullable(),
  type: z.enum(['deposit', 'withdrawal']),
  amount: z.number().positive(),
  description: z.string().nullable(),
  createdAt: z.string().datetime(),
  // Controle de espécie (opcionais: PDVs antigos não mandam). Conta do outro lado
  // do aporte/retirada; null = "Dinheiro com o dono". purpose: retirada pra pagar
  // despesa (vira conta paga) ou só entregar o dinheiro a outra conta (transferência).
  counterpartAccountId: z.string().uuid().nullable().optional(),
  purpose: z.enum(['expense', 'transfer']).nullable().optional(),
});

export type CashMovementEventPayload = z.infer<typeof CashMovementEventPayloadSchema>;

export const CashOpeningEventPayloadSchema = z.object({
  employeeId: z.string().uuid().nullable(),
  amount: z.number().nonnegative(),
  suggestedAmount: z.number().nullable(),
  openedAt: z.string().datetime(),
  // Pra onde foi (ou de onde veio) a diferença entre o fechamento anterior e esta abertura.
  handoverAccountId: z.string().uuid().nullable().optional(),
});

export type CashOpeningEventPayload = z.infer<typeof CashOpeningEventPayloadSchema>;
