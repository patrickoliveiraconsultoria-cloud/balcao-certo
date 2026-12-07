import { z } from "zod";

export const ProductSchema = z.object({
  id: z.string().uuid(),
  sku: z.string().nullable(),
  name: z.string().min(1),
  categoryId: z.string().uuid().nullable(),
  unit: z.string(),
  costLast: z.number().nonnegative(),
  costAvg: z.number().nonnegative(),
  priceSale: z.number().nonnegative(),
  stockQtyCached: z.number().default(0),
  stockMin: z.number().nonnegative().default(0),
  isCombo: z.boolean().default(false),
  active: z.boolean().default(true),
  ncm: z.string().nullable().optional(),
  cest: z.string().nullable().optional(),
  icmsOrigin: z.string().nullable().optional(),
  /** Produto sem código de barras de verdade (dose, gelo...) — não entra no alerta de cadastro incompleto. */
  noBarcode: z.boolean().default(false).optional(),
  version: z.number().int().nonnegative(),
  // Data da última mudança de custo / de preço de venda (manual ou por nota).
  costChangedAt: z.string().datetime().nullable().optional(),
  priceChangedAt: z.string().datetime().nullable().optional(),
  updatedAt: z.string().datetime(),
  deletedAt: z.string().datetime().nullable(),
});

export type Product = z.infer<typeof ProductSchema>;

export const ProductBarcodeSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  barcode: z.string().min(1),
  isPrimary: z.boolean().default(false),
});

export type ProductBarcode = z.infer<typeof ProductBarcodeSchema>;

export const ProductCategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  parentId: z.string().uuid().nullable(),
});

export type ProductCategory = z.infer<typeof ProductCategorySchema>;

export const CreateProductCategorySchema = z.object({
  name: z.string().min(1),
  parentId: z.string().uuid().nullable().optional(),
});

export type CreateProductCategoryInput = z.infer<typeof CreateProductCategorySchema>;

const ProductFieldsSchema = z.object({
  sku: z.string().nullable().optional(),
  name: z.string().min(1),
  categoryId: z.string().uuid().nullable().optional(),
  unit: z.string().default('un'),
  costLast: z.number().positive('Preço de compra é obrigatório'),
  priceSale: z.number().positive('Preço de venda é obrigatório'),
  stockMin: z.number().nonnegative().default(0),
  barcodes: z.array(z.string().min(1)),
  /** Sem código de barras de verdade: dispensa o código no cadastro manual. */
  noBarcode: z.boolean().optional(),
  ncm: z.string().nullable().optional(),
  cest: z.string().nullable().optional(),
  icmsOrigin: z.string().nullable().optional(),
});

export const CreateProductSchema = ProductFieldsSchema.superRefine((p, ctx) => {
  if (!p.noBarcode && p.barcodes.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['barcodes'],
      message: 'Pelo menos um código de barras é obrigatório (ou marque "não tem código de barras")',
    });
  }
});

export type CreateProductInput = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = ProductFieldsSchema.partial().extend({
  active: z.boolean().optional(),
});

export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

/**
 * One row parsed from an uploaded spreadsheet or PDF price list — shown to
 * the user for review before anything is written (same "never commit an
 * automated extraction without a human look" rule as the photo-invoice OCR
 * flow planned for Fase 4; see docs/ARCHITECTURE.md).
 */
export const ImportedProductRowSchema = z.object({
  rawText: z.string().optional(),
  name: z.string().min(1),
  sku: z.string().nullable().optional(),
  barcode: z.string().nullable().optional(),
  costLast: z.number().nonnegative().nullable().optional(),
  priceSale: z.number().nonnegative().nullable().optional(),
  unit: z.string().nullable().optional(),
  /** Category by name; created on confirm if the store doesn't have it yet. */
  categoryName: z.string().nullable().optional(),
  matchedProductId: z.string().uuid().nullable().optional(),
  matchedProductName: z.string().nullable().optional(),
});

export type ImportedProductRow = z.infer<typeof ImportedProductRowSchema>;

export const ImportPreviewResultSchema = z.object({
  rows: z.array(ImportedProductRowSchema),
  warning: z.string().nullable().optional(),
});

export type ImportPreviewResult = z.infer<typeof ImportPreviewResultSchema>;

export const ConfirmImportSchema = z.object({
  rows: z.array(ImportedProductRowSchema),
});

export type ConfirmImportInput = z.infer<typeof ConfirmImportSchema>;

// ---- Promoções: desconto por produto, com prazo ou indeterminado ----

export const PromotionSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string().optional(),
  discountType: z.enum(["percent", "fixed_amount", "final_price"]),
  discountValue: z.number().positive(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  active: z.boolean(),
});

export type Promotion = z.infer<typeof PromotionSchema>;

export const CreatePromotionSchema = z.object({
  productId: z.string().uuid(),
  discountType: z.enum(["percent", "fixed_amount", "final_price"]),
  discountValue: z.number().positive(),
  startsAt: z.string().optional(),
  endsAt: z.string().nullable().optional(),
});

export type CreatePromotionInput = z.infer<typeof CreatePromotionSchema>;
