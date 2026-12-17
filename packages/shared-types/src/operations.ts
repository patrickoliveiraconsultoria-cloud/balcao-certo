import { z } from "zod";

export const CustomerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  document: z.string().nullable(),
  phone: z.string().nullable(),
  creditLimit: z.number().nullable(),
  balanceCached: z.number(),
  employeeUserId: z.string().uuid().nullable(),
});

export type Customer = z.infer<typeof CustomerSchema>;

export const CreateCustomerSchema = z.object({
  name: z.string().min(1),
  document: z.string().min(1, 'CPF é obrigatório'),
  phone: z.string().nullable().optional(),
  creditLimit: z.number().nonnegative().nullable().optional(),
  employeeUserId: z.string().uuid().nullable().optional(),
});

export type CreateCustomerInput = z.infer<typeof CreateCustomerSchema>;

export const UpdateCustomerSchema = CreateCustomerSchema.partial();

export type UpdateCustomerInput = z.infer<typeof UpdateCustomerSchema>;

export const CustomerLedgerEntrySchema = z.object({
  id: z.string().uuid(),
  customerId: z.string().uuid(),
  type: z.enum(["charge", "payment"]),
  amount: z.number().positive(),
  referenceSaleId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export type CustomerLedgerEntry = z.infer<typeof CustomerLedgerEntrySchema>;

export const CreateLedgerEntrySchema = z.object({
  type: z.enum(["charge", "payment"]),
  amount: z.number().positive(),
});

export type CreateLedgerEntryInput = z.infer<typeof CreateLedgerEntrySchema>;

export const ComboItemSchema = z.object({
  id: z.string().uuid(),
  componentProductId: z.string().uuid(),
  componentProductName: z.string().optional(),
  quantity: z.number().positive(),
});

export type ComboItem = z.infer<typeof ComboItemSchema>;

export const SetComboItemsSchema = z.object({
  items: z.array(
    z.object({
      componentProductId: z.string().uuid(),
      quantity: z.number().positive(),
    }),
  ),
});

export type SetComboItemsInput = z.infer<typeof SetComboItemsSchema>;

/** Grupo de escolha do copão/combo: "Sabor do gelo", escolher N entre as opções. */
export const ComboChoiceGroupInputSchema = z.object({
  name: z.string().trim().min(1),
  picks: z.number().int().positive().max(20),
  options: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().positive(),
        /** Muda o preço do copão quando esta opção é escolhida (+ acréscimo, − desconto). */
        priceDelta: z.number().min(-100000).max(100000).optional(),
      }),
    )
    .min(1, "Cada escolha precisa de pelo menos uma opção"),
});

export const SetComboSchema = z.object({
  items: z.array(z.object({ componentProductId: z.string().uuid(), quantity: z.number().positive() })),
  groups: z.array(ComboChoiceGroupInputSchema),
});

export type SetComboInput = z.infer<typeof SetComboSchema>;

export interface ComboChoiceGroup {
  id: string;
  name: string;
  picks: number;
  options: { productId: string; productName: string; quantity: number; priceDelta: number }[];
}

export interface ComboDefinition {
  items: ComboItem[];
  groups: ComboChoiceGroup[];
}

export const InventoryCountSchema = z.object({
  id: z.string().uuid(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  status: z.enum(["open", "finished", "cancelled"]),
});

export type InventoryCount = z.infer<typeof InventoryCountSchema>;

export const InventoryCountItemSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string().optional(),
  countedQty: z.number(),
  systemQtySnapshot: z.number(),
});

export type InventoryCountItem = z.infer<typeof InventoryCountItemSchema>;

export const SetCountedItemSchema = z.object({
  productId: z.string().uuid(),
  countedQty: z.number().nonnegative(),
});

export type SetCountedItemInput = z.infer<typeof SetCountedItemSchema>;

export const InventoryAdjustmentSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  systemQty: z.number(),
  countedQty: z.number(),
  delta: z.number(),
});

export type InventoryAdjustment = z.infer<typeof InventoryAdjustmentSchema>;

// ---- Ajuste pontual de estoque (não precisa ser uma contagem inteira) ----

export const StockAdjustmentSchema = z.object({
  newQty: z.number(),
  reason: z.string().min(1),
});

export type StockAdjustmentInput = z.infer<typeof StockAdjustmentSchema>;

export const StockAdjustmentResultSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  previousQty: z.number(),
  newQty: z.number(),
  delta: z.number(),
});

export type StockAdjustmentResult = z.infer<typeof StockAdjustmentResultSchema>;
