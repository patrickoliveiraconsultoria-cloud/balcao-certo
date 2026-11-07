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
  ]),
  quantity: z.number(),
  referenceType: z.string().nullable(),
  referenceId: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  createdAtClient: z.string().datetime(),
});

export type StockMovementEventPayload = z.infer<typeof StockMovementEventPayloadSchema>;
