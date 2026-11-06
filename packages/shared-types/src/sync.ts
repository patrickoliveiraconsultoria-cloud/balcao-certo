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
